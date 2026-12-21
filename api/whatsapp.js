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
// Meta reintenta el aviso si no recibe 200, así que siempre se responde 200 una vez
// validada la firma, y los mensajes repetidos se descartan por su id (wamid).

const crypto = require('crypto');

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

async function crearLead(db, { nombre, telefono, texto }) {
  const r = await rest(db, 'leads?select=id', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      nombre: nombre.slice(0, 120),
      telefono: telefono.slice(0, 30),
      mensaje: texto.slice(0, 5000),
      origen: 'whatsapp',
    }),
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
  const wa = 'https://wa.me/' + telefono.replace(/\D/g, '');
  const titulo = nuevo ? 'Nuevo lead por WhatsApp' : 'Mensaje de WhatsApp de un lead existente';

  const textoCorreo =
    titulo + '\n\n' +
    'Nombre: ' + nombre + '\n' +
    'Teléfono: ' + telefono + '\n\n' +
    'Mensaje:\n' + texto + '\n\n' +
    'Ver en el panel: ' + linkLead + '\n';
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#061443">' +
    '<h2 style="margin:0 0 12px">' + titulo + '</h2>' +
    '<p><b>Nombre:</b> ' + escapar(nombre) + '<br><b>Teléfono:</b> ' + escapar(telefono) + '</p>' +
    '<p><b>Mensaje:</b><br>' + escapar(texto).replace(/\n/g, '<br>') + '</p>' +
    '<p style="margin:18px 0"><a href="' + escapar(linkLead) + '" style="background:#061443;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Ver en el panel</a></p>' +
    '<p style="color:#6b7a99;font-size:12px">Para responder, usa el número de Hito Zero (no tu WhatsApp personal). ' +
    'Contacto directo: <a href="' + escapar(wa) + '">' + escapar(telefono) + '</a></p></div>';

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

// Bienvenida + aviso cuando empieza una conversación. Nunca lanza error:
// si fallara, Meta reintentaría y el cliente recibiría la bienvenida dos veces.
async function alEmpezarConversacion(db, datos) {
  try {
    const [bienvenida] = await Promise.all([
      enviarBienvenida(datos.waId, datos.nombrePerfil),
      enviarAviso(datos).catch((err) => console.error('Aviso WhatsApp', err)),
    ]);
    if (bienvenida) {
      await registrarActividad(db, datos.leadId, 'Respuesta automática de bienvenida enviada por WhatsApp');
    }
  } catch (err) {
    console.error('Error en bienvenida/aviso de WhatsApp', err);
  }
}

async function enlazarMensaje(db, wamid, leadId) {
  await rest(db, 'whatsapp_mensajes?wamid=eq.' + encodeURIComponent(wamid), {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ lead_id: leadId }),
  });
}

async function procesarMensaje(db, m, nombres) {
  const waId = String(m.from || '').replace(/\D/g, '');
  if (!m.id || !waId) return;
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
    datos = { leadId, waId, telefono, nombre, nombrePerfil, texto, nuevo };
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
  if (!reciente) await alEmpezarConversacion(db, datos);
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
      // v.statuses (entregado, leído) se ignoran por ahora.
      for (const m of v.messages || []) {
        try {
          await procesarMensaje(db, m, nombres);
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
