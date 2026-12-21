// Función de Vercel: correos y documentos tipo de Hito Zero para un lead (panel → Documentos).
// Solo administradores: el panel envía el token de sesión de Supabase y aquí se valida.
//
// POST /api/documento  { accion: 'vista' | 'enviar', plantilla, lead_id, para }
//   * vista: devuelve el asunto, el correo (HTML) y los PDF en base64, sin enviar nada.
//   * enviar: envía el correo por Resend al correo "para" (con copia oculta a CONTACT_TO),
//     lo registra en documentos_enviados y en el historial del lead (actividad "correo").
//
// Variables: RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY; opcionales DOCS_FROM, DOCS_REPLY_TO, CONTACT_TO.

const { conectar, pedir, q } = require('./_lib/db');
const { PLANTILLAS } = require('./_lib/plantillas');

const UUID = /^[0-9a-f-]{36}$/i;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    const accion = body.accion === 'enviar' ? 'enviar' : 'vista';
    const plantilla = PLANTILLAS[body.plantilla];
    const leadId = String(body.lead_id || '');
    if (!plantilla) return res.status(400).json({ ok: false, error: 'Plantilla no válida' });
    if (!UUID.test(leadId)) return res.status(400).json({ ok: false, error: 'Lead no válido' });

    const filas = await pedir(db, 'leads?select=id,nombre,empresa,correo,telefono,monto_estimado&id=eq.' + q(leadId));
    const lead = filas && filas[0];
    if (!lead) return res.status(404).json({ ok: false, error: 'Lead no encontrado' });
    const falta = plantilla.requiere && plantilla.requiere(lead);
    if (falta) return res.status(400).json({ ok: false, error: falta });

    if (accion === 'vista') {
      const doc = await plantilla.armar(lead, null);
      return res.status(200).json({
        ok: true, asunto: doc.asunto, html: doc.html,
        adjuntos: doc.adjuntos.map((a) => ({ nombre: a.nombre, base64: a.contenido.toString('base64') })),
      });
    }

    // ----- Enviar -----
    const para = String(body.para || '').trim().toLowerCase();
    if (!CORREO.test(para) || para.length > 200) return res.status(400).json({ ok: false, error: 'Revisa el correo del cliente.' });
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return res.status(500).json({ ok: false, error: 'Falta RESEND_API_KEY en este entorno de Vercel: no se envió nada.' });

    let extra = null;
    if (body.plantilla === 'cotizacion') {
      const n = await pedir(db, 'rpc/siguiente_cotizacion', { method: 'POST', body: '{}' });
      extra = { numero: Number(n) };
    }
    const doc = await plantilla.armar(lead, extra);

    const copia = process.env.CONTACT_TO || 'contacto@hitozero.cl';
    const envio = {
      from: process.env.DOCS_FROM || 'Felipe Rodríguez | Hito Zero <contacto@hitozero.cl>',
      to: [para],
      bcc: [copia],
      reply_to: process.env.DOCS_REPLY_TO || 'frodriguez@hitozero.cl',
      subject: doc.asunto,
      html: doc.html,
      text: doc.texto,
      attachments: doc.adjuntos.map((a) => ({ filename: a.nombre, content: a.contenido.toString('base64') })),
    };
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(envio),
    });
    const respuesta = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('Resend error', r.status, respuesta);
      return res.status(502).json({ ok: false, error: 'El servicio de correo rechazó el envío (' + r.status + '). No se envió nada.' });
    }

    await pedir(db, 'documentos_enviados', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        lead_id: leadId, plantilla: body.plantilla, para, asunto: doc.asunto,
        numero: doc.numero || null, monto: doc.monto || null, resend_id: respuesta.id || null, autor: user.id,
      }),
    });
    await pedir(db, 'actividades', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        lead_id: leadId, tipo: 'correo', autor: user.id,
        descripcion: 'Enviado: ' + plantilla.nombre + (doc.numero ? ' N° ' + doc.numero : '') + ' a ' + para +
          (doc.adjuntos.length ? ' (adjunto: ' + doc.adjuntos.map((a) => a.nombre).join(', ') + ')' : ''),
      }),
    });
    // Si el lead no tenía correo, se guarda el que se usó.
    if (!lead.correo) {
      await pedir(db, 'leads?id=eq.' + q(leadId), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ correo: para }) });
    }
    return res.status(200).json({ ok: true, asunto: doc.asunto, numero: doc.numero || null });
  } catch (err) {
    console.error('documento', err);
    return res.status(500).json({ ok: false, error: 'Error inesperado: ' + err.message });
  }
};
