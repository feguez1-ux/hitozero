// Función de Vercel: registra eventos de la web (visitas y clic en el botón de WhatsApp).
// La llama script.js con navigator.sendBeacon; responde siempre rápido y sin
// datos, para no afectar la navegación de la persona.
//
// Variables de entorno: SUPABASE_SERVICE_ROLE_KEY (obligatoria), SUPABASE_URL (opcional).

const TIPOS = ['whatsapp_click', 'visita'];
// Robots y vistas previas de enlaces (no son personas): no se cuentan.
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|vercel/i;
const UTM_CLAVES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

function limpiar(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }

  const tipo = limpiar(body.tipo, 40);
  if (!TIPOS.includes(tipo)) return res.status(400).end();

  if (tipo === 'visita' && BOTS.test(req.headers['user-agent'] || '')) return res.status(204).end();

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error('SUPABASE_SERVICE_ROLE_KEY no configurada: evento no registrado');
    return res.status(204).end();
  }

  const fila = {
    tipo,
    pagina: limpiar(body.pagina, 300) || null,
    referencia: limpiar(body.referencia, 300) || null,
  };
  const utm = body.utm && typeof body.utm === 'object' ? body.utm : {};
  UTM_CLAVES.forEach((k) => { fila[k] = limpiar(utm[k], 150) || null; });
  if (tipo === 'visita') {
    fila.nueva = body.nueva === true;
    fila.dispositivo = body.dispositivo === 'movil' ? 'movil' : 'escritorio';
  }

  const url = (process.env.SUPABASE_URL || 'https://oyrveduzpclurohzqfsp.supabase.co').replace(/\/$/, '');
  const headers = { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;

  try {
    const r = await fetch(url + '/rest/v1/eventos_web', { method: 'POST', headers, body: JSON.stringify(fila) });
    if (!r.ok) console.error('Supabase error', r.status, await r.text());
  } catch (err) {
    console.error('Error al registrar evento', err);
  }
  return res.status(204).end();
};
