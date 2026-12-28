// Función de Vercel: webhook de WhatsApp Cloud API (Paso 6.2).
// Cada mensaje que llega al número de Hito Zero crea el lead (origen whatsapp)
// o, si el teléfono ya existe, lo agrega al historial del lead (tabla actividades).
//
// URL para Meta:  https://www.hitozero.cl/api/whatsapp
//
// Variables de entorno (Vercel → Settings → Environment Variables):
//   WHATSAPP_VERIFY_TOKEN     (obligatoria) texto que inventas tú; el mismo se pega
//                             en Meta como "Token de verificación".
//   WHATSAPP_APP_SECRET       (obligatoria) "Clave secreta de la app" de Meta
//                             (Configuración de la app → Básica). Sirve para comprobar
//                             que cada aviso viene realmente de Meta.
//   SUPABASE_SERVICE_ROLE_KEY (obligatoria) la misma del formulario web.
//   SUPABASE_URL              (opcional) por defecto https://oyrveduzpclurohzqfsp.supabase.co
//
// Paso 6.3, bienvenida y aviso (cuando alguien escribe por primera vez en 24 horas):
//   WHATSAPP_TOKEN            (para la bienvenida) token permanente del usuario del sistema
//                             de Meta. Sin él no se envía la bienvenida, pero el lead se guarda igual.
//   WHATSAPP_PHONE_NUMBER_ID  (opcional) por defecto 1555796987617739 (+56 9 2189 0707).
//   RESEND_API_KEY            (para el aviso por correo) la misma del formulario web.
//   CONTACT_TO / CONTACT_FROM / PANEL_URL (opcionales) iguales que en api/contacto.js.
//
// Agente IA (reemplaza la bienvenida fija cuando está disponible): ver api/_lib/agente.js
//   ANTHROPIC_API_KEY y, para agendar, GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN.
//   Si falta la llave, la asistente está apagada (panel) o pausada en ese lead, se usa la
//   bienvenida fija de antes (solo al empezar una conversación).
//
// Meta reintenta el aviso si no recibe 200, así que siempre se responde 200 una vez
// validada la firma, y los mensajes repetidos se descartan por su id (wamid).

const crypto = require('crypto');
const { waitUntil } = require('@vercel/functions');
const agente = require('./_lib/agente');
const { avisar } = require('./_lib/correo');
const { avisarMensaje } = require('./_lib/avisos');
const { enviarTexto, explicarError, NO_ENTREGADO } = require('./_lib/whatsapp');

const ESPERA_AGRUPAR_MS = 5000; // si el cliente manda varios mensajes seguidos, se responden juntos

const ESPERA_AVISO_MS = 20000;   // el aviso al celular espera hasta esto para decir si la asistente respondió

const MAX_TEXTO = 4000;
const GRAPH = 'https://graph.facebook.com/v27.0/';
const VENTANA_HORAS = 24; // una "conversación nueva" = sin mensajes de ese número en 24 h

// Texto de bienvenida. {nombre} se reemplaza por el primer nombre del perfil de WhatsApp.
const BIENVENIDA =
  '¡Hola{nombre}! Gracias por escribir a Hito Zero. ' +
  'Recibimos tu mensaje y te responderemos personalmente a la brevedad.\n\n' +
  'Para avanzar más rápido, cuéntanos el nombre de tu empresa y qué te gustaría mejorar en tu proceso comercial.';

function encabezadosSupabase(key) {
  const h = { apikey: key, 'Content-Type': 'application/json' };
  // Las llaves antiguas (JWT) también van como Bearer; las nuevas sb_secret_ solo en apikey.
  if (key.startsWith('eyJ')) h.Authorization = 'Bearer ' + key;
  return h;
}

function supabase() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  const url = (process.env.SUPABASE_URL || 'https://oyrveduzpclurohzqfsp.supabase.co').replace(/\/$/, '');
  return { url, headers: encabezadosSupabase(key) };
}

