// Función de Vercel: página pública donde el cliente revisa y acepta su cotización (cotizacion/).
// No hay sesión: el acceso lo da el token del enlace (256 bits al azar), que solo muestra esa cotización.
//
// GET  /api/cotizacion?c=<token>   el PDF enviado.
// POST /api/cotizacion  { accion, c, … }
//   * ver:        lo que muestra la página. No cuenta como apertura.
//   * abrir:      registra una apertura; la página la envía solo si ve señales de una persona.
//   * aceptar:    { nombre, acepto: true, huella }  huella = versión que se mostró.
//   * consultar:  { nombre, mensaje }
// Abrir el enlace nunca acepta: los filtros de correo visitan los enlaces solos.
// Aceptaciones y consultas quedan en el historial del lead y avisan por correo (api/_lib/correo.js).

const { conectar, pedir, q } = require('./_lib/db');
const { avisar } = require('./_lib/correo');

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const ROBOT = /bot|crawl|spider|scan|preview|headless|facebookexternalhit|whatsapp|curl|python/i;
const NO_EXISTE = 'No encontramos esta cotización. Revisa que el enlace esté completo o escríbenos a contacto@hitozero.cl.';
const IMPIDE = {
  vencida: 'Esta cotización venció. Envíanos una consulta y te mandamos una actualizada.',
  reemplazada: 'Esta cotización fue reemplazada por una más reciente. Revisa el último correo que te enviamos.',
  anulada: 'Esta cotización fue anulada. Escríbenos si tienes dudas.',
  version: 'La cotización que estabas viendo no coincide con la enviada. Recarga la página.',
};

// Lo que declara quien acepta. Se guarda tal cual junto a la aceptación.
function declaracion(c) {
  return 'Leí la cotización N° ' + c.numero + ' por ' + c.contenido.total +
    (c.contenido.plan ? ' y ' + c.contenido.plan.nombre + ' por ' + c.contenido.plan.valor + ' al mes' : '') + ', acepto sus condiciones y tengo autorización para aceptarla' +
    (c.contenido.empresa ? ' en nombre de ' + c.contenido.empresa : '') + '.';
}
function limpiar(v, max) {
  return (typeof v === 'string' ? v : '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const error = (codigo, texto, extra) => res.status(codigo).json({ ok: false, error: texto, ...extra });
  if (req.method !== 'GET' && req.method !== 'POST') return error(405, 'Método no permitido');
  const db = conectar();
  if (!db) return error(500, 'Servicio no disponible');

  try {
    const body = req.method === 'GET' ? {} : (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}));
    const token = String((req.method === 'GET' ? req.query.c : body.c) || '');
    if (!TOKEN.test(token)) return error(404, NO_EXISTE);

    if (req.method === 'GET') {
      const [pdf] = await pedir(db, 'cotizaciones?select=numero,pdf_base64&token=eq.' + q(token));
      if (!pdf) return error(404, NO_EXISTE);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline; filename="Cotizacion-' + pdf.numero + '-Hito-Zero.pdf"');
      return res.status(200).send(Buffer.from(pdf.pdf_base64, 'base64'));
    }

    const leer = async () => (await pedir(db, 'cotizaciones_estado?select=lead_id,numero,huella,estado,contenido,aceptada_at,aceptada_por&token=eq.' + q(token)))[0];
    const rpc = (nombre, datos) => pedir(db, 'rpc/' + nombre, { method: 'POST', body: JSON.stringify({ p_token: token, ...datos }) });
    const c = await leer();
    if (!c) return error(404, NO_EXISTE);
    const publica = (x) => ({
      numero: x.numero, huella: x.huella, estado: x.estado, contenido: x.contenido, declaracion: declaracion(x),
      aviso: IMPIDE[x.estado] || null, aceptada_at: x.aceptada_at, aceptada_por: x.aceptada_por,
    });

    if (body.accion === 'ver') return res.status(200).json({ ok: true, cotizacion: publica(c) });

    if (body.accion === 'abrir') {
      if (!ROBOT.test(String(req.headers['user-agent'] || 'bot'))) await rpc('abrir_cotizacion');
      return res.status(200).json({ ok: true });
    }

    const nombre = limpiar(body.nombre, 120).replace(/\s+/g, ' ');
    if (nombre.length < 3) return error(400, 'Escribe tu nombre y apellido.');
    const quien = c.contenido.empresa || c.contenido.contacto || nombre;
    // El aviso por correo no debe hacer fallar algo que ya quedó guardado.
    const avisarSinFallar = (datos) => avisar({ ...datos, leadId: c.lead_id }).catch((e) => console.error('aviso cotización', e));

    if (body.accion === 'aceptar') {
      if (body.acepto !== true) return error(400, 'Marca la casilla para aceptar la cotización.');
      const r = await rpc('aceptar_cotizacion', { p_huella: String(body.huella || ''), p_nombre: nombre, p_texto: declaracion(c) });
      if (r === 'no_existe') return error(404, NO_EXISTE);
      const ahora = await leer();
      if (r !== 'ok' && r !== 'ya_aceptada') return error(409, IMPIDE[r], { cotizacion: publica(ahora) });
      if (r === 'ok') {
        await avisarSinFallar({
          asunto: 'Cotización aceptada: ' + quien + ' · ' + c.contenido.total,
          titulo: quien + ' aceptó la cotización N° ' + c.numero,
          filas: [['Aceptada por', nombre], ['Total', c.contenido.total], ['Siguiente paso', 'Coordina el pago inicial y la fecha de inicio. Cuando pague, pásalo a Ganado.']],
        });
      }
      return res.status(200).json({ ok: true, cotizacion: publica(ahora) });
    }

    if (body.accion === 'consultar') {
      const mensaje = limpiar(body.mensaje, 2000);
      if (mensaje.length < 3) return error(400, 'Escribe tu consulta.');
      const r = await rpc('consultar_cotizacion', { p_nombre: nombre, p_mensaje: mensaje });
      if (r !== 'ok') return error(r === 'limite' ? 429 : 404, r === 'limite' ? 'Ya recibimos varias consultas por esta cotización. Escríbenos a contacto@hitozero.cl.' : NO_EXISTE);
      await avisarSinFallar({
        asunto: 'Consulta por la cotización ' + c.numero + ': ' + quien,
        titulo: 'Consulta por la cotización N° ' + c.numero,
        filas: [['De', nombre + (c.contenido.empresa ? ' (' + c.contenido.empresa + ')' : '')], ['Consulta', mensaje]],
      });
      return res.status(200).json({ ok: true });
    }
    return error(400, 'Acción no válida');
  } catch (e) {
    console.error('cotizacion', e);
    return error(500, 'No pudimos completar la acción. Inténtalo de nuevo o escríbenos a contacto@hitozero.cl.');
  }
};
