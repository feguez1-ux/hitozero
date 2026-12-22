// Función de Vercel: lee en Instagram cuántos seguidores tiene la cuenta y guarda el dato del día.
//
//   POST (Supabase, una vez por hora; ver 0016_marketing_plan.sql)
//   GET  (panel, con la sesión del administrador): lee ahora mismo y devuelve el dato.
//
// Queda una fila por día (hora de Chile) con la última lectura. Si Instagram no responde, no se
// guarda nada: un día sin dato queda sin dato.
//
// Usa INSTAGRAM_TOKEN (permiso instagram_basic) e INSTAGRAM_ID, igual que api/publicar.js.

const { conectar, pedir } = require('./_lib/db');
const { usuarioAdmin } = require('./_lib/admin');

const GRAPH = 'https://graph.facebook.com/v27.0/';
const IG_ID = process.env.INSTAGRAM_ID || '17841466701657170';

async function leerInstagram() {
  const r = await fetch(GRAPH + IG_ID + '?fields=followers_count,media_count', {
    headers: { Authorization: 'Bearer ' + process.env.INSTAGRAM_TOKEN }, signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw new Error((j && j.error && j.error.message) || 'Instagram respondió ' + r.status);
  if (!Number.isInteger(j.followers_count)) throw new Error('Instagram no informó los seguidores.');
  return { seguidores: j.followers_count, publicaciones: Number.isInteger(j.media_count) ? j.media_count : null };
}

async function guardar(db, lectura) {
  const ahora = new Date();
  const fila = Object.assign({ fecha: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(ahora), leido_at: ahora.toISOString() }, lectura);
  await pedir(db, 'marketing_seguidores?on_conflict=fecha', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(fila),
  });
  return fila;
}

module.exports = async (req, res) => {
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ ok: false });
  try {
    const clave = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const permitido = clave && (req.method === 'GET'
      ? await usuarioAdmin(db, clave)
      : (await pedir(db, 'rpc/cron_secreto_valido', { method: 'POST', body: JSON.stringify({ p_secreto: clave }) })) === true);
    if (!permitido) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });
    if (!process.env.INSTAGRAM_TOKEN) return res.status(200).json({ ok: false, error: 'Falta conectar la cuenta de Instagram.' });
    let lectura;
    try { lectura = await leerInstagram(); } catch (e) {
      console.error('seguidores', e.message);
      return res.status(200).json({ ok: false, error: 'Instagram no entregó el dato: ' + e.message });
    }
    return res.status(200).json(Object.assign({ ok: true }, await guardar(db, lectura)));
  } catch (e) {
    console.error('seguidores', e);
    return res.status(500).json({ ok: false, error: 'No se pudo guardar la lectura.' });
  }
};
