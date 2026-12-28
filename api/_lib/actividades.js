// Clasifica los eventos de Google Calendar. La misma regla vale para Mi semana, las reuniones
// del Resumen, las Alertas y el correo diario.

const pr = require('./prioridad');

// Tipo de actividad → color en Google Calendar, para que se distinga igual en el celular.
const COLORES = { reunion: '7', contacto: '11', trabajo: '9', marketing: '3', administracion: '5', personal: '6' };
// Tipo por el título, para los eventos que se crearon en Google y no traen tipo.
const PISTAS = [
  ['personal', /gimnasio|\bgym\b|entren|almuerzo|dentista|m[eé]dic|doctor|cumplea|familia|vacacion|colegio/i],
  ['reunion', /^\s*(reuni[oó]n|junta|entrevista)\b/i],
  ['contacto', /whatsapp|llamar|llamada|coordinar|contactar|responder|seguimiento/i],
  ['marketing', /marketing|campa[ñn]a|instagram|publicaci|anuncio|\breels?\b|videos?\b/i],
  ['administracion', /\bpag(o|ar)\b|factura|banco|gasto|impuesto|\bsii\b|contab|cobr(o|ar)/i],
];

function tipoDe(ev) {
  if (pr.leadDe(ev)) return 'reunion';
  const guardado = pr.privadas(ev).hz_tipo;
  if (COLORES[guardado]) return guardado;
  const pista = (PISTAS.find(([, re]) => re.test(ev.summary || '')) || [])[0];
  // Con invitados o enlace de Meet es una reunión, salvo que el título diga que es algo personal.
  if (pista !== 'personal' && (pr.invitados(ev).length || ev.hangoutLink)) return 'reunion';
  return pista || 'trabajo';
}

const rechazada = (ev) => (ev.attendees || []).some((a) => a.self && a.responseStatus === 'declined');
// Las que se muestran como reunión: con hora y no rechazadas.
const esReunion = (ev) => ev.status !== 'cancelled' && !ev.start.date && !rechazada(ev) && tipoDe(ev) === 'reunion';

module.exports = { COLORES, tipoDe, rechazada, esReunion };
