// Función de Vercel: publica en Instagram (@hitozero_ia) las piezas aprobadas del panel de Marketing.
//
//   POST (Supabase, cada 5 minutos si hay algo pendiente; ver 0013_publicacion_instagram.sql)
//     Publica las piezas que devuelve marketing_por_publicar(): aprobadas, con imágenes o video,
//     en su fecha y hora, y con el interruptor del panel encendido.
//     Una pieza "historia" lleva una o más imágenes o videos: salen de a uno, en orden, y ig_avance
//     cuenta los que ya salieron.
//   GET (panel, con la sesión del administrador)
//     Dice si la conexión con Instagram funciona. No publica nada.
//
// Nunca se publica dos veces: justo antes de enviar se marca "enviando" y, si la respuesta se
// pierde, se consulta a Instagram qué pasó en vez de reintentar.
//
// La clave de la llamada automática se valida contra Supabase Vault (cron_secreto_valido, 0011).
//
// Variables de entorno:
//   INSTAGRAM_TOKEN    (obligatoria) token del usuario del sistema con instagram_basic,
//                      instagram_content_publish y pages_read_engagement.
//   INSTAGRAM_ID       (opcional) por defecto la cuenta @hitozero_ia.
//   SITIO_URL          (opcional) por defecto https://www.hitozero.cl

const crypto = require('crypto');
const { conectar, pedir, q } = require('./_lib/db');
const { usuarioAdmin } = require('./_lib/admin');
const { avisar } = require('./_lib/correo');

const GRAPH = 'https://graph.facebook.com/v27.0/';
const IG_ID = process.env.INSTAGRAM_ID || '17841466701657170';
const SITIO = (process.env.SITIO_URL || 'https://www.hitozero.cl').replace(/\/$/, '');
const MAX_INTENTOS = 3;
const VIDA_CONTENEDOR_MS = 20 * 3600000; // Instagram los vence a las 24 h
const ESPERA_MS = Number(process.env.IG_ESPERA_MS || 5000);
const VUELTAS = 7;

async function autorizado(req, db) {
  const h = String(req.headers.authorization || '');
  const secreto = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!secreto) return false;
  return (await pedir(db, 'rpc/cron_secreto_valido', { method: 'POST', body: JSON.stringify({ p_secreto: secreto }) })) === true;
}

// Llama a la API de Instagram. El error lleva .respondio = true si Instagram contestó que no.
async function ig(ruta, datos) {
  const opciones = { headers: { Authorization: 'Bearer ' + process.env.INSTAGRAM_TOKEN }, signal: AbortSignal.timeout(20000) };
  if (datos) {
    opciones.method = 'POST';
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(datos);
  }
  const r = await fetch(GRAPH + ruta, opciones);
  const j = await r.json().catch(() => null);
  if (r.ok && j && !j.error) return j;
  const e = new Error((j && j.error && (j.error.error_user_msg || j.error.message)) || 'Instagram respondió ' + r.status);
  e.respondio = !!(j && j.error) && r.status < 500;
  e.codigo = j && j.error && j.error.code;
  throw e;
}

const esperar = (ms) => new Promise((listo) => setTimeout(listo, ms));
const absoluta = (url) => (url.startsWith('/') ? SITIO + url : url);
const avance = (p) => (p.tipo === 'historia' && p.ig_avance) || 0;
const huella = (p) => crypto.createHash('sha256').update(JSON.stringify([p.tipo, p.texto, p.medios, p.portada, avance(p)])).digest('hex');

// Cambia la pieza solo si sigue cumpliendo la condición. Devuelve la fila o null.
async function cambiar(db, id, datos, condicion) {
  const f = await pedir(db, 'marketing_piezas?id=eq.' + q(id) + (condicion ? '&' + condicion : ''), {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(datos),
  });
  return (f && f[0]) || null;
}

async function estadoContenedor(id) {
  const c = await ig(id + '?fields=status_code,status');
  return c.status_code === 'ERROR' || c.status_code === 'EXPIRED'
    ? { codigo: c.status_code, detalle: c.status || c.status_code } : { codigo: c.status_code };
}

// Espera hasta que esté listo. Devuelve false si todavía se procesa.
async function listo(id) {
  for (let i = 0; i < VUELTAS; i++) {
    const c = await estadoContenedor(id);
    if (c.codigo === 'FINISHED') return true;
    if (c.codigo !== 'IN_PROGRESS') throw new Error('Instagram no pudo procesar el archivo: ' + (c.detalle || c.codigo));
    if (i < VUELTAS - 1) await esperar(ESPERA_MS);
  }
  return false;
}

