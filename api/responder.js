// Función de Vercel: Felipe escribe por WhatsApp desde el panel (/panel, ficha del lead).
// Todo sale del número de la empresa (+56 9 2189 0707), nunca del teléfono de Felipe.
// Solo administradores: el panel envía el token de sesión de Supabase y aquí se valida.
//
// POST /api/responder
//   { lead_id, texto, pausar }                Texto libre (solo dentro de las 24 h desde el último
//                                             mensaje del cliente). pausar = true detiene la asistente.
//   { accion: 'consultar', lead_id }          ¿Se le puede enviar el mensaje de seguimiento? No envía nada.
//   { accion: 'plantilla', lead_id, tema }    Envía el mensaje de seguimiento aprobado por Meta.
//
// Si Meta acepta el mensaje pero después no logra entregarlo, lo avisa al webhook (api/whatsapp.js).

const { conectar, pedir, q } = require('./_lib/db');
const { enviarTexto, enviarPlantilla, estadoPlantilla, explicarError } = require('./_lib/whatsapp');
const { primerNombre, waIdDe, ventanaAbierta } = require('./_lib/cliente');
const { usuarioAdmin, UUID } = require('./_lib/admin');
const seg = require('./_lib/seguimiento-whatsapp');

const VENTANA_MS = 24 * 3600 * 1000;
const ENTRE_PLANTILLAS_MS = 20 * 3600 * 1000; // no más de un mensaje de seguimiento por día
const MAX_TEMA = 80;

// Si había un seguimiento para hoy o atrasado, queda cumplido: pasa al siguiente plazo de la etapa.
// Devuelve la fecha nueva, o null si no cambió.
async function reagendar(db, lead) {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
  if (!lead.fecha_proxima_accion || lead.fecha_proxima_accion > hoy || lead.estado === 'ganado' || lead.estado === 'perdido') return null;
  const dias = await pedir(db, 'rpc/plazo_etapa', { method: 'POST', body: JSON.stringify({ p_estado: lead.estado }) });
  const fecha = await pedir(db, 'rpc/proximo_habil', { method: 'POST', body: JSON.stringify({ p_dias: dias }) });
  await pedir(db, 'leads?id=eq.' + q(lead.id), {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ fecha_proxima_accion: fecha }),
  });
  return fecha;
}

// El mensaje ya salió: guarda la conversación, el historial y el próximo seguimiento.
// Una falla aquí no se informa como "no enviado", para que Felipe no lo mande dos veces.
async function registrar(db, lead, { texto, wamid, plantilla, descripcion }) {
  const avisos = [];
  const intentar = (que, promesa) => promesa.catch((e) => { console.error('responder', que, e); avisos.push(que); return null; });
  await intentar('la conversación', pedir(db, 'whatsapp_conversacion', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ lead_id: lead.id, direccion: 'saliente', autor: 'felipe', texto, wamid, plantilla: plantilla || null }),
  }));
  // Sin autor: seguimiento_leads() cuenta el contacto por whatsapp_conversacion, que se corrige si no se entrega.
  await intentar('el historial', pedir(db, 'actividades', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ lead_id: lead.id, tipo: 'whatsapp', descripcion: descripcion.slice(0, 5000) }),
  }));
  const proxima = await intentar('el próximo seguimiento', reagendar(db, lead));
  return { proxima, aviso: avisos.length ? 'No se pudo guardar ' + avisos.join(' ni ') + '.' : null };
}

async function consultar(db, lead) {
  const [waId, estado] = await Promise.all([waIdDe(db, lead), estadoPlantilla(seg.PLANTILLA, seg.IDIOMA)]);
  return { ok: true, numero: !!waId, estado, tema: seg.TEMAS[lead.estado] || 'nuestra conversación', texto: seg.armar(primerNombre(lead), '{{2}}') };
}

