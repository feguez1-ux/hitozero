// Reuniones con clientes: agendar (WhatsApp y panel) y mantener la tabla reuniones igual que Google Calendar.
const { pedir, q } = require('./db');
const cal = require('./calendario');

const MINIMO = { Prefer: 'return=minimal' };
const actividad = (db, leadId, descripcion) => pedir(db, 'actividades', {
  method: 'POST', headers: MINIMO, body: JSON.stringify({ lead_id: leadId, tipo: 'reunion', descripcion: descripcion.slice(0, 5000) }),
}).catch((e) => console.error('actividad', e.message));

// Agenda la reunión con prioridad: si hay actividades propias marcadas "se puede mover", las reacomoda.
// manual: la agenda Felipe desde el panel. Devuelve { problema } o los datos de la reunión.
async function agendar(db, { lead, config, inicio, duracionMin, presencial, direccion, correo, manual }) {
  const duracion = duracionMin || config.duracion_min;
  const revision = await cal.revisarHorario({ horario: config.horario, duracionMin: duracion, inicio, manual });
  if (revision.problema) return revision;

  const quien = lead.empresa ? lead.nombre + ' (' + lead.empresa + ')' : lead.nombre;
  const ev = await cal.crearEvento({
    inicio,
    duracionMin: duracion,
    titulo: 'Consultoría gratuita Hito Zero · ' + quien,
    descripcion: (manual ? 'Agendada desde el panel.' : 'Agendada por la asistente de WhatsApp.') + '\nCliente: ' + quien + '\nTeléfono: ' + (lead.telefono || '—') +
      (lead.industria ? '\nRubro: ' + lead.industria : '') + '\nFicha: https://hitozero.cl/panel/#/lead/' + lead.id,
    correoInvitado: correo,
    presencial,
    lugar: direccion,
    leadId: lead.id,
  });
  // La reunión ya está asegurada; recién ahora se mueve lo propio.
  const { movidas, fallidas } = await cal.moverActividades(revision.movimientos, 'Reunión con ' + quien);

  await pedir(db, 'reuniones', {
    method: 'POST',
    headers: MINIMO,
    body: JSON.stringify({
      lead_id: lead.id, fecha: inicio.toISOString(), tipo: presencial ? 'presencial' : 'online',
      duracion_min: duracion, google_event_id: ev.id, meet_url: ev.meetUrl,
      lugar: presencial ? direccion : null, agendada_por: manual ? 'felipe' : 'agente',
    }),
  });
  const cambios = {};
  if (correo && !lead.correo) cambios.correo = correo;
  if (['nuevo', 'contactado'].includes(lead.estado)) cambios.estado = 'reunion_agendada';
  if (Object.keys(cambios).length) {
    await pedir(db, 'leads?id=eq.' + q(lead.id), { method: 'PATCH', headers: MINIMO, body: JSON.stringify(cambios) });
    Object.assign(lead, cambios);
  }
  const texto = cal.etiqueta(inicio) + (presencial ? ', presencial en ' + direccion : ', online por Google Meet');
  await actividad(db, lead.id, 'Reunión agendada ' + (manual ? 'desde el panel: ' : 'por la asistente: ') + texto);
  return { quien, texto, id: ev.id, meetUrl: ev.meetUrl, estado: lead.estado, movidas, fallidas };
}

// Filas para el correo de aviso.
function filasMovimientos({ movidas, fallidas }) {
  const filas = movidas.map((m) => ['Moví en tu agenda', m.titulo + ': del ' + cal.etiqueta(new Date(m.de)) + ' al ' + cal.etiqueta(new Date(m.a))]);
  return filas.concat(fallidas.map((m) => ['Muévela tú, quedó a la misma hora', m.titulo + ' (' + cal.etiqueta(new Date(m.de)) + ')']));
}

// Lleva a la tabla reuniones lo que cambió en Google Calendar: hora nueva o evento eliminado.
// Así los recordatorios por WhatsApp salen a la hora correcta. eventos: tal como los entrega Google.
async function sincronizar(db, eventos) {
  const porId = new Map(eventos.filter((e) => /^[\w-]+$/.test(e.id)).map((e) => [e.id, e]));
  const ids = [...porId.keys()];
  let cambios = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const filas = await pedir(db, 'reuniones?select=id,fecha,duracion_min,google_event_id,leads(id,estado)&estado=eq.agendada' +
      '&google_event_id=in.(' + ids.slice(i, i + 100).join(',') + ')');
    for (const r of filas || []) {
      const ev = porId.get(r.google_event_id);
      const antes = new Date(r.fecha).getTime();
      let nuevo, nota;
      if (ev.status === 'cancelled') {
        if (antes < Date.now()) continue; // ya ocurrió: borrarla del calendario no la cancela
        nuevo = { estado: 'cancelada', resultado: 'Eliminada del calendario' };
        nota = 'Reunión del ' + cal.etiqueta(new Date(antes)) + ' cancelada: se eliminó del calendario.';
      } else {
        if (!ev.start || !ev.start.dateTime) continue;
        const ini = cal.instante(ev.start), minutos = Math.min(240, Math.max(10, Math.round((cal.instante(ev.end) - ini) / 60000)));
        if (ini === antes && minutos === r.duracion_min) continue;
        nuevo = { duracion_min: minutos };
        if (ini !== antes) {
          Object.assign(nuevo, { fecha: new Date(ini).toISOString(), confirmada: false, recordatorio_24h: null, recordatorio_15m: null });
          nota = 'Reunión cambiada del ' + cal.etiqueta(new Date(antes)) + ' al ' + cal.etiqueta(new Date(ini)) + '.';
        }
      }
      const hechas = await pedir(db, 'reuniones?id=eq.' + q(r.id) + '&fecha=eq.' + q(r.fecha), {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(nuevo),
      });
      if (!hechas || !hechas.length) continue; // otra ejecución se adelantó
      cambios++;
      if (nuevo.estado && r.leads && r.leads.estado === 'reunion_agendada') {
        await pedir(db, 'leads?id=eq.' + q(r.leads.id), { method: 'PATCH', headers: MINIMO, body: JSON.stringify({ estado: 'contactado' }) });
      }
      if (nota && r.leads) await actividad(db, r.leads.id, nota);
    }
  }
  return cambios;
}

module.exports = { agendar, filasMovimientos, sincronizar };