async function crearContenedor(p) {
  const videos = p.medios.filter((m) => m.tipo === 'video');
  if (p.tipo === 'reel') {
    if (videos.length !== 1 || p.medios.length !== 1) throw new Error('El reel necesita un solo video.');
    const datos = { media_type: 'REELS', video_url: absoluta(videos[0].url), caption: p.texto, share_to_feed: true };
    if (p.portada) datos.cover_url = absoluta(p.portada);
    return (await ig(IG_ID + '/media', datos)).id;
  }
  if (p.tipo === 'historia') {
    const m = p.medios[avance(p)];
    if (!m) throw new Error('No quedan imágenes ni videos por publicar en esta historia.');
    const archivo = m.tipo === 'video' ? { video_url: absoluta(m.url) } : { image_url: absoluta(m.url) };
    return (await ig(IG_ID + '/media', Object.assign({ media_type: 'STORIES' }, archivo))).id;
  }
  if (videos.length) throw new Error('Las publicaciones llevan solo imágenes. Para un video usa el tipo Reel.');
  const imagen = (m) => Object.assign({ image_url: absoluta(m.url) }, m.alt ? { alt_text: String(m.alt).slice(0, 1000) } : {});
  if (p.medios.length === 1) return (await ig(IG_ID + '/media', Object.assign(imagen(p.medios[0]), { caption: p.texto }))).id;
  const hijos = [];
  for (const m of p.medios) hijos.push((await ig(IG_ID + '/media', Object.assign(imagen(m), { is_carousel_item: true }))).id);
  for (const h of hijos) if (!(await listo(h))) throw new Error('Instagram demoró en procesar las imágenes.');
  return (await ig(IG_ID + '/media', { media_type: 'CAROUSEL', children: hijos.join(','), caption: p.texto })).id;
}

async function avisarError(p, texto) {
  await avisar({
    asunto: 'No se publicó en Instagram: ' + p.titulo, titulo: 'Una pieza no se publicó en Instagram',
    filas: [['Pieza', p.titulo], ['Motivo', texto], ['Qué hacer', 'Ábrela en el panel, sección Marketing: https://www.hitozero.cl/panel/marketing.html']],
  }).catch((e) => console.error('aviso', e.message));
}

async function marcarError(db, p, texto) {
  await cambiar(db, p.id, { ig_estado: 'error', ig_error: texto.slice(0, 500), ig_turno: null });
  await avisarError(p, texto);
  return 'error';
}

async function marcarPublicada(db, p, mediaId) {
  await cambiar(db, p.id, { estado: 'publicada', ig_estado: 'publicada', ig_media_id: mediaId, publicada_at: new Date().toISOString(), ig_error: '', ig_turno: null });
  // El link y el correo son un extra: si fallan, la publicación igual quedó registrada.
  // Las historias no guardan link, porque deja de funcionar a las 24 horas.
  let link = '';
  try {
    if (mediaId && p.tipo !== 'historia') link = (await ig(mediaId + '?fields=permalink')).permalink || '';
    if (link) await cambiar(db, p.id, { ig_link: link });
  } catch (e) { console.error('permalink', e.message); }
  await avisar({
    asunto: 'Publicado en Instagram: ' + p.titulo, titulo: 'Se publicó en @hitozero_ia',
    filas: [['Pieza', p.titulo], ['Ver', link || 'https://www.instagram.com/hitozero_ia/']],
  }).catch((e) => console.error('aviso', e.message));
  return 'publicada';
}

// Después de publicar: si es una historia y quedan imágenes o videos, deja lista la siguiente.
async function terminar(db, p, mediaId) {
  if (p.tipo !== 'historia' || avance(p) + 1 >= p.medios.length) return marcarPublicada(db, p, mediaId);
  await cambiar(db, p.id, { ig_avance: avance(p) + 1, ig_estado: 'pendiente', ig_contenedor: null, ig_huella: null, ig_intentos: 0, ig_turno: null });
  return 'siguiente';
}

const DUDA = 'No supimos si alcanzó a publicarse. Revisa @hitozero_ia antes de volver a intentarlo.';

// La pieza quedó "enviando" sin respuesta: se pregunta a Instagram qué pasó, sin volver a enviar.
async function resolverDuda(db, p) {
  try {
    if ((await estadoContenedor(p.ig_contenedor)).codigo === 'PUBLISHED') return await terminar(db, p, null);
  } catch (e) { console.error('duda', p.id, e.message); }
  return marcarError(db, p, DUDA);
}

