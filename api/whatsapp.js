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
// Meta reintenta el aviso si no recibe 200, así que siempre se responde 200 una vez
// validada la firma, y los mensajes repetidos se descartan por su id (wamid).

const crypto = require('crypto');

const MAX_TEXTO = 4000;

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

async function registrarActividad(db, leadId, texto) {
  const r = await rest(db, 'actividades', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      lead_id: leadId,
      tipo: 'whatsapp',
      descripcion: ('Mensaje recibido por WhatsApp: ' + texto).slice(0, 5000),
    }),
  });
  if (!r.ok) throw new Error('actividades ' + r.status + ' ' + (await r.text()));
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

  try {
    const telefono = '+' + waId;
    const texto = textoDelMensaje(m).replace(/\r/g, '').trim().slice(0, MAX_TEXTO) || '[mensaje vacío]';
    let leadId = await buscarLead(db, telefono);
    if (!leadId) {
      const nombre = (nombres[waId] || '').trim() || 'WhatsApp ' + telefono;
      leadId = await crearLead(db, { nombre, telefono, texto });
    }
    await registrarActividad(db, leadId, texto);
    await enlazarMensaje(db, m.id, leadId);
  } catch (err) {
    // Si falla después de marcarlo, se libera para que el reintento de Meta lo procese.
    await rest(db, 'whatsapp_mensajes?wamid=eq.' + encodeURIComponent(m.id), { method: 'DELETE' }).catch(() => {});
    throw err;
  }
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
