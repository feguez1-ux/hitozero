// Acceso a Supabase vía REST con la llave de servicio (solo en funciones de Vercel).

function encabezados(key) {
  const h = { apikey: key, 'Content-Type': 'application/json' };
  // Las llaves antiguas (JWT) también van como Bearer; las nuevas sb_secret_ solo en apikey.
  if (key.startsWith('eyJ')) h.Authorization = 'Bearer ' + key;
  return h;
}

function conectar() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  const url = (process.env.SUPABASE_URL || 'https://oyrveduzpclurohzqfsp.supabase.co').replace(/\/$/, '');
  return { url, headers: encabezados(key) };
}

async function rest(db, ruta, opciones) {
  return fetch(db.url + '/rest/v1/' + ruta, Object.assign({}, opciones, {
    headers: Object.assign({}, db.headers, (opciones && opciones.headers) || {}),
  }));
}

// Igual que rest, pero lanza error si la respuesta no es 2xx y devuelve el JSON (o null).
async function pedir(db, ruta, opciones) {
  const r = await rest(db, ruta, opciones);
  if (!r.ok) throw new Error('Supabase ' + ruta.split('?')[0] + ' ' + r.status + ' ' + (await r.text()));
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

const q = encodeURIComponent;

module.exports = { conectar, rest, pedir, q };