// Lee el cuerpo tal como llegó (hace falta para validar la firma de Meta).
function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    req.on('data', (c) => partes.push(c));
    req.on('end', () => resolve(Buffer.concat(partes)));
    req.on('error', reject);
  });
}

function firmaValida(raw, firma, secreto) {
  if (!firma || !firma.startsWith('sha256=')) return false;
  const esperada = 'sha256=' + crypto.createHmac('sha256', secreto).update(raw).digest('hex');
  const a = Buffer.from(firma);
  const b = Buffer.from(esperada);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Texto legible de cualquier tipo de mensaje.
function textoDelMensaje(m) {
  switch (m.type) {
    case 'text': return (m.text && m.text.body) || '';
    case 'button': return (m.button && m.button.text) || '[botón]';
    case 'interactive': {
      const i = m.interactive || {};
      return (i.button_reply && i.button_reply.title) || (i.list_reply && i.list_reply.title) || '[respuesta interactiva]';
    }
    case 'image': return '[imagen]' + (m.image && m.image.caption ? ' ' + m.image.caption : '');
    case 'video': return '[video]' + (m.video && m.video.caption ? ' ' + m.video.caption : '');
    case 'document': return '[documento]' + (m.document && m.document.filename ? ' ' + m.document.filename : '');
    case 'audio': return '[audio]';
    case 'sticker': return '[sticker]';
    case 'location': return '[ubicación]';
    case 'contacts': return '[contacto compartido]';
    case 'reaction': return '[reacción] ' + ((m.reaction && m.reaction.emoji) || '');
    default: return '[' + (m.type || 'mensaje') + ']';
  }
}

async function rest(db, ruta, opciones) {
  const r = await fetch(db.url + '/rest/v1/' + ruta, Object.assign({}, opciones, {
    headers: Object.assign({}, db.headers, (opciones && opciones.headers) || {}),
  }));
  return r;
}

// Registra el wamid. Devuelve false si ya se había procesado.
async function marcarProcesado(db, wamid, waId) {
  const r = await rest(db, 'whatsapp_mensajes', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ wamid, wa_id: waId }),
  });
  if (r.status === 409) return false; // ya existía
  if (!r.ok) throw new Error('whatsapp_mensajes ' + r.status + ' ' + (await r.text()));
  return true;
}

async function buscarLead(db, telefono) {
  const r = await rest(db, 'rpc/lead_por_telefono', {
    method: 'POST',
    body: JSON.stringify({ p_telefono: telefono }),
  });
  if (!r.ok) throw new Error('lead_por_telefono ' + r.status + ' ' + (await r.text()));
  const id = await r.json();
  return id || null;
}

// hitozero.cl/agenda (enlace del perfil de Instagram) abre WhatsApp con esta frase escrita: ver vercel.json.
function procedencia(texto) {
  if (/\bvengo de instagram\b/i.test(texto)) return { utm_source: 'instagram', utm_medium: 'perfil' };
  // Frase del botón de WhatsApp de la web: ver script.js.
  if (/\bquiero agendar una consultor[ií]a gratuita\b/i.test(texto)) return { utm_source: 'hitozero.cl', utm_medium: 'boton_whatsapp' };
  return {};
}

async function crearLead(db, { nombre, telefono, texto }) {
  const r = await rest(db, 'leads?select=id', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(Object.assign({
      nombre: nombre.slice(0, 120),
      telefono: telefono.slice(0, 30),
      mensaje: texto.slice(0, 5000),
      origen: 'whatsapp',
    }, procedencia(texto))),
  });
  if (!r.ok) throw new Error('leads ' + r.status + ' ' + (await r.text()));
  const filas = await r.json();
  return filas[0].id;
}

async function registrarActividad(db, leadId, descripcion) {
  const r = await rest(db, 'actividades', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ lead_id: leadId, tipo: 'whatsapp', descripcion: descripcion.slice(0, 5000) }),
  });
  if (!r.ok) throw new Error('actividades ' + r.status + ' ' + (await r.text()));
}

