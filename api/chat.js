// Función de Vercel: chat por áreas del panel. Solo administradores.
//
// POST /api/chat  { area, conversacion?, texto, pieza? }
//   → { ok, conversacion, respuesta, acciones, gasto }
//
// Guarda borradores para revisar. No aprueba, no publica en Instagram ni crea anuncios.

const { conectar } = require('./_lib/db');
const { usuarioAdmin, UUID } = require('./_lib/admin');
const { responder, ErrorPanel } = require('./_lib/chat');

const id = (v) => (UUID.test(String(v || '')) ? String(v) : null);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });

  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!(await usuarioAdmin(db, token))) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const texto = String(body.texto || '').trim();
    if (!texto) return res.status(400).json({ ok: false, error: 'Escribe un mensaje.' });
    if (texto.length > 8000) return res.status(400).json({ ok: false, error: 'El mensaje es muy largo: el máximo es de 8.000 caracteres.' });
    if (body.conversacion && !id(body.conversacion)) return res.status(400).json({ ok: false, error: 'Conversación no válida.' });

    const r = await responder(db, { area: String(body.area || ''), conversacion: id(body.conversacion), texto, pieza: id(body.pieza) });
    return res.status(200).json(Object.assign({ ok: true }, r));
  } catch (err) {
    if (err instanceof ErrorPanel) return res.status(err.status).json({ ok: false, error: err.message });
    console.error('Chat del panel', err);
    const sinSaldo = /credit balance|usage limit/i.test(String(err.message));
    return res.status(500).json({
      ok: false,
      error: sinSaldo ? 'La cuenta de Claude no tiene saldo o llegó a su límite mensual. Revísalo en la consola de Claude.'
        : 'El chat falló. Intenta de nuevo en un minuto.',
    });
  }
};
