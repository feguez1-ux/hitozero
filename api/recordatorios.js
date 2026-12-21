// Función de Vercel: recordatorios de reuniones por WhatsApp.
// La llama Supabase (pg_cron + pg_net) cada 5 minutos; ver supabase/migrations/0007_recordatorios.sql.
//
//   * 24 horas antes: recuerda la reunión y pide confirmar asistencia.
//   * 15 minutos antes: avisa que ya está por comenzar, con el link de Meet o la dirección.
//
// Si el cliente escribió en las últimas 24 horas se envía texto libre; si no, Meta exige
// una plantilla aprobada (nombres configurables abajo). Cada recordatorio se intenta una
// sola vez: si falla, queda anotado en el historial del lead.
//
// Variables de entorno:
//   CRON_SECRET                    (obligatoria) mismo valor guardado en Supabase Vault como "cron_secret".
//   WHATSAPP_PLANTILLA_24H         (opcional) por defecto recordatorio_reunion_24h  ({{1}} nombre, {{2}} fecha)
//   WHATSAPP_PLANTILLA_15M         (opcional) por defecto recordatorio_reunion_15m  ({{1}} nombre, {{2}} link o lugar)
//   WHATSAPP_PLANTILLA_IDIOMA      (opcional) por defecto es
//   más las de WhatsApp y Supabase que usa api/whatsapp.js.

const crypto = require('crypto');
const { conectar, pedir, q } = require('./_lib/db');
const { enviarTexto, enviarPlantilla } = require('./_lib/whatsapp');
const cal = require('./_lib/calendario');

const MIN = 60000;
const VENTANA_LIBRE_MS = 23.5 * 60 * MIN; // margen bajo las 24 h de Meta
const ANTICIPACION_24H = 24 * 60 * MIN;
const MINIMO_24H = 3 * 60 * MIN;          // si faltan menos de 3 h, ya no se manda el de 24 h
const ANTICIPACION_15M = 16 * MIN;        // el cron corre cada 5 min: se envía entre 16 y 0 min antes

