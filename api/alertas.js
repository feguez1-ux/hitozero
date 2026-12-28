// Función de Vercel: correo diario con las alertas comerciales pendientes.
// La llama Supabase (pg_cron + pg_net) de lunes a viernes a las 8:30 de Santiago;
// ver supabase/migrations/0011_alertas.sql. Si no hay pendientes, no envía nada.
//
// También atiende la tarjeta "Avisos cuando un cliente escribe" del panel (cuerpo con accion:
// 'avisos_…'), que resuelve api/_lib/avisos.js, y entrega a la página Alertas las reuniones de Google
// Calendar ({ accion: 'reuniones_google' }, con la sesión de un administrador). Comparten función por el tope de 12 de Vercel Hobby.
//
// Usa las variables de api/_lib/correo.js (Resend) y api/_lib/db.js (Supabase).
// El secreto de la llamada se valida contra Supabase Vault (cron_secreto_valido).

const { conectar, pedir } = require('./_lib/db');
const { avisar } = require('./_lib/correo');
const { usuarioAdmin } = require('./_lib/admin');
const { reunionesGoogle } = require('./_lib/alertas-google');
const avisos = require('./_lib/avisos');

const TZ = 'America/Santiago';
const MAX_POR_TIPO = 8;
const TIPOS = [
  ['whatsapp', 'WhatsApp sin responder'],
  ['reunion_proxima', 'Reuniones próximas'],
  ['seguimiento', 'Seguimientos vencidos o para hoy'],
  ['retomar', 'Clientes por retomar'],
  ['cobro_vencido', 'Cobros vencidos'],
  ['cobro_por_vencer', 'Cobros por vencer'],
  ['entrega', 'Entregas de proyectos'],
  ['ganado_sin_proyecto', 'Ganados sin proyecto'],
  ['reunion_sin_resultado', 'Reuniones sin resultado registrado'],
];

const SOLO_FECHA = ['cobro_vencido', 'cobro_por_vencer', 'entrega', 'ganado_sin_proyecto'];

const fmtFecha = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, day: 'numeric', month: 'short' });
const fmtFechaHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function linea(a) {
  const quien = a.nombre + (a.empresa ? ' · ' + a.empresa : '');
  const f = new Date(a.fecha);
  const detalle = String(a.detalle || '').replace(/\s+/g, ' ').slice(0, 120);
  // Cobros y entregas: fecha sin hora.
  if (SOLO_FECHA.includes(a.tipo)) return '• ' + quien + ' (' + fmtFecha.format(f) + '): ' + detalle;
  // Alertas de un lead: qué tenía anotado, situación y sugerencia. Alertas de reuniones: fecha y detalle.
  if (!a.situacion) return '• ' + quien + ' (' + fmtFechaHora.format(f) + '): ' + detalle;
  const plan = a.tipo === 'seguimiento' ? ' (' + fmtFecha.format(f) + ')' : '';
  return '• ' + quien + plan + (detalle ? ': ' + detalle : '') + '\n  ' + a.situacion + '. ' + (a.sugerencia || '');
}

// Respaldo atrasado: segunda vía de aviso, por si el script de Google Drive dejó de funcionar.
function lineaRespaldo(estado) {
  if (!estado || !estado.atrasado) return null;
  return ['Respaldo atrasado', (estado.ultima ? 'la última copia de tus datos es del ' + fmtFechaHora.format(new Date(estado.ultima)) : 'aún no llega la primera copia') +
    '\nRevisa el correo de Google con el error o pide a Claude que lo vea.'];
}

const AVISO_CALENDARIO = ['Google Calendar no respondió', 'puede faltar alguna reunión en este correo. Revisa tu calendario.'];

function armarCorreo(alertas, estadoRespaldo, fallaCalendario) {
  const filas = [];
  const respaldo = lineaRespaldo(estadoRespaldo);
  if (respaldo) filas.push(respaldo);
  if (fallaCalendario) filas.push(AVISO_CALENDARIO);
  for (const [tipo, titulo] of TIPOS) {
    const grupo = alertas.filter((a) => a.tipo === tipo);
    if (!grupo.length) continue;
    const lineas = grupo.slice(0, MAX_POR_TIPO).map(linea);
    if (grupo.length > MAX_POR_TIPO) lineas.push('… y ' + (grupo.length - MAX_POR_TIPO) + ' más en el panel');
    filas.push([titulo + ' (' + grupo.length + ')', '\n' + lineas.join('\n')]);
  }
  const n = alertas.length + (respaldo ? 1 : 0) + (fallaCalendario ? 1 : 0);
  const panel = (process.env.PANEL_URL || 'https://hitozero.cl/panel/').replace(/\/?$/, '/');
  return {
    asunto: 'Tus pendientes de hoy: ' + n + (n === 1 ? ' alerta' : ' alertas'),
    titulo: 'Pendientes comerciales de hoy',
    filas,
    boton: { texto: 'Ver alertas en el panel', url: panel + 'alertas.html' },
  };
}

async function atenderReuniones(req, res, db) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!(await usuarioAdmin(db, token))) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });
  try {
    return res.status(200).json({ ok: true, alertas: await reunionesGoogle(db) });
  } catch (e) {
    console.error('alertas: calendario', e);
    return res.status(502).json({ ok: false, error: 'No pude leer Google Calendar.' });
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });
  try {
    if (req.body && String(req.body.accion || '').startsWith('avisos_')) return await avisos.atenderPanel(req, res, db);
    if (req.body && req.body.accion === 'reuniones_google') return await atenderReuniones(req, res, db);
    const h = String(req.headers.authorization || '');
    const secreto = h.startsWith('Bearer ') ? h.slice(7) : '';
    const valido = secreto && (await pedir(db, 'rpc/cron_secreto_valido', { method: 'POST', body: JSON.stringify({ p_secreto: secreto }) }));
    if (valido !== true) return res.status(401).json({ ok: false });

    // Si Google no responde, el correo sale igual y lo dice.
    let fallaCalendario = false;
    const [deLaBase, deGoogle] = await Promise.all([
      pedir(db, 'rpc/alertas_activas', { method: 'POST', body: '{}' }),
      reunionesGoogle(db).catch((e) => { console.error('alertas: calendario', e); fallaCalendario = true; return []; }),
    ]);
    const alertas = deLaBase.filter((a) => !a.pospuesta_hasta).concat(deGoogle)
      .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
    // Si el estado no se puede leer, el correo comercial sale igual.
    const respaldo = await pedir(db, 'rpc/respaldo_estado', { method: 'POST', body: '{}' })
      .catch((e) => { console.error('respaldo_estado', e); return null; });
    if (!alertas.length && !fallaCalendario && !(respaldo && respaldo.atrasado)) return res.status(200).json({ ok: true, enviado: false, motivo: 'sin alertas' });

    // Se marca el día antes de enviar, para que dos llamadas no manden dos correos.
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
    const marcado = await pedir(db, 'alertas_config?id=eq.1&correo_diario=is.true&ultimo_correo=lt.' + hoy, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ultimo_correo: hoy }),
    });
    if (!marcado || !marcado.length) return res.status(200).json({ ok: true, enviado: false, motivo: 'apagado o ya enviado hoy' });

    const enviado = await avisar(armarCorreo(alertas, respaldo, fallaCalendario));
    return res.status(enviado ? 200 : 502).json({ ok: enviado, enviado, alertas: alertas.length });
  } catch (e) {
    console.error('alertas', e);
    return res.status(500).json({ ok: false, error: 'Error inesperado' });
  }
};

module.exports.armarCorreo = armarCorreo;
