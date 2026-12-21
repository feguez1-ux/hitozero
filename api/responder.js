// Función de Vercel: Felipe responde por WhatsApp desde el panel (/panel, ficha del lead).
// Solo administradores: el panel envía el token de sesión de Supabase y aquí se valida.
//
// POST /api/responder  { lead_id, texto, pausar }
//   * Envía el texto por WhatsApp (solo dentro de las 24 h desde el último mensaje del cliente).
//   * Lo guarda en la conversación como autor "felipe".
//   * Si pausar = true, la asistente IA deja de responder a ese cliente.

const { conectar, pedir, q } = require('./_lib/db');
const { enviarTexto } = require('./_lib/whatsapp');

const VENTANA_MS = 24 * 3600 * 1000;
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

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });

  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = await usuarioAdmin(db, token);
    if (!user) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const leadId = String(body.lead_id || '');
    const texto = String(body.texto || '').trim();
    if (!UUID.test(leadId)) return res.status(400).json({ ok: false, error: 'Lead inválido' });
    if (!texto || texto.length > 4000) return res.status(400).json({ ok: false, error: 'El mensaje debe tener entre 1 y 4000 caracteres.' });

    const ultimo = await pedir(db, 'whatsapp_mensajes?select=wa_id,created_at&lead_id=eq.' + q(leadId) + '&order=created_at.desc&limit=1');
    if (!ultimo || !ultimo.length) return res.status(400).json({ ok: false, error: 'Este cliente no ha escrito por WhatsApp.' });
    if (Date.now() - new Date(ultimo[0].created_at).getTime() > VENTANA_MS) {
      return res.status(400).json({ ok: false, error: 'Pasaron más de 24 h desde su último mensaje; WhatsApp solo permite plantillas aprobadas.' });
    }

    const wamid = await enviarTexto(ultimo[0].wa_id, texto);
    await pedir(db, 'whatsapp_conversacion', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ lead_id: leadId, direccion: 'saliente', autor: 'felipe', texto, wamid }),
    });
    if (body.pausar) {
      await pedir(db, 'leads?id=eq.' + q(leadId), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ agente_activo: false, agente_motivo: 'Felipe respondió personalmente' }),
      });
    }
    await pedir(db, 'actividades', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ lead_id: leadId, tipo: 'whatsapp', descripcion: 'Felipe respondió por WhatsApp: ' + texto.slice(0, 4000), autor: user.id }),
    }).catch(() => {});
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('responder', e);
    return res.status(500).json({ ok: false, error: e.message.slice(0, 300) });
  }
};
