// Función de Vercel: correos y documentos tipo de Hito Zero para un lead (panel → Plantillas).
// Solo administradores: el panel envía el token de sesión de Supabase y aquí se valida.
//
// POST /api/documento  { accion: 'vista' | 'enviar', plantilla, lead_id, para, socios, sin_principal, edicion }
//   * para: correo del contacto principal (se ignora si sin_principal es true).
//   * socios: correos elegidos entre leads.contactos_adicionales (opcional).
//   * propuesta_id: propuesta del cotizador desde la que se arma la cotización (opcional) o el contrato (obligatoria).
//   * edicion: { asunto, titulo, bloques } si el correo se modificó en la vista previa (solo texto; ver leerEdicion).
//   Se envía un solo correo con todos los destinatarios visibles y el saludo los nombra a todos.
//   * vista: devuelve el asunto, el correo (HTML con las partes editables marcadas) y los PDF en base64, sin enviar nada.
//   * enviar: envía el correo por Resend a los destinatarios (con copia oculta a CONTACT_TO),
//     Una cotización se guarda además en cotizaciones, con el enlace para aceptarla (ver api/cotizacion.js);
//     lo registra en documentos_enviados y en el historial del lead (actividad "correo").
//
// Variables: RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY; opcionales DOCS_FROM, DOCS_REPLY_TO, CONTACT_TO.

const crypto = require('crypto');
const { conectar, pedir, q } = require('./_lib/db');
const { PLANTILLAS, armarCorreo, leerEdicion, aplicarEdicion } = require('./_lib/plantillas');
const { contenidoPropuesta } = require('./_lib/propuesta');
const { armarContrato } = require('./_lib/contrato');
const { publica } = require('./_lib/cotizacion-publica');

