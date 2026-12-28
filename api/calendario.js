// Función de Vercel: el Google Calendar de Felipe dentro del panel (Resumen, "Mi semana").
// Solo administradores: el panel envía el token de sesión de Supabase y aquí se valida.
// Todo se lee y se escribe directamente en Google Calendar; no hay copia en la base.
//
// GET  /api/calendario?desde=AAAA-MM-DD&hasta=AAAA-MM-DD    eventos (hasta no se incluye), horario y feriados
// POST /api/calendario
//   { accion: 'crear', titulo, inicio, fin, todo_el_dia, lugar, descripcion, tipo, movible }
//   { accion: 'editar', id, …solo los campos que cambian }
//   { accion: 'eliminar', id }
//   { accion: 'marcar', id, hecha: true | false | null }      cierre del día
//   { accion: 'pasar', id, fijar }                            no se hizo: al siguiente espacio libre
//   { accion: 'agendar', lead_id, inicio, minutos, presencial, direccion, invitar }   reunión con un cliente
// Actividades que se repiten: crear y editar aceptan repetir: { dias: [1..7], hasta }. Sobre una que ya
// se repite, editar y eliminar cambian solo ese día; con alcance: 'serie', ese día y los siguientes.
// GET /api/calendario?serie=<id> devuelve cómo se repite.
// Horas: hora de Santiago, AAAA-MM-DDTHH:MM (o AAAA-MM-DD si dura todo el día; fin no se incluye).

const { conectar, pedir, q } = require('./_lib/db');
const { usuarioAdmin, UUID } = require('./_lib/admin');
const cal = require('./_lib/calendario');
const pr = require('./_lib/prioridad');
const { COLORES, tipoDe, rechazada } = require('./_lib/actividades');
const series = require('./_lib/series');
const cierre = require('./_lib/cierre');
const { agendar, sincronizar } = require('./_lib/reuniones');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const ID = /^[\w-]{5,1024}$/;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Lo que necesita el panel de un evento de Google.
function resumir(ev) {
  const p = pr.privadas(ev);
  const dia = Boolean(ev.start.date);
  const local = (x) => cal.fechaLocalIso(new Date(cal.instante(x))).slice(0, 16);
  return {
    id: ev.id, titulo: ev.summary || 'Sin título', todo_el_dia: dia,
    instante: new Date(cal.instante(ev.start)).toISOString(),
    inicio: dia ? ev.start.date : local(ev.start), fin: dia ? ev.end.date : local(ev.end),
    lugar: ev.location || '', descripcion: ev.description || '', tipo: tipoDe(ev),
    movible: pr.esMovible(ev), motivo_fijo: pr.motivoFijo(ev), ocupa: pr.ocupa(ev),
    lead_id: pr.leadDe(ev), invitados: pr.invitados(ev).length,
    rechazada: rechazada(ev),
    editable: !ev.organizer || Boolean(ev.organizer.self) || Boolean(ev.guestsCanModify),
    hecha: cierre.marca(ev), revisable: cierre.revisable(ev),
    repetido: Boolean(ev.recurringEventId), serie: ev.recurringEventId || null, meet: ev.hangoutLink || null, enlace: ev.htmlLink || null,
    movida_de: p.hz_movida_de || null, movida_por: p.hz_movida_por || null,
  };
}

class Aviso extends Error {}
const exigir = (ok, mensaje) => { if (!ok) throw new Aviso(mensaje); };

const SIN_HISTORIA = { hz_movida_de: null, hz_movida_por: null, [pr.PROPIEDAD_HECHA]: null };

// Google no acepta los null al crear: ahí no hay nada que borrar.
const sinNulos = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));
function paraCrear(c) {
  return Object.assign({}, c, {
    start: sinNulos(c.start), end: sinNulos(c.end), extendedProperties: { private: sinNulos((c.extendedProperties || {}).private || {}) },
  });
}

