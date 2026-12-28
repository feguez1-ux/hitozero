// Función de Vercel: el Google Calendar de Felipe dentro del panel (Resumen, "Mi semana").
// Solo administradores: el panel envía el token de sesión de Supabase y aquí se valida.
// Todo se lee y se escribe directamente en Google Calendar; no hay copia en la base.
//
// GET  /api/calendario?desde=AAAA-MM-DD&hasta=AAAA-MM-DD    eventos (hasta no se incluye), horario y feriados
// POST /api/calendario
//   { accion: 'crear', titulo, inicio, fin, todo_el_dia, lugar, descripcion, tipo, movible }
//   { accion: 'editar', id, …solo los campos que cambian }
//   { accion: 'eliminar', id }
//   { accion: 'agendar', lead_id, inicio, minutos, presencial, direccion, invitar }   reunión con un cliente
// Horas: hora de Santiago, AAAA-MM-DDTHH:MM (o AAAA-MM-DD si dura todo el día; fin no se incluye).

const { conectar, pedir, q } = require('./_lib/db');
const { usuarioAdmin, UUID } = require('./_lib/admin');
const cal = require('./_lib/calendario');
const pr = require('./_lib/prioridad');
const { agendar, sincronizar } = require('./_lib/reuniones');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const ID = /^[\w-]{5,1024}$/;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    rechazada: (ev.attendees || []).some((a) => a.self && a.responseStatus === 'declined'),
    editable: !ev.organizer || Boolean(ev.organizer.self) || Boolean(ev.guestsCanModify),
    repetido: Boolean(ev.recurringEventId), meet: ev.hangoutLink || null, enlace: ev.htmlLink || null,
    movida_de: p.hz_movida_de || null, movida_por: p.hz_movida_por || null,
  };
}

class Aviso extends Error {}
const exigir = (ok, mensaje) => { if (!ok) throw new Aviso(mensaje); };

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
    privadas.hz_movida_de = null;
    privadas.hz_movida_por = null;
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

async function escribir(db, b) {
  if (b.accion === 'agendar') return agendarCliente(db, b);
  if (b.accion === 'crear') {
    exigir(b.titulo !== undefined && b.inicio !== undefined, 'Faltan datos de la actividad.');
    const c = cambiosPara(Object.assign({ tipo: 'trabajo', movible: false }, b));
    // Al crear no hay nada que borrar: Google no acepta los null.
    const sinNulos = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));
    c.start = sinNulos(c.start);
    c.end = sinNulos(c.end);
    c.extendedProperties.private = sinNulos(c.extendedProperties.private);
    return { evento: resumir(await cal.guardarEvento(null, c)) };
  }
  exigir(ID.test(b.id || ''), 'Actividad inválida.');
  const antes = await cal.leerEvento(b.id);
  exigir(antes.status !== 'cancelled', 'Esa actividad ya no existe en tu calendario.');
  const conInvitados = pr.invitados(antes).length > 0;
  if (b.accion === 'editar') {
    const c = cambiosPara(b);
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
    const r = req.method === 'GET' ? await leer(db, req.query || {})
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
