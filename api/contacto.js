// Función de Vercel: recibe el formulario de contacto y lo envía por correo con Resend.
// Variables de entorno (Vercel → Settings → Environment Variables):
//   RESEND_API_KEY  (obligatoria) clave de API de Resend
//   CONTACT_TO      (opcional)    destino; por defecto contacto@hitozero.cl
//   CONTACT_FROM    (opcional)    remitente; por defecto "Hito Zero <web@hitozero.cl>"
//                                 (antes de verificar el dominio en Resend usar "Hito Zero <onboarding@resend.dev>")

const MAX = { nombre: 120, empresa: 160, correo: 200, mensaje: 5000 };

function limpiar(v, max) {
  return String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);
}

function escapar(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Método no permitido' });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }

  // Trampa anti-spam: campo oculto que una persona nunca completa.
  if (body.sitio) return res.status(200).json({ ok: true });

  const nombre = limpiar(body.nombre, MAX.nombre);
  const empresa = limpiar(body.empresa, MAX.empresa);
  const correo = limpiar(body.correo, MAX.correo);
  const mensaje = limpiar(body.mensaje, MAX.mensaje);

  if (!nombre || !mensaje || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    return res.status(400).json({ ok: false, error: 'Revisa tu nombre, correo y mensaje.' });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ ok: false, error: 'Canal de correo no configurado' });
  }

  const to = process.env.CONTACT_TO || 'contacto@hitozero.cl';
  const from = process.env.CONTACT_FROM || 'Hito Zero <web@hitozero.cl>';

  const texto =
    'Nueva solicitud de consultoría gratuita desde hitozero.cl\n\n' +
    'Nombre: ' + nombre + '\n' +
    'Empresa: ' + (empresa || '—') + '\n' +
    'Correo: ' + correo + '\n\n' +
    'Mensaje:\n' + mensaje + '\n';

  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#061443">' +
    '<h2 style="margin:0 0 12px">Nueva solicitud de consultoría gratuita</h2>' +
    '<p><b>Nombre:</b> ' + escapar(nombre) + '<br>' +
    '<b>Empresa:</b> ' + escapar(empresa || '—') + '<br>' +
    '<b>Correo:</b> <a href="mailto:' + escapar(correo) + '">' + escapar(correo) + '</a></p>' +
    '<p><b>Mensaje:</b><br>' + escapar(mensaje).replace(/\n/g, '<br>') + '</p>' +
    '<p style="color:#6b7a99;font-size:12px">Enviado desde el formulario de hitozero.cl</p></div>';

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: correo,
        subject: 'Consultoría gratuita - ' + nombre + (empresa ? ' (' + empresa + ')' : ''),
        text: texto,
        html,
      }),
    });
    if (!r.ok) {
      const detalle = await r.text();
      console.error('Resend error', r.status, detalle);
      return res.status(502).json({ ok: false, error: 'No se pudo enviar' });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Error de envío', err);
    return res.status(502).json({ ok: false, error: 'No se pudo enviar' });
  }
};