// Campos del panel → cambios para Google. Solo toca lo que viene.
function cambiosPara(b) {
  const c = {}, privadas = {};
  if (b.titulo !== undefined) {
    c.summary = String(b.titulo).trim().slice(0, 300);
    exigir(c.summary, 'Escribe un nombre para la actividad.');
  }
  if (b.lugar !== undefined) c.location = String(b.lugar).trim().slice(0, 500);
  if (b.descripcion !== undefined) c.description = String(b.descripcion).slice(0, 8000);
  if (b.inicio !== undefined || b.fin !== undefined) {
    const formato = b.todo_el_dia ? FECHA : HORA;
    exigir(formato.test(b.inicio) && formato.test(b.fin), 'Indica la fecha y la hora.');
    exigir(b.fin > b.inicio, 'La hora de término debe ser posterior a la de inicio.');
    // null borra el otro formato cuando una actividad pasa a durar todo el día, o al revés.
    const campo = (v) => (b.todo_el_dia ? { date: v, dateTime: null, timeZone: null } : { date: null, dateTime: v + ':00', timeZone: cal.ZONA });
    c.start = campo(b.inicio);
    c.end = campo(b.fin);
    // Si la mueve él, deja de mostrarse como movida por la agenda.
    // Y con otra hora, vuelve a estar por hacer.
    Object.assign(privadas, SIN_HISTORIA);
  }
  if (b.tipo !== undefined) {
    exigir(COLORES[b.tipo], 'Elige un tipo de actividad.');
    c.colorId = COLORES[b.tipo];
    privadas.hz_tipo = b.tipo;
  }
  if (b.movible !== undefined) privadas[pr.PROPIEDAD_MOVIBLE] = b.movible ? '1' : '0';
  if (Object.keys(privadas).length) c.extendedProperties = { private: privadas };
  return c;
}

async function leer(db, consulta) {
  const { desde, hasta } = consulta;
  exigir(FECHA.test(desde) && FECHA.test(hasta) && desde < hasta, 'Fechas inválidas.');
  const [ini, fin] = [desde, hasta].map((f) => new Date(cal.instante({ date: f })));
  exigir(fin - ini <= 62 * 86400000, 'El periodo es muy largo.');
  const [crudos, festivos, config] = await Promise.all([
    cal.listarEventos({ timeMin: ini.toISOString(), timeMax: fin.toISOString(), orderBy: 'startTime' }),
    cal.feriados(ini, fin),
    pedir(db, 'agente_config?id=eq.1&select=horario,duracion_min'),
  ]);
  await sincronizar(db, crudos.filter((e) => pr.leadDe(e))).catch((e) => console.error('calendario: sincronizar', e.message));
  return {
    eventos: crudos.filter((e) => e.eventType !== 'workingLocation' && e.eventType !== 'birthday').map(resumir),
    feriados: [...festivos], horario: config[0].horario, minutos: config[0].duracion_min,
  };
}

async function agendarCliente(db, b) {
  exigir(UUID.test(b.lead_id || ''), 'Elige un cliente.');
  exigir(HORA.test(b.inicio), 'Indica la fecha y la hora.');
  const minutos = Number(b.minutos) || 30;
  exigir(Number.isInteger(minutos) && minutos >= 10 && minutos <= 240, 'La reunión debe durar entre 10 minutos y 4 horas.');
  const direccion = String(b.direccion || '').trim().slice(0, 300);
  exigir(!b.presencial || direccion, 'Escribe la dirección de la reunión.');
  const [leads, config] = await Promise.all([
    pedir(db, 'leads?select=*&id=eq.' + q(b.lead_id)), pedir(db, 'agente_config?id=eq.1&select=horario,duracion_min'),
  ]);
  exigir(leads.length, 'No encontré ese cliente.');
  const correo = b.invitar && CORREO.test((leads[0].correo || '').trim()) ? leads[0].correo.trim() : null;
  const [y, m, d, h, mi] = b.inicio.split(/[-T:]/).map(Number);
  const r = await agendar(db, {
    lead: leads[0], config: config[0], inicio: cal.localAUtc(y, m, d, h, mi), duracionMin: minutos,
    presencial: Boolean(b.presencial), direccion, correo, manual: true,
  });
  if (r.problema) throw new Aviso('A esa hora tienes algo fijo (o a menos de 15 minutos), o una actividad que no cabe en otro espacio. Elige otra hora.');
  const corta = (x) => cal.fechaLocalIso(new Date(x)).slice(0, 16);
  const lista = (l) => l.map((x) => ({ titulo: x.titulo, de: corta(x.de), a: corta(x.a) }));
  return { id: r.id, meet: r.meetUrl, estado: r.estado, invitado: correo, movidas: lista(r.movidas), fallidas: lista(r.fallidas) };
}

