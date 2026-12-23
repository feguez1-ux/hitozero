// Envío de mensajes por WhatsApp Cloud API.
//   WHATSAPP_TOKEN            token permanente del usuario del sistema de Meta.
//   WHATSAPP_PHONE_NUMBER_ID  (opcional) por defecto 1555796987617739 (+56 9 2189 0707).
//   WHATSAPP_WABA_ID          (opcional) cuenta de WhatsApp Business, por defecto 1041622648993112.

const GRAPH = 'https://graph.facebook.com/v27.0/';

// Con esto empieza en la conversación un mensaje que Meta aceptó pero no entregó.
const NO_ENTREGADO = 'No se entregó';

// Errores frecuentes de Meta en palabras simples.
const ERRORES = {
  131026: 'el número no recibe WhatsApp (puede no tener cuenta o estar mal escrito)',
  131042: 'hay un problema con el pago de WhatsApp en Meta',
  131047: 'pasaron más de 24 h desde su último mensaje',
  131049: 'Meta limitó los mensajes a este cliente por ahora; espera al menos un día',
  131050: 'el cliente pidió no recibir este tipo de mensajes',
  132001: 'Meta todavía no aprueba el mensaje de seguimiento',
  132015: 'Meta pausó el mensaje de seguimiento por baja calidad',
  132016: 'Meta desactivó el mensaje de seguimiento por baja calidad',
};
function explicarError(codigo, detalle) {
  return ERRORES[codigo] || 'WhatsApp respondió con el error ' + codigo + (detalle ? ': ' + String(detalle).slice(0, 200) : '');
}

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
    err.detalle = datos.error && datos.error.message;
    throw err;
  }
  return (datos.messages && datos.messages[0] && datos.messages[0].id) || null; // wamid
}

// Texto libre: solo se permite dentro de las 24 h desde el último mensaje del cliente.
function enviarTexto(waId, texto) {
  return enviar({ to: waId, type: 'text', text: { body: String(texto).slice(0, 4096), preview_url: false } });
}

// Lista para tocar (mensaje interactivo): hasta 10 filas; título de fila máx. 24 caracteres,
// descripción 72, botón 20. Igual que el texto libre, solo dentro de las 24 h.
function enviarLista(waId, { cuerpo, boton, seccion, filas }) {
  return enviar({
    to: waId,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: String(cuerpo).slice(0, 4096) },
      action: {
        button: String(boton).slice(0, 20),
        sections: [{
          title: String(seccion).slice(0, 24),
          rows: filas.slice(0, 10).map((f) => ({
            id: String(f.id).slice(0, 200),
            title: String(f.title).slice(0, 24),
            description: f.description ? String(f.description).slice(0, 72) : undefined,
          })),
        }],
      },
    },
  });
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

// Estado de una plantilla en Meta: APPROVED, PENDING, REJECTED, PAUSED…, NO_EXISTE, o
// DESCONOCIDO si no se pudo consultar (el token necesita el permiso whatsapp_business_management).
async function estadoPlantilla(nombre, idioma) {
  try {
    const waba = process.env.WHATSAPP_WABA_ID || '1041622648993112';
    const r = await fetch(GRAPH + waba + '/message_templates?fields=name,status,language&limit=50&name=' + encodeURIComponent(nombre), {
      headers: { Authorization: 'Bearer ' + process.env.WHATSAPP_TOKEN },
    });
    const datos = await r.json();
    if (!r.ok) throw new Error(JSON.stringify(datos.error || datos));
    // El filtro "name" de Meta busca por coincidencia parcial.
    const p = (datos.data || []).find((x) => x.name === nombre && x.language === idioma);
    return p ? p.status : 'NO_EXISTE';
  } catch (e) {
    console.error('estadoPlantilla', nombre, e.message);
    return 'DESCONOCIDO';
  }
}

module.exports = { enviarTexto, enviarLista, enviarPlantilla, estadoPlantilla, explicarError, NO_ENTREGADO };
