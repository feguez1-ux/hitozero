// Prioridad a los clientes nuevos: qué se puede mover en la agenda y a dónde.
// Solo cálculo (sin red ni zona horaria: todo en milisegundos), para poder probarlo aparte.
//
// Regla: todo evento es FIJO salvo que Felipe lo marque como "se puede mover" en el panel.
// Y aunque esté marcado, nunca se mueve si es una reunión con un cliente o con otras personas,
// si dura todo el día, si lo creó otra persona o si ya empezó.

const PROPIEDAD_MOVIBLE = 'hz_movible';
const PROPIEDAD_HECHA = 'hz_hecha'; // cierre del día, ver cierre.js
const FICHA = /\/panel\/#\/lead\/([0-9a-f-]{36})/i;
const PASO_MS = 15 * 60000;
const DIA_MS = 86400000;

const privadas = (ev) => (ev.extendedProperties && ev.extendedProperties.private) || {};

// Id del lead si el evento es una reunión con un cliente (o null).
function leadDe(ev) {
  const id = privadas(ev).hz_lead;
  if (id) return id;
  const m = FICHA.exec(ev.description || '');
  return m ? m[1] : null;
}

const invitados = (ev) => (ev.attendees || []).filter((a) => !a.self && !a.resource);

// Por qué el evento no se puede marcar como movible (o null si se puede).
function motivoFijo(ev) {
  if (leadDe(ev)) return 'cliente';
  if (invitados(ev).length || ev.attendeesOmitted) return 'invitados';
  if (ev.organizer && !ev.organizer.self) return 'ajeno';
  if (ev.start && ev.start.date) return 'todo_el_dia';
  if (ev.eventType && ev.eventType !== 'default') return 'especial';
  return null;
}

const esMovible = (ev) => privadas(ev)[PROPIEDAD_MOVIBLE] === '1' && !motivoFijo(ev);

// ¿Ocupa la agenda? (igual que Google: no cuentan los marcados "Disponible" ni los rechazados;
// además, lo que Felipe ya marcó como hecho deja libre su hora)
function ocupa(ev) {
  if (ev.status === 'cancelled' || ev.transparency === 'transparent') return false;
  if (privadas(ev)[PROPIEDAD_HECHA] === '1') return false;
  if (ev.eventType === 'workingLocation' || ev.eventType === 'birthday') return false;
  return !(ev.attendees || []).some((a) => a.self && a.responseStatus === 'declined');
}

const chocan = (a, b, c, d) => a < d && b > c;

// Busca dónde poner una actividad: primero el mismo día, lo más cerca de su hora; si no cabe, el
// siguiente día con espacio. tramos: jornadas [{ ini, fin }] en orden. Devuelve el inicio o null.
function buscarEspacio({ ini, fin, tramos, ocupado, minimo }) {
  const largo = fin - ini;
  const desde = tramos.findIndex((t) => t.fin > ini);
  // Una actividad fuera de la jornada, o de un día sin jornada, parte en la primera jornada siguiente.
  for (const t of desde < 0 ? [] : tramos.slice(desde)) {
    let mejor = null;
    const ideal = ini + Math.round((t.ini - ini) / DIA_MS) * DIA_MS; // la misma hora, en ese día
    for (let s = t.ini; s + largo <= t.fin; s += PASO_MS) {
      if (s < minimo || ocupado.some(([a, b]) => chocan(s, s + largo, a, b))) continue;
      if (mejor === null || Math.abs(s - ideal) <= Math.abs(mejor - ideal)) mejor = s;
    }
    if (mejor !== null) return mejor;
  }
  return null;
}

// ¿Cabe la reunión [ini, fin]? Devuelve la lista de actividades que habría que mover (vacía si
// está libre) o null si no se puede porque hay algo fijo o una actividad no tiene a dónde ir.
// eventos: [{ id, titulo, ini, fin, movible }]
function planificar({ ini, fin, margen, eventos, tramos, minimo }) {
  const porMover = [];
  const ocupado = [[ini, fin]];
  for (const e of eventos) {
    const movible = e.movible && e.ini > minimo;
    if (!movible && chocan(ini - margen, fin + margen, e.ini, e.fin)) return null;
    if (movible && chocan(ini, fin, e.ini, e.fin)) porMover.push(e);
    else ocupado.push([e.ini, e.fin]);
  }
  porMover.sort((a, b) => (b.fin - b.ini) - (a.fin - a.ini)); // las más largas primero: cuesta más ubicarlas
  const movimientos = [];
  for (const e of porMover) {
    const s = buscarEspacio({ ini: e.ini, fin: e.fin, tramos, ocupado, minimo });
    if (s === null) return null;
    ocupado.push([s, s + (e.fin - e.ini)]);
    movimientos.push({ id: e.id, titulo: e.titulo, de: e.ini, a: s, hasta: s + (e.fin - e.ini) });
  }
  return movimientos;
}

module.exports = { PROPIEDAD_MOVIBLE, PROPIEDAD_HECHA, privadas, leadDe, invitados, motivoFijo, esMovible, ocupa, buscarEspacio, planificar };