// ¿Este número ya había escrito en las últimas 24 horas (sin contar este mensaje)?
async function escribioHacePoco(db, waId, wamid) {
  const desde = new Date(Date.now() - VENTANA_HORAS * 3600 * 1000).toISOString();
  const r = await rest(db,
    'whatsapp_mensajes?select=wamid&limit=1' +
    '&wa_id=eq.' + encodeURIComponent(waId) +
    '&wamid=neq.' + encodeURIComponent(wamid) +
    '&created_at=gte.' + encodeURIComponent(desde));
  if (!r.ok) throw new Error('whatsapp_mensajes ' + r.status + ' ' + (await r.text()));
  return (await r.json()).length > 0;
}

function escapar(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Envía la bienvenida por WhatsApp. Devuelve true si Meta la aceptó.
async function enviarBienvenida(waId, nombre) {
  const token = process.env.WHATSAPP_TOKEN;
  if (!token) {
    console.error('WHATSAPP_TOKEN no configurado: no se envió la bienvenida');
    return false;
  }
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || '1555796987617739';
  const primerNombre = (nombre || '').trim().split(/\s+/)[0];
  const texto = BIENVENIDA.replace('{nombre}', primerNombre ? ' ' + primerNombre : '');
  const r = await fetch(GRAPH + phoneId + '/messages', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: waId,
      type: 'text',
      text: { body: texto, preview_url: false },
    }),
  });
  if (!r.ok) {
    console.error('Error al enviar bienvenida de WhatsApp', r.status, await r.text());
    return false;
  }
  return true;
}

// Aviso por correo a Hito Zero con link a la ficha del lead y al chat.
async function enviarAviso({ leadId, nombre, telefono, texto, nuevo }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('RESEND_API_KEY no configurada: no se envió el aviso de WhatsApp');
    return false;
  }
  const to = process.env.CONTACT_TO || 'contacto@hitozero.cl';
  const from = process.env.CONTACT_FROM || 'Hito Zero <web@hitozero.cl>';
  const panel = (process.env.PANEL_URL || 'https://hitozero.cl/panel/').replace(/\/?$/, '/');
  const linkLead = panel + '#/lead/' + leadId;
  const titulo = nuevo ? 'Nuevo lead por WhatsApp' : 'Mensaje de WhatsApp de un lead existente';

  const textoCorreo =
    titulo + '\n\n' +
    'Nombre: ' + nombre + '\n' +
    'Teléfono: ' + telefono + '\n\n' +
    'Mensaje:\n' + texto + '\n\n' +
    'Responder desde el panel (sale del número de Hito Zero): ' + linkLead + '/whatsapp\n';
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#061443">' +
    '<h2 style="margin:0 0 12px">' + titulo + '</h2>' +
    '<p><b>Nombre:</b> ' + escapar(nombre) + '<br><b>Teléfono:</b> ' + escapar(telefono) + '</p>' +
    '<p><b>Mensaje:</b><br>' + escapar(texto).replace(/\n/g, '<br>') + '</p>' +
    '<p style="margin:18px 0"><a href="' + escapar(linkLead) + '/whatsapp" style="background:#061443;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Responder desde el panel</a></p>' +
    '<p style="color:#6b7a99;font-size:12px">Desde el panel la respuesta sale del número de Hito Zero, no de tu WhatsApp personal.</p></div>';

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: titulo + ': ' + nombre, text: textoCorreo, html }),
  });
  if (!r.ok) {
    console.error('Resend error (aviso WhatsApp)', r.status, await r.text());
    return false;
  }
  return true;
}

// Aviso por correo cuando empieza una conversación. Nunca lanza error.
async function avisarConversacionNueva(datos) {
  try {
    await enviarAviso(datos);
  } catch (err) {
    console.error('Aviso WhatsApp', err);
  }
}

async function guardarConversacion(db, fila) {
  const r = await rest(db, 'whatsapp_conversacion', {
    method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fila),
  });
  if (!r.ok) throw new Error('whatsapp_conversacion ' + r.status + ' ' + (await r.text()));
}

