// Mensaje de seguimiento para clientes que no han escrito en las últimas 24 horas.
// Meta solo permite una plantilla aprobada. El texto de aquí debe ser idéntico al aprobado en
// el Administrador de WhatsApp: es el que se muestra y se guarda en la conversación.
//   WHATSAPP_PLANTILLA_SEGUIMIENTO  (opcional) por defecto seguimiento_cliente
const PLANTILLA = process.env.WHATSAPP_PLANTILLA_SEGUIMIENTO || 'seguimiento_cliente';
const IDIOMA = process.env.WHATSAPP_PLANTILLA_IDIOMA || 'es';
const TEXTO =
  'Hola {{1}}, te escribimos de Hito Zero para dar seguimiento a {{2}}.\n\n' +
  '¿Quieres que lo conversemos? Responde este mensaje y coordinamos el día y la hora que más te acomode.';

// {{2}} sugerido según la etapa; se puede cambiar antes de enviar.
const TEMAS = {
  nuevo: 'nuestro contacto',
  contactado: 'la reunión de diagnóstico',
  reunion_agendada: 'nuestra reunión',
  diagnostico: 'tu cotización',
  propuesta: 'la propuesta que te enviamos',
  negociacion: 'la propuesta que estamos conversando',
  ganado: 'tu proyecto',
};

// Meta no acepta saltos de línea ni espacios repetidos dentro de una variable.
function limpiarTema(v) {
  return String(v || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
}

function armar(nombre, tema) {
  return TEXTO.replace('{{1}}', () => nombre).replace('{{2}}', () => tema);
}

module.exports = { PLANTILLA, IDIOMA, TEMAS, limpiarTema, armar };
