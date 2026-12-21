// Valida que el token de sesión de Supabase (enviado por el panel) sea de un administrador.
const { pedir, q } = require('./db');

const UUID = /^[0-9a-f-]{36}$/i;

async function usuarioAdmin(db, token) {
  if (!token) return null;
  const publica = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  const r = await fetch(db.url + '/auth/v1/user', { headers: { apikey: publica, Authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  const user = await r.json();
  if (!user || !user.id || !UUID.test(user.id)) return null;
  const admin = await pedir(db, 'administradores?select=user_id&user_id=eq.' + q(user.id));
  return admin && admin.length ? user : null;
}

module.exports = { usuarioAdmin, UUID };