// ¿Es este el último mensaje del cliente? (si llegó otro después, ese responde por ambos)
async function esUltimoDelCliente(db, leadId, wamid) {
  const r = await rest(db, 'whatsapp_conversacion?select=wamid&autor=eq.cliente&order=created_at.desc&limit=1' +
    '&lead_id=eq.' + encodeURIComponent(leadId));
  if (!r.ok) return true;
  const filas = await r.json();
  return !filas.length || filas[0].wamid === wamid;
}

// Después de responder 200 a Meta: aviso de conversación nueva, respuesta de la agente y aviso al celular.
// Saludo fijo inmediato a un contacto nuevo (sin esperar a la IA). Devuelve true si salió.
// Solo lo envía el mensaje que creó el lead: los reintentos de Meta se descartan por wamid
// y los mensajes siguientes ya encuentran el lead creado.
async function enviarSaludo(db, datos) {
  try {
    if (!datos.nuevo || !(await agente.disponible(db))) return false;
    const wamid = await enviarTexto(datos.waId, agente.SALUDO);
    await agente.guardarMensaje(db, { lead_id: datos.leadId, direccion: 'saliente', autor: 'agente', texto: agente.SALUDO, wamid });
    return true;
  } catch (err) {
    console.error('Saludo fijo de WhatsApp', err.message);
    return false;
  }
}

const seg = (desde) => Math.round((Date.now() - desde) / 100) / 10;

async function despuesDeGuardarSinMedir(db, datos, reciente) {
  let atendio = false;
  const t = datos.tiempos;
  let marca = Date.now();
  const saludo = await enviarSaludo(db, datos);
  if (saludo) { t.saludo_s = seg(marca); t.saludo_desde_envio_cliente_s = t.meta_s != null ? Math.round((Date.now() / 1000 - datos.enviadoEn) * 10) / 10 : null; }
  try {
    if (!reciente) {
      // Aviso por correo de inmediato; la bienvenida fija solo si la agente no responde.
      await avisarConversacionNueva(datos);
    }
    marca = Date.now();
    await new Promise((ok) => setTimeout(ok, ESPERA_AGRUPAR_MS));
    t.espera_agrupar_s = seg(marca);
    if (!(await esUltimoDelCliente(db, datos.leadId, datos.wamid))) { t.agrupado = true; return; }
    if (saludo && agente.soloSaluda(datos.texto)) { t.ia_omitida = true; atendio = true; await avisarMensaje(db, datos.leadId, true); return; }
    const respuesta = agente.responder(db, datos.leadId, datos.waId, { saludoEnviado: saludo, tiempos: t });
    const resultado = await Promise.race([
      respuesta.catch(() => false),
      new Promise((ok) => setTimeout(ok, ESPERA_AVISO_MS, null)),
    ]);
    await avisarMensaje(db, datos.leadId, resultado);
    atendio = await respuesta;
  } catch (err) {
    console.error('Error de la agente de WhatsApp', err);
    atendio = false;
    await avisar({
      asunto: 'La asistente de WhatsApp no pudo responder: ' + datos.nombre,
      titulo: 'La asistente tuvo un error y no respondió',
      filas: [['Cliente', datos.nombre], ['Teléfono', datos.telefono], ['Mensaje', datos.texto], ['Error', String(err.message).slice(0, 300)]],
      leadId: datos.leadId,
    }).catch(() => {});
  }
  if (!atendio && !reciente && !saludo) {
    try {
      if (await enviarBienvenida(datos.waId, datos.nombrePerfil)) {
        await registrarActividad(db, datos.leadId, 'Respuesta automática de bienvenida enviada por WhatsApp');
        await guardarConversacion(db, { lead_id: datos.leadId, direccion: 'saliente', autor: 'sistema',
          texto: BIENVENIDA.replace('{nombre}', '') });
      }
    } catch (err) {
      console.error('Error en bienvenida de WhatsApp', err);
    }
  }
}