// --- Actividades que se repiten ---------------------------------------------------------
const diaDe = (x) => x.date || (x.dateTime.endsWith(':00') && x.dateTime.length === 19 ? x.dateTime.slice(0, 10) : cal.diaIso(new Date(cal.instante(x))));

// { inicio, fin, todo_el_dia } + { dias, hasta } → fechas del primer día y regla para Google.
function repeticion(h, rep) {
  const dias = [...new Set(Array.isArray(rep.dias) ? rep.dias.map(Number) : [])];
  exigir(dias.length && dias.every((d) => Number.isInteger(d) && d >= 1 && d <= 7), 'Elige al menos un día de la semana.');
  exigir(!rep.hasta || FECHA.test(rep.hasta), 'Indica hasta qué fecha se repite.');
  const fecha = h.inicio.slice(0, 10), primero = series.primerDia(fecha, dias);
  exigir(!rep.hasta || rep.hasta >= primero, 'La fecha de término es anterior al primer día.');
  const corridos = Math.round((Date.parse(primero) - Date.parse(fecha)) / 86400000);
  const mover = (v) => series.masDias(v.slice(0, 10), corridos) + v.slice(10);
  const c = cambiosPara({ inicio: mover(h.inicio), fin: mover(h.fin), todo_el_dia: h.todo_el_dia });
  return { start: c.start, end: c.end, recurrence: series.regla({ dias, hasta: rep.hasta || null }, h.todo_el_dia) };
}

// Días de la serie, en las próximas 4 semanas, que topan con algo fijo: se avisan, no se mueven.
async function choquesDe(id) {
  try {
    const ahora = Date.now();
    const eventos = (await cal.listarEventos({ timeMin: new Date(ahora).toISOString(), timeMax: new Date(ahora + 28 * 86400000).toISOString(), orderBy: 'startTime' }))
      .filter((e) => e.start.dateTime && pr.ocupa(e)).map((e) => ({ e, ini: cal.instante(e.start), fin: cal.instante(e.end) }));
    const fijos = eventos.filter((x) => x.e.recurringEventId !== id && !pr.esMovible(x.e));
    return eventos.filter((x) => x.e.recurringEventId === id).flatMap((x) => fijos.filter((o) => o.ini < x.fin && o.fin > x.ini))
      .map((o) => ({ titulo: o.e.summary || 'Sin título', inicio: cal.fechaLocalIso(new Date(o.ini)).slice(0, 16) }));
  } catch (e) {
    console.error('calendario: choques', e.message);
    return [];
  }
}

async function maestroDe(ev) {
  const maestro = await cal.leerEvento(ev.recurringEventId);
  exigir(!pr.invitados(maestro).length && (!maestro.organizer || maestro.organizer.self), 'Esta serie tiene más personas. Cámbiala completa en Google Calendar.');
  return { maestro, esPrimera: cal.instante(maestro.start) === cal.instante(ev.originalStartTime) };
}

async function leerSerie(id) {
  exigir(ID.test(id), 'Actividad inválida.');
  const ev = await cal.leerEvento(id);
  exigir(ev.recurringEventId, 'Esta actividad no se repite.');
  const maestro = await cal.leerEvento(ev.recurringEventId), r = resumir(maestro);
  const editable = !r.invitados && r.editable;
  return { serie: Object.assign(series.leerRegla(maestro), { editable, inicio: r.inicio, fin: r.fin, todo_el_dia: r.todo_el_dia }) };
}

