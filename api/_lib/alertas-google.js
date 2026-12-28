// Reuniones próximas creadas directamente en Google Calendar, con el mismo formato que entrega
// alertas_activas(). Las que ya están en la tabla reuniones las avisa la base: aquí no se repiten.

const { pedir } = require('./db');
const cal = require('./calendario');
const pr = require('./prioridad');
const { esReunion } = require('./actividades');

async function reunionesGoogle(db) {
  if (!cal.configurado()) return [];
  const ahora = Date.now();
  const [config, filas] = await Promise.all([
    pedir(db, 'alertas_config?id=eq.1&select=horas_reunion'),
    pedir(db, 'reuniones?select=google_event_id&google_event_id=not.is.null&estado=neq.cancelada&fecha=gt.' + new Date(ahora - 30 * 86400000).toISOString()),
  ]);
  const hasta = ahora + config[0].horas_reunion * 3600000;
  const conFicha = new Set(filas.map((f) => f.google_event_id));
  const eventos = await cal.listarEventos({ timeMin: new Date(ahora).toISOString(), timeMax: new Date(hasta).toISOString(), orderBy: 'startTime' });
  return eventos
    .filter((e) => esReunion(e) && !conFicha.has(e.id) && cal.instante(e.start) > ahora)
    .map((e) => ({
      tipo: 'reunion_proxima', clave: 'reunion_google:' + e.id, lead_id: pr.leadDe(e), nombre: e.summary || 'Reunión sin título',
      detalle: e.hangoutLink ? 'Google Meet' : e.location || 'En tu Google Calendar',
      enlace: e.hangoutLink || e.htmlLink || null, fecha: new Date(cal.instante(e.start)).toISOString(), pospuesta_hasta: null,
    }));
}

module.exports = { reunionesGoogle };