function autorizado(req) {
  const secreto = process.env.CRON_SECRET;
  const h = String(req.headers.authorization || '');
  if (!secreto || !h.startsWith('Bearer ')) return false;
  const a = Buffer.from(h.slice(7));
  const b = Buffer.from(secreto);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function primerNombre(lead) {
  return (String(lead.nombre || '').trim().split(/\s+/)[0] || 'hola').slice(0, 40);
}

function detalleReunion(r) {
  if (r.tipo === 'presencial') return 'Presencial en ' + (r.lugar || 'Osorno');
  return 'Google Meet: ' + (r.meet_url || 'el link está en la invitación del calendario');
}

// Número de WhatsApp del lead: el último que nos escribió, o su teléfono.
async function waIdDe(db, lead) {
  const m = await pedir(db, 'whatsapp_mensajes?select=wa_id&lead_id=eq.' + q(lead.id) + '&order=created_at.desc&limit=1');
  if (m && m[0]) return m[0].wa_id;
  let d = String(lead.telefono || '').replace(/\D/g, '');
  if (d.length === 9 && d[0] === '9') d = '56' + d;
  return d.length >= 11 ? d : null;
}

async function ventanaAbierta(db, leadId) {
  const f = await pedir(db, 'whatsapp_conversacion?select=created_at&autor=eq.cliente&lead_id=eq.' + q(leadId) +
    '&order=created_at.desc&limit=1');
  return !!(f && f[0] && Date.now() - new Date(f[0].created_at).getTime() < VENTANA_LIBRE_MS);
}

function textos(tipo, lead, r) {
  const nombre = primerNombre(lead);
  const cuando = cal.etiqueta(new Date(r.fecha));
  if (tipo === '24h') {
    return {
      plantilla: process.env.WHATSAPP_PLANTILLA_24H || 'recordatorio_experto_24h',
      variables: [nombre, cuando + ' (' + (r.tipo === 'presencial' ? 'presencial' : 'Google Meet') + ')'],
      libre: 'Hola ' + nombre + ', te recordamos tu reunión con uno de nuestros expertos de Hito Zero el ' + cuando + ' (' +
        (r.tipo === 'presencial' ? 'presencial en ' + (r.lugar || 'Osorno') : 'por Google Meet') + ').\n\n' +
        '¿Nos confirmas tu asistencia? Si necesitas cambiar el horario, respóndenos y lo reagendamos.',
    };
  }
  return {
    plantilla: process.env.WHATSAPP_PLANTILLA_15M || 'recordatorio_experto_15m',
    variables: [nombre, detalleReunion(r)],
    libre: 'Hola ' + nombre + ', tu reunión con uno de nuestros expertos de Hito Zero ya está por comenzar.\n\n' +
      detalleReunion(r) + '\n\n¡Nos vemos!',
  };
}

async function enviarRecordatorio(db, r, tipo) {
  const lead = r.leads;
  const columna = tipo === '24h' ? 'recordatorio_24h' : 'recordatorio_15m';
  // Se marca primero (condicionado a que siga vacío) para que dos ejecuciones no lo manden dos veces.
  const marcadas = await pedir(db, 'reuniones?id=eq.' + q(r.id) + '&' + columna + '=is.null', {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ [columna]: new Date().toISOString() }),
  });
  if (!marcadas || !marcadas.length) return 'ya_enviado';

  const t = textos(tipo, lead, r);
  let wamid = null;
  let plantilla = null;
  let texto = t.libre;
  try {
    const waId = await waIdDe(db, lead);
    if (!waId) throw new Error('el lead no tiene número de WhatsApp');
    if (await ventanaAbierta(db, lead.id)) {
      wamid = await enviarTexto(waId, t.libre);
    } else {
      plantilla = t.plantilla;
      texto = 'Plantilla ' + plantilla + ': ' + t.variables.join(' | ');
      wamid = await enviarPlantilla(waId, plantilla, t.variables, process.env.WHATSAPP_PLANTILLA_IDIOMA || 'es');
    }
  } catch (e) {
    console.error('recordatorio', tipo, r.id, e.message);
    await pedir(db, 'actividades', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ lead_id: lead.id, tipo: 'sistema', descripcion: ('No se pudo enviar el recordatorio de ' + tipo + ' por WhatsApp: ' + e.message).slice(0, 2000) }),
    }).catch(() => {});
    return 'error';
  }

  await pedir(db, 'whatsapp_conversacion', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ lead_id: lead.id, direccion: 'saliente', autor: 'sistema', texto: texto.slice(0, 5000), wamid, plantilla }),
  });
  return 'enviado';
}

module.exports = async (req, res) => {
  if (!autorizado(req)) return res.status(401).json({ ok: false });
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });

  const ahora = Date.now();
  const resumen = { revisadas: 0, enviados: 0, errores: 0 };
  try {
    const reuniones = await pedir(db, 'reuniones?select=id,fecha,tipo,lugar,meet_url,created_at,recordatorio_24h,recordatorio_15m,' +
      'leads(id,nombre,telefono)&estado=eq.agendada' +
      '&fecha=gt.' + q(new Date(ahora).toISOString()) +
      '&fecha=lte.' + q(new Date(ahora + ANTICIPACION_24H).toISOString()) +
      '&or=' + q('(recordatorio_24h.is.null,recordatorio_15m.is.null)') + '&order=fecha.asc&limit=50');

    for (const r of reuniones || []) {
      if (!r.leads) continue;
      resumen.revisadas++;
      const falta = new Date(r.fecha).getTime() - ahora;
      const agendadaCon = new Date(r.fecha).getTime() - new Date(r.created_at).getTime();
      let tipo = null;
      if (!r.recordatorio_15m && falta <= ANTICIPACION_15M) tipo = '15m';
      // El de 24 h solo si se agendó con más de un día de anticipación (si no, acaba de recibir la confirmación).
      else if (!r.recordatorio_24h && falta > MINIMO_24H && agendadaCon > ANTICIPACION_24H + 60 * MIN) tipo = '24h';
      if (!tipo) continue;
      const resultado = await enviarRecordatorio(db, r, tipo);
      if (resultado === 'enviado') resumen.enviados++;
      if (resultado === 'error') resumen.errores++;
    }
    return res.status(200).json(Object.assign({ ok: true }, resumen));
  } catch (e) {
    console.error('recordatorios', e);
    return res.status(500).json({ ok: false, error: e.message });
  }
};