const UUID = /^[0-9a-f-]{36}$/i;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function usuarioAdmin(db, token) {
  if (!token) return null;
  const publica = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  const r = await fetch(db.url + '/auth/v1/user', { headers: { apikey: publica, Authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  const user = await r.json();
  if (!user || !user.id || !UUID.test(user.id)) return null;
  const admin = await pedir(db, 'administradores?select=user_id&user_id=eq.' + q(user.id));
  return admin && admin.length ? user : null;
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
    const accion = body.accion === 'enviar' ? 'enviar' : 'vista';
    const plantilla = PLANTILLAS[body.plantilla];
    const leadId = String(body.lead_id || '');
    if (!plantilla) return res.status(400).json({ ok: false, error: 'Plantilla no válida' });
    if (!UUID.test(leadId)) return res.status(400).json({ ok: false, error: 'Lead no válido' });

    const filas = await pedir(db, 'leads?select=id,nombre,empresa,correo,telefono,monto_estimado,contactos_adicionales&id=eq.' + q(leadId));
    const lead = filas && filas[0];
    if (!lead) return res.status(404).json({ ok: false, error: 'Lead no encontrado' });
    let propuesta = null;
    const esContrato = body.plantilla === 'contrato';
    if (esContrato && !body.propuesta_id) return res.status(400).json({ ok: false, error: 'El contrato se arma desde una propuesta. Guarda una para este cliente en el Cotizador.' });
    if (esContrato || (body.plantilla === 'cotizacion' && body.propuesta_id)) {
      if (!UUID.test(String(body.propuesta_id))) return res.status(400).json({ ok: false, error: 'Propuesta no válida' });
      [propuesta] = await pedir(db, 'propuestas?select=datos' + (esContrato ? ',contrato' : '') + '&id=eq.' + q(body.propuesta_id) + '&lead_id=eq.' + q(leadId));
      if (!propuesta) return res.status(404).json({ ok: false, error: 'Esa propuesta ya no existe o es de otro cliente. Revísala en el Cotizador.' });
      const items = await pedir(db, 'cotizador_items?select=id,tipo,datos,aprobado&order=orden');
      propuesta.sinAprobar = items.filter((x) => !x.aprobado).map((x) => x.id);
      propuesta.planes = items.filter((x) => x.tipo === 'plan').map((x) => ({ ...x.datos, id: x.id }));
      try { if (esContrato) armarContrato(propuesta, lead, '2000-01-01'); else contenidoPropuesta(propuesta, {}); } catch (e) { return res.status(400).json({ ok: false, error: e.message }); }
    }
    const falta = !propuesta && plantilla.requiere && plantilla.requiere(lead);
    if (falta) return res.status(400).json({ ok: false, error: falta });

    // ----- Destinatarios -----
    // Los socios se buscan en la ficha: solo se puede enviar a quienes están guardados en ella.
    const conPrincipal = body.sin_principal !== true;
    const para = conPrincipal ? String(body.para || '').trim().toLowerCase() : '';
    const guardados = lead.contactos_adicionales || [];
    const socios = [];
    for (const c of Array.isArray(body.socios) ? body.socios : []) {
      const correo = String(c).trim().toLowerCase();
      const socio = guardados.find((s) => s.correo.toLowerCase() === correo);
      if (!socio) return res.status(400).json({ ok: false, error: 'Los contactos de este cliente cambiaron. Recarga la página y revisa los destinatarios.' });
      if (correo !== para && !socios.some((s) => s.correo === correo)) socios.push({ nombre: socio.nombre, correo });
    }
    if (!conPrincipal && !socios.length) return res.status(400).json({ ok: false, error: 'Elige al menos un destinatario.' });
    const nombres = (conPrincipal ? [lead.nombre] : []).concat(socios.map((s) => s.nombre));

    if (accion === 'vista') {
      const doc = await plantilla.armar(lead, propuesta && { propuesta }, nombres);
      const previas = body.plantilla === 'cotizacion'
        ? await pedir(db, 'cotizaciones_estado?select=numero&estado=in.(vigente,vencida)&lead_id=eq.' + q(leadId)) : [];
      return res.status(200).json({
        ok: true, reemplaza: previas.map((c) => c.numero), pendientes: doc.pendientes || 0, contrato: doc.contrato || null, asunto: doc.asunto, html: armarCorreo(doc.partes, true).html,
        adjuntos: doc.adjuntos.map((a) => ({ nombre: a.nombre, base64: a.contenido.toString('base64') })),
        // Para ver la página del cliente antes de enviar. No se guarda nada ni se usa un número.
        borrador: doc.cotizacion ? publica({ numero: doc.numero, contenido: doc.cotizacion.contenido, estado: 'vigente' }) : undefined,
      });
    }

    // ----- Enviar -----
    if (conPrincipal && (!CORREO.test(para) || para.length > 200)) return res.status(400).json({ ok: false, error: 'Revisa el correo del cliente.' });
    const destinatarios = (conPrincipal ? [para] : []).concat(socios.map((s) => s.correo));
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return res.status(500).json({ ok: false, error: 'Falta RESEND_API_KEY en este entorno de Vercel: no se envió nada.' });

    // Se valida antes de pedir el número: un correo mal editado no gasta un correlativo.
    let edicion = null;
    if (body.edicion) {
      try { edicion = leerEdicion(body.edicion); } catch (e) { return res.status(400).json({ ok: false, error: e.message }); }
    }

    let extra = propuesta && { propuesta };
    if (body.plantilla === 'cotizacion') {
      const n = await pedir(db, 'rpc/siguiente_cotizacion', { method: 'POST', body: '{}' });
      extra = { numero: Number(n), token: crypto.randomBytes(32).toString('base64url'), propuesta };
    }
    let doc = await plantilla.armar(lead, extra, nombres);
    if (edicion) doc = aplicarEdicion(doc, edicion);

    // La copia exacta se guarda antes de enviar: el enlace del correo debe funcionar apenas llegue.
    if (doc.cotizacion) {
      const pdf = doc.adjuntos[0].contenido;
      await pedir(db, 'cotizaciones', {
        method: 'POST', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          lead_id: leadId, token: extra.token, correlativo: extra.numero, numero: doc.numero, monto: doc.monto,
          vence: doc.cotizacion.vence, contenido: doc.cotizacion.contenido, pdf_base64: pdf.toString('base64'),
          huella: crypto.createHash('sha256').update(pdf).digest('hex'), autor: user.id,
        }),
      });
    }

    const copia = process.env.CONTACT_TO || 'contacto@hitozero.cl';
    const envio = {
      from: process.env.DOCS_FROM || 'Felipe Rodríguez | Hito Zero <contacto@hitozero.cl>',
      to: destinatarios,
      bcc: [copia],
      reply_to: process.env.DOCS_REPLY_TO || 'frodriguez@hitozero.cl',
      subject: doc.asunto,
      html: doc.html,
      text: doc.texto,
      attachments: doc.adjuntos.map((a) => ({ filename: a.nombre, content: a.contenido.toString('base64') })),
    };
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(envio),
    });
    const respuesta = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('Resend error', r.status, respuesta);
      // No salió: se borra para que no reemplace a la cotización anterior.
      if (doc.cotizacion) await pedir(db, 'cotizaciones?token=eq.' + extra.token, { method: 'DELETE' }).catch((e) => console.error('cotizacion sin enviar', e));
      return res.status(502).json({ ok: false, error: 'El servicio de correo rechazó el envío (' + r.status + '). No se envió nada.' });
    }

    await pedir(db, 'documentos_enviados', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        lead_id: leadId, plantilla: body.plantilla, para: destinatarios[0], otros_destinatarios: destinatarios.slice(1), asunto: doc.asunto,
        numero: doc.numero || null, monto: doc.monto || null, resend_id: respuesta.id || null, autor: user.id,
      }),
    });
    await pedir(db, 'actividades', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        lead_id: leadId, tipo: 'correo', autor: user.id,
        descripcion: 'Enviado: ' + plantilla.nombre + (doc.numero ? ' N° ' + doc.numero : '') + ' a ' + destinatarios.join(', ') +
          (edicion ? ' · Asunto: ' + doc.asunto : '') +
          (doc.adjuntos.length ? ' (adjunto: ' + doc.adjuntos.map((a) => a.nombre).join(', ') + ')' : ''),
      }),
    });
    // Si el lead no tenía correo, se guarda el que se usó.
    if (!lead.correo && conPrincipal) {
      await pedir(db, 'leads?id=eq.' + q(leadId), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ correo: para }) });
    }
    return res.status(200).json({ ok: true, asunto: doc.asunto, numero: doc.numero || null });
  } catch (err) {
    console.error('documento', err);
    return res.status(500).json({ ok: false, error: 'Error inesperado: ' + err.message });
  }
};