async function procesar(db, pieza) {
  // Se toma el turno solo si nadie lo tomó desde que se leyó la pieza.
  // (Un filtro or=(...) sobre la misma columna que cambia devuelve vacío aunque actualice.)
  let p = await cambiar(db, pieza.id, { ig_turno: new Date().toISOString() },
    'estado=eq.aprobada&ig_estado=in.(pendiente,preparando,enviando)&ig_turno=' + (pieza.ig_turno ? 'eq.' + q(pieza.ig_turno) : 'is.null'));
  if (!p) return 'ocupada';
  if (p.ig_estado === 'enviando') return resolverDuda(db, p);

  // 1) Preparar: nada de esto es visible en Instagram, así que se puede repetir.
  try {
    const h = huella(p);
    const creado = /^(\d+)\|/.exec(p.ig_huella || '');
    const vigente = p.ig_contenedor && p.ig_huella === (creado && creado[1]) + '|' + h && Date.now() - Number(creado[1]) < VIDA_CONTENEDOR_MS;
    if (!vigente) {
      const id = await crearContenedor(p);
      p = await cambiar(db, p.id, { ig_contenedor: id, ig_huella: Date.now() + '|' + h, ig_estado: 'preparando' }, 'estado=eq.aprobada');
      if (!p) return 'retirada';
    }
    if (!(await listo(p.ig_contenedor))) {
      await cambiar(db, p.id, { ig_turno: null });
      return 'en_proceso';
    }
    // 2) Última revisión: sigue aprobada y no cambió mientras se preparaba.
    const ahora = (await pedir(db, 'marketing_piezas?select=*&id=eq.' + q(p.id)))[0];
    if (!ahora || ahora.estado !== 'aprobada') return 'retirada';
    if (huella(ahora) !== h) {
      await cambiar(db, p.id, { ig_turno: null, ig_contenedor: null });
      return 'cambio';
    }
  } catch (e) {
    console.error('preparar', pieza.id, e.message);
    const intentos = pieza.ig_intentos + 1;
    if (intentos >= MAX_INTENTOS) return marcarError(db, pieza, e.message);
    await cambiar(db, pieza.id, { ig_intentos: intentos, ig_error: e.message.slice(0, 500), ig_contenedor: null, ig_turno: null });
    return 'reintento';
  }

  // 3) Publicar: una sola vez.
  p = await cambiar(db, p.id, { ig_estado: 'enviando' }, 'estado=eq.aprobada&ig_estado=eq.preparando');
  if (!p) return 'retirada';
  try {
    const r = await ig(IG_ID + '/media_publish', { creation_id: p.ig_contenedor });
    return await terminar(db, p, r.id);
  } catch (e) {
    console.error('publicar', p.id, e.message);
    return e.respondio ? marcarError(db, p, e.message) : resolverDuda(db, p);
  }
}

async function conexion(req, res, db) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!(await usuarioAdmin(db, token))) return res.status(401).json({ ok: false, error: 'Sesión no válida. Vuelve a ingresar al panel.' });
  if (!process.env.INSTAGRAM_TOKEN) return res.status(200).json({ ok: true, conectada: false, motivo: 'Falta conectar la cuenta de Instagram.' });
  try {
    const c = await ig(IG_ID + '?fields=username');
    await ig(IG_ID + '/content_publishing_limit?fields=quota_usage'); // exige el permiso de publicar
    return res.status(200).json({ ok: true, conectada: true, cuenta: c.username });
  } catch (e) {
    return res.status(200).json({ ok: true, conectada: false, motivo: 'Instagram rechazó la conexión: ' + e.message });
  }
}

module.exports = async (req, res) => {
  const db = conectar();
  if (!db) return res.status(500).json({ ok: false, error: 'Supabase no configurado' });
  try {
    if (req.method === 'GET') return await conexion(req, res, db);
    if (req.method !== 'POST') return res.status(405).json({ ok: false });
    if (!(await autorizado(req, db))) return res.status(401).json({ ok: false });
    if (!process.env.INSTAGRAM_TOKEN) return res.status(200).json({ ok: false, error: 'Falta INSTAGRAM_TOKEN' });
    // Una por llamada: cada una puede tardar cerca de un minuto y la tarea vuelve en 5.
    const [pieza] = (await pedir(db, 'rpc/marketing_por_publicar', { method: 'POST', body: '{}' })) || [];
    const inicio = Date.now();
    let resultado = pieza ? await procesar(db, pieza) : 'nada';
    // Lo que queda de una historia sale seguido; si no alcanza el tiempo, sigue en 5 minutos.
    while (resultado === 'siguiente' && Date.now() - inicio < 90000) {
      const [sigue] = await pedir(db, 'marketing_piezas?select=*&estado=eq.aprobada&id=eq.' + q(pieza.id));
      if (!sigue) break;
      resultado = await procesar(db, sigue);
    }
    return res.status(200).json({ ok: true, resultado });
  } catch (e) {
    console.error('publicar', e);
    return res.status(500).json({ ok: false, error: e.message });
  }
};
module.exports.config = { maxDuration: 180 };
