// Google Calendar de Felipe (frodriguez@hitozero.cl) vía OAuth con token de actualización.
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN  (obligatorias)
//   GOOGLE_CALENDAR_ID  (opcional) calendario donde se crean las reuniones; por defecto "primary".
//   GOOGLE_BUSY_CALENDARS (opcional) otros calendarios a considerar como ocupado, separados por coma.
//
// Los horarios ofrecidos salen de agente_config.horario (hora de Santiago) menos los
// eventos fijos del calendario, con 15 minutos de margen entre reuniones. Las actividades que
// Felipe marcó como "se puede mover" no bloquean: se reacomodan al agendar (ver prioridad.js).

const pr = require('./prioridad');

const ZONA = 'America/Santiago';
const MARGEN_MIN = 15;           // separación mínima con otros eventos
const ANTICIPACION_MIN = 120;    // no ofrecer horarios que empiecen antes de 2 h desde ahora
const PASO_MIN = 30;             // los horarios parten cada 30 min (9:00, 9:30, …)
const DIAS_BUSQUEDA = 14;
const DIAS_REACOMODO = 7;        // hasta cuántos días después puede quedar una actividad movida
const FERIADOS = 'es.cl#holiday@group.v.calendar.google.com'; // feriados de Chile (calendario público de Google)

let tokenCache = null;

function configurado() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);
}

async function token() {
  if (tokenCache && tokenCache.expira > Date.now() + 60000) return tokenCache.valor;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      // trim(): un espacio o salto de línea al pegar en Vercel provoca 401 invalid_client.
      client_id: process.env.GOOGLE_CLIENT_ID.trim(),
      client_secret: process.env.GOOGLE_CLIENT_SECRET.trim(),
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN.trim(),
      grant_type: 'refresh_token',
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Google OAuth ' + r.status + ' ' + JSON.stringify(d));
  tokenCache = { valor: d.access_token, expira: Date.now() + (d.expires_in || 3600) * 1000 };
  return tokenCache.valor;
}

async function google(ruta, opciones) {
  const r = await fetch('https://www.googleapis.com/calendar/v3/' + ruta, Object.assign({}, opciones, {
    headers: Object.assign({ Authorization: 'Bearer ' + (await token()), 'Content-Type': 'application/json' },
      (opciones && opciones.headers) || {}),
  }));
  if (r.status === 204) return null;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error('Google Calendar ' + r.status + ' ' + JSON.stringify(d.error || d));
    err.status = r.status;
    throw err;
  }
  return d;
}

const calendarioId = () => process.env.GOOGLE_CALENDAR_ID || 'primary';

// --- Zona horaria --------------------------------------------------------------------
// Minutos que la zona está adelantada respecto de UTC en ese instante (Santiago: -180 o -240).
function desfase(fecha, zona) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', {
    timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(fecha)) p[x.type] = x.value;
  const comoUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((comoUtc - fecha.getTime()) / 60000);
}

// Hora local de Santiago → Date (UTC).
function localAUtc(anio, mes, dia, hora, minuto) {
  const aprox = Date.UTC(anio, mes - 1, dia, hora, minuto);
  let t = aprox - desfase(new Date(aprox), ZONA) * 60000;
  t = aprox - desfase(new Date(t), ZONA) * 60000; // corrige cerca de cambios de horario
  return new Date(t);
}

// Fecha local (año, mes, día, día ISO de la semana) de un instante.
function partesLocales(fecha) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(fecha)) p[x.type] = x.value;
  const iso = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[p.weekday];
  return { anio: +p.year, mes: +p.month, dia: +p.day, diaSemana: iso };
}