// Deja en el registro de Vercel cuánto tardó cada paso (sin teléfono, nombre ni texto).
async function despuesDeGuardar(db, datos, reciente) {
  try {
    await despuesDeGuardarSinMedir(db, datos, reciente);
  } finally {
    const t = datos.tiempos;
    t.total_desde_envio_cliente_s = datos.enviadoEn ? Math.round((Date.now() / 1000 - datos.enviadoEn) * 10) / 10 : null;
    console.log('[tiempos whatsapp] ' + JSON.stringify(Object.assign({ lead: String(datos.leadId).slice(0, 8), nuevo: datos.nuevo }, t)));
  }
}

// Un mensaje nuestro no llegó: se marca en la conversación, el lead vuelve a quedar pendiente y se avisa por correo.
// Al pasar a autor "sistema" deja de contar como contacto en seguimiento_leads().
async function registrarNoEntregado(db, s) {
  const buscar = async () => {
    const r = await rest(db, 'whatsapp_conversacion?select=id,lead_id,autor,texto,leads(nombre,telefono,estado)&wamid=eq.' + encodeURIComponent(s.id));
    if (!r.ok) throw new Error('whatsapp_conversacion ' + r.status + ' ' + (await r.text()));
    return (await r.json())[0];
  };
  let m = await buscar();
  if (!m) { // el aviso puede llegar antes de que se guarde el mensaje
    await new Promise((ok) => setTimeout(ok, ESPERA_AGRUPAR_MS));
    m = await buscar();
  }
  if (!m || m.texto.startsWith(NO_ENTREGADO)) return; // no es nuestro, o Meta repitió el aviso
  const e = (s.errors && s.errors[0]) || {};
  const motivo = explicarError(e.code || 'desconocido', e.title);
  const cambiar = async (ruta, cambios) => {
    const r = await rest(db, ruta, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(cambios) });
    if (!r.ok) throw new Error(ruta.split('?')[0] + ' ' + r.status + ' ' + (await r.text()));
  };
  await cambiar('whatsapp_conversacion?id=eq.' + m.id, { autor: 'sistema', texto: (NO_ENTREGADO + ': ' + motivo + '.\n\n' + m.texto).slice(0, 5000) });
  await registrarActividad(db, m.lead_id, NO_ENTREGADO + ' el WhatsApp: ' + motivo + '.');
  if (m.autor === 'felipe' && m.leads.estado !== 'ganado' && m.leads.estado !== 'perdido') {
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
    await cambiar('leads?id=eq.' + m.lead_id, { fecha_proxima_accion: hoy });
  }
  await avisar({
    asunto: 'WhatsApp no entregado: ' + m.leads.nombre,
    titulo: 'Un mensaje de WhatsApp no llegó al cliente',
    filas: [['Cliente', m.leads.nombre], ['Teléfono', m.leads.telefono || '—'], ['Motivo', motivo], ['Qué hacer', 'Llámalo o escríbele un correo desde su ficha.']],
    leadId: m.lead_id,
  });
}

async function enlazarMensaje(db, wamid, leadId) {
  await rest(db, 'whatsapp_mensajes?wamid=eq.' + encodeURIComponent(wamid), {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ lead_id: leadId }),
  });
}