async function enviarSeguimiento(db, lead, temaPedido) {
  const tema = seg.limpiarTema(temaPedido);
  if (!tema || tema.length > MAX_TEMA) return { codigo: 400, error: 'Escribe sobre qué le escribes (hasta ' + MAX_TEMA + ' caracteres).' };
  const waId = await waIdDe(db, lead);
  if (!waId) return { codigo: 400, error: 'El teléfono del cliente falta o está incompleto. Corrígelo en su ficha.' };
  if (await ventanaAbierta(db, lead.id)) return { codigo: 400, error: 'El cliente escribió hace poco: respóndele con texto libre.' };
  const previo = await pedir(db, 'whatsapp_conversacion?select=id&autor=eq.felipe&plantilla=eq.' + q(seg.PLANTILLA) + '&lead_id=eq.' + q(lead.id) +
    '&created_at=gte.' + q(new Date(Date.now() - ENTRE_PLANTILLAS_MS).toISOString()) + '&limit=1');
  if (previo && previo.length) return { codigo: 400, error: 'Ya le enviaste este mensaje hace menos de un día. Prueba con una llamada o un correo.' };

  const nombre = primerNombre(lead);
  const wamid = await enviarPlantilla(waId, seg.PLANTILLA, [nombre, tema], seg.IDIOMA);
  const texto = seg.armar(nombre, tema);
  return registrar(db, lead, { texto, wamid, plantilla: seg.PLANTILLA, descripcion: 'Mensaje de seguimiento enviado por WhatsApp: ' + texto });
}

async function enviarLibre(db, lead, body) {
  const texto = String(body.texto || '').trim();
  if (!texto || texto.length > 4000) return { codigo: 400, error: 'El mensaje debe tener entre 1 y 4000 caracteres.' };
  const ultimo = await pedir(db, 'whatsapp_mensajes?select=wa_id,created_at&lead_id=eq.' + q(lead.id) + '&order=created_at.desc&limit=1');
  if (!ultimo || !ultimo.length) return { codigo: 400, error: 'Este cliente no ha escrito por WhatsApp.' };
  if (Date.now() - new Date(ultimo[0].created_at).getTime() > VENTANA_MS) {
    return { codigo: 400, error: 'Pasaron más de 24 h desde su último mensaje; WhatsApp solo permite el mensaje de seguimiento aprobado.' };
  }

  const wamid = await enviarTexto(ultimo[0].wa_id, texto);
  const r = await registrar(db, lead, { texto, wamid, descripcion: 'Felipe respondió por WhatsApp: ' + texto });
  if (body.pausar) {
    await pedir(db, 'leads?id=eq.' + q(lead.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ agente_activo: false, agente_motivo: 'Felipe respondió personalmente' }),
    }).catch((e) => {
      console.error('responder pausar', e);
      r.aviso = [r.aviso, 'La asistente no quedó pausada: páusala tú.'].filter(Boolean).join(' ');
    });
  }
  return r;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });

  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const user = await usuarioAdmin(db, token);
    if (!user) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const leadId = String(body.lead_id || '');
    if (!UUID.test(leadId)) return res.status(400).json({ ok: false, error: 'Lead inválido' });
    const leads = await pedir(db, 'leads?select=id,nombre,telefono,estado,fecha_proxima_accion&id=eq.' + q(leadId));
    if (!leads || !leads.length) return res.status(404).json({ ok: false, error: 'Lead no encontrado' });

    if (body.accion === 'consultar') return res.status(200).json(await consultar(db, leads[0]));
    const r = body.accion === 'plantilla' ? await enviarSeguimiento(db, leads[0], body.tema) : await enviarLibre(db, leads[0], body);
    if (r.error) return res.status(r.codigo).json({ ok: false, error: r.error });
    return res.status(200).json(Object.assign({ ok: true }, r));
  } catch (e) {
    console.error('responder', e);
    return res.status(500).json({ ok: false, error: e.codigo ? explicarError(e.codigo, e.detalle) : e.message.slice(0, 300) });
  }
};
