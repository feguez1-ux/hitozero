// Cierre del día: qué actividades se revisan y a dónde pasa lo que no se hizo.
// La marca queda en el propio evento de Google (propiedad privada hz_hecha: '1' hecha, '0' no se hizo).
// Nada se mueve ni se elimina sin que Felipe lo indique.

const cal = require('./calendario');
const pr = require('./prioridad');
const { rechazada } = require('./actividades');

const PASO_MS = 15 * 60000;
const DIAS_BUSQUEDA = 7;
const HORAS_PERSONAL = ['07:00', '21:00']; // lo personal no depende del horario de reuniones

const marca = (ev) => ({ 1: true, 0: false })[pr.privadas(ev)[pr.PROPIEDAD_HECHA]] ?? null;

// Las reuniones con ficha no se revisan aquí: su resultado se registra en la ficha del cliente.
const revisable = (ev) => ev.status !== 'cancelled' && Boolean(ev.start.dateTime) && !pr.leadDe(ev) && !rechazada(ev) &&
  !['workingLocation', 'birthday', 'outOfOffice'].includes(ev.eventType);

// Actividades de un día que siguen sin marcar.
async function pendientes(dia) {
  const ini = cal.instante({ date: dia }), fin = ini + 86400000;
  const eventos = await cal.listarEventos({ timeMin: new Date(ini).toISOString(), timeMax: new Date(fin).toISOString() });
  return eventos.filter((e) => revisable(e) && marca(e) === null && cal.diaIso(new Date(cal.instante(e.start))) === dia);
}

// Espacio para una actividad que no se hizo: el día siguiente a la misma hora o lo más cerca posible;
// si es de un día anterior, desde hoy. Devuelve el inicio en milisegundos, o null si no hay espacio.
async function siguienteEspacio(ev, { horario, personal }) {
  const ini = cal.instante(ev.start), largo = cal.instante(ev.end) - ini, ahora = Date.now();
  const hoy = cal.diaIso(new Date(ahora)), propio = cal.diaIso(new Date(ini));
  const mediodia = (f, n) => new Date(cal.instante({ date: f }) + (n * 24 + 12) * 3600000);
  const desde = propio < hoy ? mediodia(hoy, 0) : mediodia(propio, 1);
  const inicioDia = new Date(cal.instante({ date: cal.diaIso(desde) }));
  const hasta = new Date(inicioDia.getTime() + (DIAS_BUSQUEDA + 1) * 86400000);
  const [ocupado, festivos] = await Promise.all([cal.ocupadoEntre(inicioDia, hasta, ev.id), personal ? new Set() : cal.feriados(inicioDia, hasta)]);
  const jornada = personal ? Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, HORAS_PERSONAL])) : horario;
  const tramos = cal.jornadas(jornada, desde, DIAS_BUSQUEDA).filter((t) => !festivos.has(t.dia));
  const minimo = Math.ceil((ahora + 5 * 60000) / PASO_MS) * PASO_MS;
  for (const t of tramos) {
    // La misma hora de reloj, en el día que se está probando.
    const [y, m, d] = t.dia.split('-').map(Number), [h, mi] = cal.fechaLocalIso(new Date(ini)).slice(11, 16).split(':').map(Number);
    const s = pr.buscarEspacio({ ini: cal.localAUtc(y, m, d, h, mi).getTime(), fin: cal.localAUtc(y, m, d, h, mi).getTime() + largo, tramos: [t], ocupado, minimo });
    if (s !== null) return s;
  }
  return null;
}

module.exports = { marca, revisable, pendientes, siguienteEspacio };