// Ese día y los siguientes. Si cambia la hora o los días, la serie anterior termina ahí y parte una
// nueva, para que lo ya ocurrido quede como estaba.
async function editarSerie(ev, b) {
  const { maestro, esPrimera } = await maestroDe(ev);
  const id = maestro.id, c = cambiosPara(Object.assign({}, b, { inicio: undefined, fin: undefined }));
  if (b.inicio === undefined && !b.repetir) {
    exigir(Object.keys(c).length, 'No hay cambios que guardar.');
    await cal.guardarEvento(id, c);
    return { serie: true, choques: [] };
  }
  const actual = series.leerRegla(maestro), m = resumir(maestro);
  exigir(actual.simple, 'Esta serie se repite de una forma que solo se puede cambiar en Google Calendar.');
  const h = b.inicio === undefined ? m : { inicio: b.inicio, fin: b.fin, todo_el_dia: Boolean(b.todo_el_dia) };
  if (b.inicio !== undefined) cambiosPara(h); // valida fechas y horas
  const dia = diaDe(ev.originalStartTime), dias = Math.round((Date.parse(h.fin.slice(0, 10)) - Date.parse(h.inicio.slice(0, 10))) / 86400000);
  const base = { inicio: dia + h.inicio.slice(10), fin: series.masDias(dia, dias) + h.fin.slice(10), todo_el_dia: h.todo_el_dia };
  const r = repeticion(base, b.repetir || actual);
  if (esPrimera) {
    await cal.guardarEvento(id, Object.assign(c, r));
    return { serie: true, choques: await choquesDe(id) };
  }
  const copia = {};
  for (const k of ['summary', 'description', 'location', 'colorId', 'transparency', 'visibility', 'reminders']) if (maestro[k] !== undefined) copia[k] = maestro[k];
  const privadas = Object.assign({}, pr.privadas(maestro), SIN_HISTORIA, c.extendedProperties && c.extendedProperties.private);
  const nueva = await cal.guardarEvento(null, paraCrear(Object.assign(copia, c, r, { extendedProperties: { private: privadas } })));
  try {
    await cal.guardarEvento(id, { recurrence: series.cortarAntes(maestro, ev.originalStartTime) });
  } catch (e) {
    await cal.cancelarEvento(nueva.id); // sin esto quedarían las dos series
    throw e;
  }
  return { serie: true, choques: await choquesDe(nueva.id) };
}

async function terminarSerie(ev) {
  const { maestro, esPrimera } = await maestroDe(ev);
  if (esPrimera) await cal.cancelarEvento(maestro.id);
  else await cal.guardarEvento(maestro.id, { recurrence: series.cortarAntes(maestro, ev.originalStartTime) });
  return { serie: true };
}

// --- Cierre del día -----------------------------------------------------------------------
// No se hizo: pasa al siguiente espacio libre. En una que se repite, cambia solo ese día.
async function pasar(db, antes, fijar) {
  exigir(cierre.revisable(antes) && !pr.motivoFijo(antes), 'Esta actividad depende de otras personas: cámbiala desde Mi semana.');
  const config = await pedir(db, 'agente_config?id=eq.1&select=horario');
  const s = await cierre.siguienteEspacio(antes, { horario: config[0].horario, personal: tipoDe(antes) === 'personal' });
  exigir(s !== null, 'No encontré un espacio libre en los próximos 7 días. Muévela tú en Mi semana.');
  const campo = (ms) => ({ dateTime: new Date(ms).toISOString(), timeZone: cal.ZONA });
  const privadas = Object.assign({}, SIN_HISTORIA, fijar ? { [pr.PROPIEDAD_MOVIBLE]: '0' } : {});
  const ev = await cal.guardarEvento(antes.id, {
    start: campo(s), end: campo(s + cal.instante(antes.end) - cal.instante(antes.start)), extendedProperties: { private: privadas },
  });
  return { evento: resumir(ev) };
}

