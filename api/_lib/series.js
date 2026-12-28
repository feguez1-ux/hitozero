// Actividades que se repiten cada semana: del formulario del panel a la regla de Google Calendar
// (RRULE) y al revés. Solo cálculo, sin red.
//
// Una serie es un evento "maestro" con su regla; cada día es una ocurrencia con id propio
// (<maestro>_<fecha>), que se puede mover, marcar o eliminar sin tocar a las demás.

const cal = require('./calendario');

const CODIGOS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']; // 1 = lunes … 7 = domingo
const compacto = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
const masDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const diaSemana = (f) => new Date(f + 'T12:00:00Z').getUTCDay() || 7;

// Último instante del día en Santiago, como lo pide Google (en UTC; solo la fecha si dura todo el día).
const limite = (fecha, todoElDia) => (todoElDia ? fecha.replace(/-/g, '') : compacto(cal.instante({ date: masDias(fecha, 1) }) - 1000));

// dias: [1..7]; hasta: último día incluido (AAAA-MM-DD) o null.
function regla({ dias, hasta }, todoElDia) {
  return ['RRULE:FREQ=WEEKLY;BYDAY=' + [...dias].sort().map((d) => CODIGOS[d - 1]).join(',') + (hasta ? ';UNTIL=' + limite(hasta, todoElDia) : '')];
}

// Primer día, desde la fecha indicada, que cae en uno de los días elegidos.
function primerDia(fecha, dias) {
  let f = fecha;
  while (!dias.includes(diaSemana(f))) f = masDias(f, 1);
  return f;
}

// Regla de Google → { simple, dias, hasta }. simple: false si no se puede expresar en el panel
// (cada dos semanas, mensual, un número de veces…).
function leerRegla(maestro) {
  const lineas = maestro.recurrence || [];
  const reglas = lineas.filter((l) => l.startsWith('RRULE:'));
  const p = Object.fromEntries((reglas[0] || '').slice(6).split(';').map((x) => x.split('=')));
  const fechaInicio = maestro.start.date || cal.fechaLocalIso(new Date(cal.instante(maestro.start))).slice(0, 10);
  const dias = p.BYDAY ? p.BYDAY.split(',').map((d) => CODIGOS.indexOf(d) + 1) : p.FREQ === 'DAILY' ? [1, 2, 3, 4, 5, 6, 7] : [diaSemana(fechaInicio)];
  const simple = reglas.length === 1 && lineas.every((l) => /^(RRULE|EXDATE)/.test(l)) && ['WEEKLY', 'DAILY'].includes(p.FREQ) &&
    (p.INTERVAL || '1') === '1' && dias.every(Boolean) &&
    Object.keys(p).every((k) => ['FREQ', 'BYDAY', 'UNTIL', 'INTERVAL', 'WKST'].includes(k));
  let hasta = null;
  if (p.UNTIL) {
    const [, y, m, d, hora] = /^(\d{4})(\d\d)(\d\d)(?:T(\d{6})Z?)?/.exec(p.UNTIL);
    hasta = hora ? cal.fechaLocalIso(new Date(Date.UTC(+y, m - 1, +d, +hora.slice(0, 2), +hora.slice(2, 4), +hora.slice(4)))).slice(0, 10) : y + '-' + m + '-' + d;
  }
  return { simple, dias, hasta };
}

// La misma regla, terminada justo antes de una ocurrencia: lo anterior se conserva.
function cortarAntes(maestro, original) {
  const hasta = original.date ? masDias(original.date, -1).replace(/-/g, '') : compacto(cal.instante(original) - 1000);
  return maestro.recurrence.map((l) => (!l.startsWith('RRULE:') ? l
    : l.split(';').filter((x) => !/^(UNTIL|COUNT)=/.test(x)).join(';') + ';UNTIL=' + hasta));
}

module.exports = { regla, primerDia, leerRegla, cortarAntes, masDias };
