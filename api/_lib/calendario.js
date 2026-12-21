// Google Calendar de Felipe (frodriguez@hitozero.cl) vía OAuth con token de actualización.
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN  (obligatorias)
//   GOOGLE_CALENDAR_ID  (opcional) calendario donde se crean las reuniones; por defecto "primary".
//   GOOGLE_BUSY_CALENDARS (opcional) otros calendarios a considerar como ocupado, separados por coma.
//
// Los horarios ofrecidos salen de agente_config.horario (hora de Santiago) menos los
// eventos ocupados del calendario, con 15 minutos de margen entre reuniones.

const ZONA = 'America/Santiago';
const MARGEN_MIN = 15;           // separación mínima con otros eventos
const ANTICIPACION_MIN = 120;    // no ofrecer horarios que empiecen antes de 2 h desde ahora
const PASO_MIN = 30;             // los horarios parten cada 30 min (9:00, 9:30, …)
const DIAS_BUSQUEDA = 14;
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

// --- Disponibilidad -----------------------------------------------------------------
async function ocupados(desde, hasta) {
  const ids = [calendarioId()].concat((process.env.GOOGLE_BUSY_CALENDARS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const d = await google('freeBusy', {
    method: 'POST',
    body: JSON.stringify({ timeMin: desde.toISOString(), timeMax: hasta.toISOString(), timeZone: ZONA, items: ids.map((id) => ({ id })) }),
  });
  const lista = [];
  for (const id of Object.keys(d.calendars || {})) {
    const c = d.calendars[id];
    if (c.errors && c.errors.length) throw new Error('freeBusy ' + id + ' ' + JSON.stringify(c.errors));
    for (const b of c.busy || []) lista.push([new Date(b.start).getTime(), new Date(b.end).getTime()]);
  }
  return lista;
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

// Todos los inicios posibles según el horario, sin mirar el calendario.
function candidatos(horario, duracionMin, desde, dias) {
  const res = [];
  const hoy = partesLocales(desde);
  for (let i = 0; i < dias; i++) {
    const base = new Date(Date.UTC(hoy.anio, hoy.mes - 1, hoy.dia + i, 12));
    const { anio, mes, dia, diaSemana } = partesLocales(localAUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 12, 0));
    const tramo = horario[String(diaSemana)];
    if (!tramo) continue;
    const [ah, am] = tramo[0].split(':').map(Number);
    const [ch, cm] = tramo[1].split(':').map(Number);
    for (let m = ah * 60 + am; m + duracionMin <= ch * 60 + cm; m += PASO_MIN) {
      res.push(localAUtc(anio, mes, dia, Math.floor(m / 60), m % 60));
    }
  }
  return res;
}

function libre(inicio, duracionMin, busy) {
  const a = inicio.getTime() - MARGEN_MIN * 60000;
  const b = inicio.getTime() + (duracionMin + MARGEN_MIN) * 60000;
  return !busy.some(([s, e]) => s < b && e > a);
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
  const [busy, libresDeFeriado] = await Promise.all([ocupados(desdeR, hastaR), feriados(desdeR, hastaR)]);
  const libres = lista.filter((c) => !libresDeFeriado.has(diaIso(c)) && libre(c, duracionMin, busy));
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
    for (let i = 0; i < n; i++) idx.add(n === 1 ? 0 : Math.round(i * (dia.length - 1) / (n - 1)));
    for (const i of [...idx].sort((a, b) => a - b)) res.push(dia[i]);
    if (res.length >= max) break;
  }
  return res.slice(0, max);
}

// ¿Este inicio respeta el horario y está libre ahora mismo?
async function validarHorario({ horario, duracionMin, inicio }) {
  if (inicio.getTime() < Date.now() + 30 * 60000) return 'Ese horario ya pasó o es demasiado pronto.';
  const p = partesLocales(inicio);
  const tramo = horario[String(p.diaSemana)];
  if (!tramo) return 'Ese día no hay horario de reuniones.';
  const dia0 = localAUtc(p.anio, p.mes, p.dia, 0, 0);
  if ((await feriados(dia0, new Date(dia0.getTime() + 86400000))).has(diaIso(inicio))) return 'Ese día es feriado.';
  const ini = localAUtc(p.anio, p.mes, p.dia, ...tramo[0].split(':').map(Number));
  const fin = localAUtc(p.anio, p.mes, p.dia, ...tramo[1].split(':').map(Number));
  if (inicio < ini || inicio.getTime() + duracionMin * 60000 > fin.getTime()) return 'Ese horario está fuera del horario de reuniones.';
  const busy = await ocupados(new Date(inicio.getTime() - 3600000), new Date(inicio.getTime() + (duracionMin + 60) * 60000));
  if (!libre(inicio, duracionMin, busy)) return 'Ese horario ya no está disponible.';
  return null;
}

// Crea el evento. Online: con Google Meet. Devuelve { id, meetUrl, htmlLink }.
async function crearEvento({ inicio, duracionMin, titulo, descripcion, correoInvitado, presencial, lugar }) {
  const fin = new Date(inicio.getTime() + duracionMin * 60000);
  const evento = {
    summary: titulo,
    description: descripcion,
    start: { dateTime: inicio.toISOString(), timeZone: ZONA },
    end: { dateTime: fin.toISOString(), timeZone: ZONA },
    reminders: { useDefault: true },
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
  ZONA, configurado, horariosLibres, validarHorario, crearEvento, cancelarEvento,
  etiqueta, fechaLocalIso, partesLocales, localAUtc,
};