async function escribir(db, b) {
  if (b.accion === 'agendar') return agendarCliente(db, b);
  if (b.accion === 'crear') {
    exigir(b.titulo !== undefined && b.inicio !== undefined, 'Faltan datos de la actividad.');
    const c = cambiosPara(Object.assign({ tipo: 'trabajo', movible: false }, b));
    if (b.repetir) {
      const ev = await cal.guardarEvento(null, paraCrear(Object.assign(c, repeticion(b, b.repetir))));
      return { serie: true, desde: diaDe(ev.start), choques: await choquesDe(ev.id) };
    }
    return { evento: resumir(await cal.guardarEvento(null, paraCrear(c))) };
  }
  exigir(ID.test(b.id || ''), 'Actividad inválida.');
  const antes = await cal.leerEvento(b.id);
  exigir(antes.status !== 'cancelled', 'Esa actividad ya no existe en tu calendario.');
  const conInvitados = pr.invitados(antes).length > 0;
  if (b.accion === 'marcar') {
    exigir([true, false, null].includes(b.hecha), 'Indica si la hiciste.');
    exigir(cierre.revisable(antes), 'El resultado de esta reunión se registra en la ficha del cliente.');
    const valor = b.hecha === null ? null : b.hecha ? '1' : '0';
    return { evento: resumir(await cal.guardarEvento(b.id, { extendedProperties: { private: { [pr.PROPIEDAD_HECHA]: valor } } })) };
  }
  if (b.accion === 'pasar') return pasar(db, antes, Boolean(b.fijar));
  if (b.alcance === 'serie' && antes.recurringEventId) {
    if (b.accion === 'editar') return editarSerie(antes, b);
    if (b.accion === 'eliminar') return terminarSerie(antes);
  }
  if (b.accion === 'editar') {
    const c = cambiosPara(b);
    if (b.repetir) {
      exigir(!antes.recurringEventId, 'Esta actividad ya se repite.');
      exigir(!pr.motivoFijo(antes) || pr.motivoFijo(antes) === 'todo_el_dia', 'Las reuniones con otras personas no se repiten desde el panel. Hazlo en Google Calendar.');
      const local = resumir(antes);
      const r = repeticion(b.inicio ? b : { inicio: local.inicio, fin: local.fin, todo_el_dia: local.todo_el_dia }, b.repetir);
      Object.assign(c, r, { extendedProperties: { private: Object.assign({}, c.extendedProperties && c.extendedProperties.private, SIN_HISTORIA) } });
      await cal.guardarEvento(b.id, c);
      return { serie: true, desde: diaDe(c.start), choques: await choquesDe(b.id) };
    }
    exigir(Object.keys(c).length, 'No hay cambios que guardar.');
    // A los invitados se les escribe solo si cambia algo que ellos ven.
    const visible = ['summary', 'location', 'description', 'start'].some((k) => c[k] !== undefined);
    const ev = await cal.guardarEvento(b.id, c, conInvitados && visible);
    if (pr.leadDe(ev)) await sincronizar(db, [ev]);
    return { evento: resumir(ev) };
  }
  if (b.accion === 'eliminar') {
    await cal.cancelarEvento(b.id);
    if (pr.leadDe(antes)) await sincronizar(db, [{ id: b.id, status: 'cancelled' }]);
    return {};
  }
  throw new Aviso('Acción desconocida.');
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });
  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!(await usuarioAdmin(db, token))) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });
    if (!cal.configurado()) return res.status(503).json({ ok: false, error: 'El calendario de Google no está conectado.' });
    const r = req.method === 'GET' ? await (req.query && req.query.serie ? leerSerie(req.query.serie) : leer(db, req.query || {}))
      : await escribir(db, typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}));
    return res.status(200).json(Object.assign({ ok: true }, r));
  } catch (e) {
    if (e instanceof Aviso) return res.status(400).json({ ok: false, error: e.message });
    console.error('calendario', e);
    const error = e.status === 404 || e.status === 410 ? 'Esa actividad ya no existe en tu calendario.'
      : e.status === 403 ? 'Google no permite cambiar esa actividad: la creó otra persona.'
        : 'No pude comunicarme con Google Calendar. Intenta de nuevo.';
    return res.status(e.status === 404 || e.status === 410 ? 404 : 502).json({ ok: false, error });
  }
};
