// Función de Vercel: prueba de la asistente desde el panel (/panel/#/asistente), sin WhatsApp.
// Solo administradores. No agenda, no guarda datos ni envía mensajes: consulta el calendario
// real solo para mostrar horarios. El costo de la prueba se suma al gasto del mes.
//
// POST /api/simular  { mensajes: [{ autor: 'cliente'|'agente', texto }] }
//   → { ok, respuesta, opciones?, herramientas, costo, modelo }

const { conectar } = require('./_lib/db');
const { usuarioAdmin } = require('./_lib/admin');
const { simular } = require('./_lib/agente');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });

  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!(await usuarioAdmin(db, token))) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const lista = Array.isArray(body.mensajes) ? body.mensajes.slice(-40) : [];
    const historial = lista
      .filter((m) => m && (m.autor === 'cliente' || m.autor === 'agente') && typeof m.texto === 'string' && m.texto.trim())
      .map((m) => ({ autor: m.autor, texto: m.texto.trim().slice(0, 2000) }));
    if (!historial.length) return res.status(400).json({ ok: false, error: 'Escribe un mensaje.' });

    const r = await simular(db, historial);
    return res.status(200).json({ ok: true, ...r, costo: Number(r.costo.toFixed(5)) });
  } catch (err) {
    console.error('Simulación de la asistente', err);
    return res.status(500).json({ ok: false, error: 'La prueba falló: ' + String(err.message || err).slice(0, 300) });
  }
};