function etiqueta(fecha) {
  return new Intl.DateTimeFormat('es-CL', {
    timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(fecha);
}

function fechaLocalIso(fecha) {
  // 2026-12-22T10:00:00-03:00
  const off = desfase(fecha, ZONA);
  const local = new Date(fecha.getTime() + off * 60000).toISOString().slice(0, 19);
  const s = off < 0 ? '-' : '+';
  const a = Math.abs(off);
  return local + s + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
}

// --- Eventos ------------------------------------------------------------------------
const rutaEventos = () => 'calendars/' + encodeURIComponent(calendarioId()) + '/events';

// Eventos tal como los entrega Google (los repetidos vienen uno por día). filtros: timeMin, timeMax, updatedMin…
async function listarEventos(filtros) {
  const lista = [];
  let pagina = null;
  do {
    const p = new URLSearchParams(Object.assign({ singleEvents: 'true', maxResults: '2500', timeZone: ZONA }, filtros));
    if (pagina) p.set('pageToken', pagina);
    const d = await google(rutaEventos() + '?' + p);
    lista.push(...(d.items || []));
    pagina = d.nextPageToken;
  } while (pagina);
  return lista;
}

const leerEvento = (id) => google(rutaEventos() + '/' + encodeURIComponent(id));

// avisar: envía el correo de Google a los invitados.
const guardarEvento = (id, cambios, avisar) => google(rutaEventos() + (id ? '/' + encodeURIComponent(id) : '') +
  '?sendUpdates=' + (avisar ? 'all' : 'none'), { method: id ? 'PATCH' : 'POST', body: JSON.stringify(cambios) });

// Instante de inicio o fin de un evento; los de todo el día van de medianoche a medianoche en Santiago.
function instante(x) {
  if (x.dateTime) return new Date(x.dateTime).getTime();
  const [y, m, d] = x.date.split('-').map(Number);
  return localAUtc(y, m, d, 0, 0).getTime();
}

// --- Disponibilidad -----------------------------------------------------------------
// Otros calendarios (GOOGLE_BUSY_CALENDARS): solo se sabe si están ocupados, así que todo es fijo.
async function ocupadosOtros(desde, hasta) {
  const ids = (process.env.GOOGLE_BUSY_CALENDARS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return [];
  const d = await google('freeBusy', {
    method: 'POST',
    body: JSON.stringify({ timeMin: desde.toISOString(), timeMax: hasta.toISOString(), timeZone: ZONA, items: ids.map((id) => ({ id })) }),
  });
  const lista = [];
  for (const id of Object.keys(d.calendars || {})) {
    const c = d.calendars[id];
    if (c.errors && c.errors.length) throw new Error('freeBusy ' + id + ' ' + JSON.stringify(c.errors));
    for (const b of c.busy || []) lista.push({ ini: new Date(b.start).getTime(), fin: new Date(b.end).getTime(), movible: false });
  }
  return lista;
}

// Lo que ocupa la agenda entre dos fechas [[ini, fin]], sin contar el evento indicado.
async function ocupadoEntre(desde, hasta, sinId) {
  const [eventos, otros] = await Promise.all([
    listarEventos({ timeMin: desde.toISOString(), timeMax: hasta.toISOString() }), ocupadosOtros(desde, hasta),
  ]);
  return eventos.filter((e) => e.id !== sinId && pr.ocupa(e)).map((e) => [instante(e.start), instante(e.end)])
    .concat(otros.map((o) => [o.ini, o.fin]));
}

// Días feriados (YYYY-MM-DD) en el rango. Si falla, no se excluye nada.
async function feriados(desde, hasta) {
  try {
    const d = await google('calendars/' + encodeURIComponent(FERIADOS) + '/events?singleEvents=true&maxResults=50' +
      '&timeMin=' + encodeURIComponent(desde.toISOString()) + '&timeMax=' + encodeURIComponent(hasta.toISOString()));
    return new Set((d.items || []).map((e) => e.start && e.start.date).filter(Boolean));
  } catch (err) {
    console.error('No se pudieron leer los feriados', err.message);
    return new Set();
  }
}

function diaIso(fecha) {
  const p = partesLocales(fecha);
  return p.anio + '-' + String(p.mes).padStart(2, '0') + '-' + String(p.dia).padStart(2, '0');
}

// Jornadas de reuniones [{ dia, ini, fin }] según el horario, desde el día indicado.
function jornadas(horario, desde, dias) {
  const res = [];
  const hoy = partesLocales(desde);
  for (let i = 0; i < dias; i++) {
    const base = new Date(Date.UTC(hoy.anio, hoy.mes - 1, hoy.dia + i, 12));
    const { anio, mes, dia, diaSemana } = partesLocales(localAUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 12, 0));
    const tramo = horario[String(diaSemana)];
    if (!tramo) continue;
    const [ini, fin] = tramo.map((h) => localAUtc(anio, mes, dia, ...h.split(':').map(Number)));
    res.push({ dia: diaIso(ini), ini: ini.getTime(), fin: fin.getTime() });
  }
  return res;
}

// Todos los inicios posibles según el horario, sin mirar el calendario.
function candidatos(horario, duracionMin, desde, dias) {
  const res = [];
  for (const t of jornadas(horario, desde, dias)) {
    for (let m = t.ini; m + duracionMin * 60000 <= t.fin; m += PASO_MIN * 60000) res.push(new Date(m));
  }
  return res;
}

// Lee la agenda y devuelve una función: planDe(inicio) → actividades por mover, o null si no se puede.
async function lectorDeAgenda({ horario, duracionMin, desde, hasta }) {
  const fin = new Date(hasta.getTime() + DIAS_REACOMODO * 86400000);
  const [crudos, otros, festivos] = await Promise.all([
    listarEventos({ timeMin: desde.toISOString(), timeMax: fin.toISOString() }), ocupadosOtros(desde, fin), feriados(desde, fin),
  ]);
  const eventos = crudos.filter(pr.ocupa).map((e) => ({
    id: e.id, titulo: e.summary || 'Sin título', ini: instante(e.start), fin: instante(e.end), movible: pr.esMovible(e),
  })).concat(otros);
  const tramos = jornadas(horario, desde, Math.ceil((fin - desde) / 86400000) + 1).filter((t) => !festivos.has(t.dia));
  const minimo = Math.max(Date.now() + 30 * 60000, desde.getTime()); // antes de `desde` no se leyó la agenda
  const planDe = (inicio) => pr.planificar({
    ini: inicio.getTime(), fin: inicio.getTime() + duracionMin * 60000, margen: MARGEN_MIN * 60000, eventos, tramos, minimo,
  });
  return { planDe, festivos };
}

// Horarios libres. Si se indica fecha (YYYY-MM-DD) devuelve todos los de ese día;
// si no, hasta `porDia` por día durante los próximos días hábiles, como máximo `max`.
async function horariosLibres({ horario, duracionMin, fecha, porDia = 3, max = 12 }) {
  const ahora = new Date();
  const minimo = ahora.getTime() + ANTICIPACION_MIN * 60000;
  let desde = ahora;
  let dias = DIAS_BUSQUEDA;
  if (fecha) {
    const [y, mo, d] = fecha.split('-').map(Number);
    desde = localAUtc(y, mo, d, 12, 0);
    dias = 1;
  }
  const lista = candidatos(horario, duracionMin, desde, dias).filter((c) => c.getTime() >= minimo);
  if (!lista.length) return [];
  const desdeR = new Date(lista[0].getTime() - 3600000);
  const hastaR = new Date(lista[lista.length - 1].getTime() + 3 * 3600000);
  const { planDe, festivos } = await lectorDeAgenda({ horario, duracionMin, desde: desdeR, hasta: hastaR });
  const sinMover = new Set(); // horarios que no obligan a mover nada
  const libres = lista.filter((c) => {
    const plan = festivos.has(diaIso(c)) ? null : planDe(c);
    if (plan && !plan.length) sinMover.add(c);
    return plan;
  });
  if (fecha) return libres.slice(0, 20);
  // Por día, elige horarios repartidos (mañana, mediodía, tarde) en vez de los primeros.
  const porFecha = new Map();
  for (const c of libres) {
    const k = diaIso(c);
    if (!porFecha.has(k)) porFecha.set(k, []);
    porFecha.get(k).push(c);
  }
  const res = [];
  for (const dia of porFecha.values()) {
    const n = Math.min(porDia, dia.length);
    const idx = new Set();
    for (let i = 0; i < n; i++) {
      const k = n === 1 ? 0 : Math.round(i * (dia.length - 1) / (n - 1));
      // Si al lado hay un horario que no obliga a mover nada, se ofrece ese.
      const vecino = [k, k - 1, k + 1].find((j) => dia[j] && !idx.has(j) && sinMover.has(dia[j]));
      idx.add(vecino === undefined ? k : vecino);
    }
    for (const i of [...idx].sort((a, b) => a - b)) res.push(dia[i]);
    if (res.length >= max) break;
  }
  return res.slice(0, max);
}

// ¿Se puede agendar ahora mismo en este inicio? Devuelve { problema } o { movimientos }.
// manual: lo agenda Felipe desde el panel, así que puede elegir una hora fuera del horario de reuniones.
async function revisarHorario({ horario, duracionMin, inicio, manual }) {
  const no = (problema) => ({ problema });
  if (inicio.getTime() < Date.now() + (manual ? 0 : 30 * 60000)) return no('Ese horario ya pasó o es demasiado pronto.');
  const p = partesLocales(inicio);
  const dia0 = localAUtc(p.anio, p.mes, p.dia, 0, 0);
  const { planDe, festivos } = await lectorDeAgenda({ horario, duracionMin, desde: dia0, hasta: new Date(dia0.getTime() + 86400000) });
  if (!manual) {
    const tramo = jornadas(horario, inicio, 1)[0];
    if (!tramo) return no('Ese día no hay horario de reuniones.');
    if (festivos.has(diaIso(inicio))) return no('Ese día es feriado.');
    if (inicio.getTime() < tramo.ini || inicio.getTime() + duracionMin * 60000 > tramo.fin) return no('Ese horario está fuera del horario de reuniones.');
  }
  const movimientos = planDe(inicio);
  return movimientos ? { movimientos } : no('Ese horario ya no está disponible.');
}

// Mueve las actividades propias para dejar libre la hora. Devuelve las que quedaron movidas y las que fallaron.
async function moverActividades(movimientos, motivo) {
  const movidas = [], fallidas = [];
  for (const m of movimientos) {
    try {
      await guardarEvento(m.id, {
        start: { dateTime: new Date(m.a).toISOString(), timeZone: ZONA },
        end: { dateTime: new Date(m.hasta).toISOString(), timeZone: ZONA },
        extendedProperties: { private: { hz_movida_de: fechaLocalIso(new Date(m.de)).slice(0, 16), hz_movida_por: motivo.slice(0, 200) } },
      });
      movidas.push(m);
    } catch (err) {
      console.error('No se pudo mover la actividad', m.id, err.message);
      fallidas.push(m);
    }
  }
  return { movidas, fallidas };
}

// Crea el evento. Online: con Google Meet. Devuelve { id, meetUrl, htmlLink }.
async function crearEvento({ inicio, duracionMin, titulo, descripcion, correoInvitado, presencial, lugar, leadId }) {
  const fin = new Date(inicio.getTime() + duracionMin * 60000);
  const evento = {
    summary: titulo,
    description: descripcion,
    start: { dateTime: inicio.toISOString(), timeZone: ZONA },
    end: { dateTime: fin.toISOString(), timeZone: ZONA },
    reminders: { useDefault: true },
    extendedProperties: { private: { hz_tipo: 'reunion', hz_lead: leadId } },
  };
  if (correoInvitado) evento.attendees = [{ email: correoInvitado }];
  if (presencial) evento.location = lugar || 'Osorno';
  else evento.conferenceData = { createRequest: { requestId: 'hz-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  const d = await google('calendars/' + encodeURIComponent(calendarioId()) + '/events?conferenceDataVersion=1&sendUpdates=' + (correoInvitado ? 'all' : 'none'), {
    method: 'POST',
    body: JSON.stringify(evento),
  });
  let meetUrl = d.hangoutLink || null;
  if (!meetUrl && d.conferenceData && d.conferenceData.entryPoints) {
    const v = d.conferenceData.entryPoints.find((e) => e.entryPointType === 'video');
    meetUrl = v ? v.uri : null;
  }
  return { id: d.id, meetUrl, htmlLink: d.htmlLink };
}

async function cancelarEvento(eventId) {
  try {
    await google('calendars/' + encodeURIComponent(calendarioId()) + '/events/' + encodeURIComponent(eventId) + '?sendUpdates=all', { method: 'DELETE' });
  } catch (err) {
    if (err.status !== 404 && err.status !== 410) throw err; // ya no existía
  }
}

module.exports = {
  ZONA, configurado, horariosLibres, revisarHorario, moverActividades, crearEvento, cancelarEvento,
  listarEventos, leerEvento, guardarEvento, instante, feriados, diaIso, jornadas, ocupadoEntre,
  etiqueta, fechaLocalIso, partesLocales, localAUtc,
};
