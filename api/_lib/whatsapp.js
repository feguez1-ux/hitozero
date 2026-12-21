// Envío de mensajes por WhatsApp Cloud API.
//   WHATSAPP_TOKEN            token permanente del usuario del sistema de Meta.
//   WHATSAPP_PHONE_NUMBER_ID  (opcional) por defecto 1555796987617739 (+56 9 2189 0707).

const GRAPH = 'https://graph.facebook.com/v27.0/';

async function enviar(cuerpo) {
  const token = process.env.WHATSAPP_TOKEN;
  if (!token) throw new Error('WHATSAPP_TOKEN no configurado');
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || '1555796987617739';
  const r = await fetch(GRAPH + phoneId + '/messages', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ messaging_product: 'whatsapp', recipient_type: 'individual' }, cuerpo)),
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error('WhatsApp ' + r.status + ' ' + JSON.stringify(datos.error || datos));
    err.codigo = datos.error && datos.error.code;
    throw err;
  }
  return (datos.messages && datos.messages[0] && datos.messages[0].id) || null; // wamid
}

// Texto libre: solo se permite dentro de las 24 h desde el último mensaje del cliente.
function enviarTexto(waId, texto) {
  return enviar({ to: waId, type: 'text', text: { body: String(texto).slice(0, 4096), preview_url: false } });
}

// Plantilla aprobada por Meta, con variables {{1}}, {{2}}… en el cuerpo.
function enviarPlantilla(waId, nombre, variables, idioma) {
  const plantilla = { name: nombre, language: { code: idioma || 'es' } };
  if (variables && variables.length) {
    plantilla.components = [{
      type: 'body',
      parameters: variables.map((v) => ({ type: 'text', text: String(v).slice(0, 900) })),
    }];
  }
  return enviar({ to: waId, type: 'template', template: plantilla });
}

module.exports = { enviarTexto, enviarPlantilla };
