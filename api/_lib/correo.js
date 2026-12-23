// Avisos por correo a Hito Zero (Resend).
//   RESEND_API_KEY, CONTACT_TO (por defecto contacto@hitozero.cl), CONTACT_FROM, PANEL_URL.

function escapar(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function linkLead(leadId) {
  const panel = (process.env.PANEL_URL || 'https://hitozero.cl/panel/').replace(/\/?$/, '/');
  return panel + '#/lead/' + leadId;
}

// filas: [[etiqueta, valor], …]. boton (opcional): { texto, url }; con leadId enlaza a su ficha.
async function avisar({ asunto, titulo, filas, leadId, boton }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('RESEND_API_KEY no configurada: aviso no enviado:', asunto);
    return false;
  }
  const to = process.env.CONTACT_TO || 'contacto@hitozero.cl';
  const from = process.env.CONTACT_FROM || 'Hito Zero <web@hitozero.cl>';
  const link = boton ? boton.url : leadId ? linkLead(leadId) : null;
  const textoBoton = boton ? boton.texto : 'Ver en el panel';
  const texto = titulo + '\n\n' + filas.map(([k, v]) => k + ': ' + v).join('\n') + (link ? '\n\n' + textoBoton + ': ' + link : '');
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#061443">' +
    '<h2 style="margin:0 0 12px">' + escapar(titulo) + '</h2>' +
    filas.map(([k, v]) => '<p style="margin:6px 0"><b>' + escapar(k) + ':</b> ' + escapar(v).replace(/\n/g, '<br>') + '</p>').join('') +
    (link ? '<p style="margin:18px 0"><a href="' + escapar(link) + '" style="background:#061443;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">' + escapar(textoBoton) + '</a></p>' : '') +
    '</div>';
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: asunto, text: texto, html }),
  });
  if (!r.ok) {
    console.error('Resend error', r.status, await r.text());
    return false;
  }
  return true;
}

module.exports = { avisar, escapar, linkLead };
