// Datos del cliente para escribirle por WhatsApp desde el número de la empresa.
const { pedir, q } = require('./db');

const VENTANA_LIBRE_MS = 23.5 * 3600 * 1000; // margen bajo las 24 h de Meta

function primerNombre(lead) {
  return (String(lead.nombre || '').trim().split(/\s+/)[0] || 'hola').slice(0, 40);
}

// Número de WhatsApp del lead: el último que nos escribió, o su teléfono.
async function waIdDe(db, lead) {
  const m = await pedir(db, 'whatsapp_mensajes?select=wa_id&lead_id=eq.' + q(lead.id) + '&order=created_at.desc&limit=1');
  if (m && m[0]) return m[0].wa_id;
  let d = String(lead.telefono || '').replace(/\D/g, '');
  if (d.length === 9 && d[0] === '9') d = '56' + d;
  return d.length >= 11 ? d : null;
}

async function ventanaAbierta(db, leadId) {
  const f = await pedir(db, 'whatsapp_conversacion?select=created_at&autor=eq.cliente&lead_id=eq.' + q(leadId) +
    '&order=created_at.desc&limit=1');
  return !!(f && f[0] && Date.now() - new Date(f[0].created_at).getTime() < VENTANA_LIBRE_MS);
}

module.exports = { primerNombre, waIdDe, ventanaAbierta };
