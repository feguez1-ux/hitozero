// Avisos en el celular y el computador (notificaciones del navegador) cuando un cliente
// escribe por WhatsApp. Se activan por equipo en /panel/alertas.html; ver migración 0020.
// No usan un servicio pagado: los entrega el propio navegador (Chrome, Edge, etc.).
//
// El aviso nunca lleva el texto del mensaje ni el teléfono, porque se ve con la pantalla bloqueada.

const webpush = require('web-push');
const { pedir, q } = require('./db');
const { usuarioAdmin, UUID } = require('./admin');

const CONTACTO = 'https://www.hitozero.cl';
const VIGENCIA_S = 12 * 3600; // si el equipo está apagado, el aviso lo espera hasta 12 horas
const LIMITE_MS = 10000;

// Las claves se crean solas la primera vez. Si dos llamadas coinciden, vale la que se guardó primero.
async function claves(db) {
  const leer = () => pedir(db, 'avisos_claves?select=publica,privada&id=eq.1');
  let fila = (await leer())[0];
  if (!fila) {
    const nuevas = webpush.generateVAPIDKeys();
    await pedir(db, 'avisos_claves?on_conflict=id', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ id: 1, publica: nuevas.publicKey, privada: nuevas.privateKey }),
    });
    fila = (await leer())[0];
  }
  return fila;
}

// Envía a un equipo. Devuelve true si el servicio del navegador lo aceptó.
async function enviar(db, equipo, aviso, llaves) {
  try {
    await webpush.sendNotification(
      { endpoint: equipo.endpoint, keys: { p256dh: equipo.p256dh, auth: equipo.auth } },
      JSON.stringify(aviso),
      {
        vapidDetails: { subject: CONTACTO, publicKey: llaves.publica, privateKey: llaves.privada },
        TTL: VIGENCIA_S,
        urgency: 'high',
        timeout: LIMITE_MS,
      }
    );
    return true;
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) {
      // El equipo desactivó los avisos o borró los datos del navegador.
      await pedir(db, 'avisos_dispositivos?id=eq.' + q(equipo.id), { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    } else {
      console.error('Aviso al equipo ' + equipo.nombre, e.statusCode || '', e.body || e.message);
    }
    return false;
  }
}

// Avisa que un cliente escribió. atendida: true = la asistente respondió; false = no respondió;
// null = todavía no se sabe. Nunca lanza error.
async function avisarMensaje(db, leadId, atendida) {
  try {
    const equipos = await pedir(db, 'avisos_dispositivos?select=id,nombre,endpoint,p256dh,auth');
    if (!equipos.length) return;
    const lead = (await pedir(db, 'leads?select=nombre,agente_activo&id=eq.' + q(leadId)))[0];
    if (!lead) return;
    // La asistente puede contestar y a la vez derivar la conversación: ahí también le toca a Felipe.
    const espera = atendida === false || !lead.agente_activo;
    const suena = await pedir(db, 'rpc/aviso_debe_sonar', { method: 'POST', body: JSON.stringify({ p_lead_id: leadId, p_espera: espera }) });
    // Sin nombre en su perfil, el lead se llama "WhatsApp +569…": no se muestra el teléfono.
    const nombre = /^WhatsApp \+?\d/.test(lead.nombre) ? 'Un cliente' : lead.nombre.slice(0, 60);
    const aviso = {
      titulo: nombre + ' te escribió por WhatsApp',
      cuerpo: espera ? 'Espera tu respuesta.' : atendida ? 'La asistente ya le respondió.' : 'Toca para ver la conversación.',
      url: '/panel/#/lead/' + leadId + '/whatsapp',
      grupo: 'lead-' + leadId,
      silencio: !suena,
    };
    const llaves = await claves(db);
    await Promise.all(equipos.map((e) => enviar(db, e, aviso, llaves)));
  } catch (err) {
    console.error('Avisos al celular', err);
  }
}

// Cierre del día: cuántas actividades faltan por revisar. Sin nombres, igual que los demás avisos.
async function avisarCierre(db, n) {
  const equipos = await pedir(db, 'avisos_dispositivos?select=id,nombre,endpoint,p256dh,auth');
  if (!equipos.length) return;
  const aviso = {
    titulo: 'Cierra tu día',
    cuerpo: n === 1 ? 'Te queda 1 actividad por revisar.' : 'Te quedan ' + n + ' actividades por revisar.',
    url: '/panel/resumen.html#cierre', grupo: 'cierre', silencio: false,
  };
  const llaves = await claves(db);
  await Promise.all(equipos.map((e) => enviar(db, e, aviso, llaves)));
}

// Peticiones del panel (llegan por /api/alertas, con la sesión de un administrador):
//   { accion: 'avisos_clave' }       → clave pública para activar un equipo
//   { accion: 'avisos_probar', id }  → aviso de prueba a ese equipo
async function atenderPanel(req, res, db) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user = await usuarioAdmin(db, token);
  if (!user) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });

  const { accion, id } = req.body;
  if (accion === 'avisos_clave') return res.status(200).json({ ok: true, clave: (await claves(db)).publica });
  if (accion === 'avisos_probar' && UUID.test(String(id))) {
    const equipo = (await pedir(db, 'avisos_dispositivos?select=id,nombre,endpoint,p256dh,auth&id=eq.' + q(id) + '&user_id=eq.' + q(user.id)))[0];
    if (!equipo) return res.status(404).json({ ok: false, error: 'Ese equipo ya no está en la lista.' });
    const aviso = { titulo: 'Aviso de prueba de Hito Zero', cuerpo: 'Así te avisaremos cuando un cliente escriba.', url: '/panel/alertas.html', grupo: 'prueba', silencio: false };
    const ok = await enviar(db, equipo, aviso, await claves(db));
    return res.status(ok ? 200 : 502).json(ok ? { ok } : { ok, error: 'El navegador no aceptó el aviso. Apágalo y vuelve a activarlo en ese equipo.' });
  }
  return res.status(400).json({ ok: false, error: 'Acción no válida' });
}

module.exports = { avisarMensaje, avisarCierre, atenderPanel };