async function procesarMensaje(db, m, nombres, inicioAviso) {
  const waId = String(m.from || '').replace(/\D/g, '');
  if (!m.id || !waId) return;
  // m.timestamp = cuándo lo envió el cliente (segundos); mide la demora de Meta en avisarnos.
  const enviadoEn = Number(m.timestamp) || null;
  const tiempos = { meta_s: enviadoEn ? Math.round((inicioAviso / 1000 - enviadoEn) * 10) / 10 : null };
  const tGuardar = Date.now();
  if (!(await marcarProcesado(db, m.id, waId))) return;

  let datos;
  try {
    const telefono = '+' + waId;
    const texto = textoDelMensaje(m).replace(/\r/g, '').trim().slice(0, MAX_TEXTO) || '[mensaje vacío]';
    const nombrePerfil = (nombres[waId] || '').trim();
    const nombre = nombrePerfil || 'WhatsApp ' + telefono;
    let leadId = await buscarLead(db, telefono);
    const nuevo = !leadId;
    if (nuevo) leadId = await crearLead(db, { nombre, telefono, texto });
    await registrarActividad(db, leadId, 'Mensaje recibido por WhatsApp: ' + texto);
    await enlazarMensaje(db, m.id, leadId);
    await guardarConversacion(db, { lead_id: leadId, direccion: 'entrante', autor: 'cliente', texto: texto.slice(0, 5000), wamid: m.id });
    tiempos.guardar_s = seg(tGuardar);
    datos = { leadId, waId, telefono, nombre, nombrePerfil, texto, nuevo, wamid: m.id, enviadoEn, tiempos };
  } catch (err) {
    // Si falla después de marcarlo, se libera para que el reintento de Meta lo procese.
    await rest(db, 'whatsapp_mensajes?wamid=eq.' + encodeURIComponent(m.id), { method: 'DELETE' }).catch(() => {});
    throw err;
  }

  // El mensaje ya quedó guardado: desde aquí nada provoca reintentos.
  let reciente = true;
  try {
    reciente = await escribioHacePoco(db, waId, m.id);
  } catch (err) {
    console.error('No se pudo revisar la conversación previa', err);
  }
  // La agente (y la bienvenida de respaldo) siguen después de responder 200 a Meta.
  waitUntil(despuesDeGuardar(db, datos, reciente));
}

module.exports = async function handler(req, res) {
  // 1) Verificación del webhook (Meta la hace una vez al guardar la URL).
  if (req.method === 'GET') {
    const q = req.query || {};
    const token = process.env.WHATSAPP_VERIFY_TOKEN;
    if (token && q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === token) {
      res.setHeader('Content-Type', 'text/plain');
      return res.status(200).send(String(q['hub.challenge'] || ''));
    }
    return res.status(403).send('Forbidden');
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).send('Method Not Allowed');
  }

  // 2) Avisos de mensajes: primero se comprueba que vengan de Meta.
  const secreto = process.env.WHATSAPP_APP_SECRET;
  if (!secreto) {
    console.error('WHATSAPP_APP_SECRET no configurada: aviso rechazado');
    return res.status(500).send('Not configured');
  }
  const inicioAviso = Date.now();
  const raw = await leerCuerpo(req);
  if (!firmaValida(raw, req.headers['x-hub-signature-256'], secreto)) {
    return res.status(401).send('Invalid signature');
  }

  let body;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    return res.status(400).send('Bad JSON');
  }

  const db = supabase();
  if (!db) {
    console.error('SUPABASE_SERVICE_ROLE_KEY no configurada: mensajes de WhatsApp sin guardar');
    return res.status(500).send('Not configured');
  }

  let fallos = 0;
  for (const entrada of body.entry || []) {
    for (const cambio of entrada.changes || []) {
      if (cambio.field !== 'messages') continue;
      const v = cambio.value || {};
      const nombres = {};
      for (const c of v.contacts || []) {
        if (c.wa_id) nombres[String(c.wa_id).replace(/\D/g, '')] = (c.profile && c.profile.name) || '';
      }
      // De los estados solo interesa "failed": Meta aceptó el mensaje pero no lo entregó.
      for (const s of v.statuses || []) {
        if (s.status === 'failed' && s.id) waitUntil(registrarNoEntregado(db, s).catch((err) => console.error('Mensaje no entregado', err)));
      }
      for (const m of v.messages || []) {
        try {
          await procesarMensaje(db, m, nombres, inicioAviso);
        } catch (err) {
          fallos += 1;
          console.error('Error al procesar mensaje de WhatsApp', err);
        }
      }
    }
  }

  // Si algo falló, 500 hace que Meta reintente; los ya guardados se saltan por su wamid.
  return res.status(fallos ? 500 : 200).send(fallos ? 'Retry' : 'OK');
};
