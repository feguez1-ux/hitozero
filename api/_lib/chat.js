// Chat por áreas del panel. El motor es común; cada área (api/_lib/areas) aporta sus instrucciones,
// su contexto y sus herramientas.
//
// Control de gasto: cada llamada a Claude se registra en agente_uso con su área. Antes de cada
// llamada se compara el gasto del mes con area_config.tope_mensual_usd; al llegar, el chat se detiene.

const sdk = require('@anthropic-ai/sdk');
const Anthropic = sdk.default || sdk;
const { pedir, q } = require('./db');
const { costo } = require('./agente');
const empresa = require('./empresa');
const AREAS = require('./areas');

const MAX_VUELTAS = 8;      // llamadas a Claude por mensaje (herramientas incluidas)
const MAX_TOKENS = 12000;
const VENTANA = 20;         // la conversación se recorta de a bloques, para no perder la caché en cada mensaje

// Error con un mensaje pensado para mostrarse en el panel.
class ErrorPanel extends Error {
  constructor(mensaje, status) { super(mensaje); this.status = status || 400; }
}

async function gastoMes(db, area) {
  return Number(await pedir(db, 'rpc/area_gasto_mes', { method: 'POST', body: JSON.stringify({ p_area: area }) })) || 0;
}

async function revisarTope(db, config) {
  const gasto = await gastoMes(db, config.area);
  if (gasto >= Number(config.tope_mensual_usd)) {
    throw new ErrorPanel('El chat llegó a su tope de este mes (US$ ' + Number(config.tope_mensual_usd).toFixed(2) + '). Se reanuda el próximo mes o si subes el tope.', 409);
  }
}

// Mensajes guardados → mensajes para Claude. Lo que el chat guardó en el panel se informa al
// inicio del mensaje siguiente, para que conserve los id de las piezas.
function armarHistorial(filas) {
  const desde = Math.max(0, Math.floor((filas.length - VENTANA) / VENTANA) * VENTANA);
  const mensajes = [];
  let registro = '';
  for (const f of filas.slice(desde)) {
    if (f.autor === 'usuario') {
      mensajes.push({ role: 'user', content: registro + f.texto });
      registro = '';
    } else {
      mensajes.push({ role: 'assistant', content: f.texto });
      if (f.acciones.length) registro = '<registro_del_panel>' + f.acciones.map((a) => 'Pieza ' + a.accion + ': ' + a.id + ' (' + a.titulo + ')').join('; ') + '</registro_del_panel>\n';
    }
  }
  return { mensajes, registro };
}

async function registrarUso(db, area, modelo, u) {
  await pedir(db, 'agente_uso', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      area, modelo,
      input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0,
      cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0,
      costo_usd: costo(modelo, u).toFixed(5),
    }),
  });
}

async function conversar(db, { config, area, sistema, mensajes, acciones }) {
  const client = new Anthropic();
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    await revisarTope(db, config);
    const r = await client.beta.messages.create({
      model: config.modelo,
      max_tokens: MAX_TOKENS,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
      tools: area.herramientas,
      messages: mensajes,
    }, { maxRetries: 1, timeout: 120000 });
    // Si el uso no queda registrado, el tope deja de ser confiable: se corta aquí.
    await registrarUso(db, config.area, r.model || config.modelo, r.usage || {});

    const texto = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (r.stop_reason === 'end_turn' && texto) return texto;
    if (r.stop_reason === 'max_tokens') throw new ErrorPanel('La respuesta era demasiado larga y se cortó. Pide menos cosas a la vez.', 502);
    if (r.stop_reason !== 'tool_use') throw new ErrorPanel('El chat no pudo completar este pedido. Prueba escribiéndolo de otra forma.', 502);

    mensajes.push({ role: 'assistant', content: r.content });
    const resultados = [];
    for (const b of r.content) {
      if (b.type !== 'tool_use') continue;
      try {
        const x = await area.ejecutar(db, b.name, b.input || {});
        if (x.accion) acciones.push(x.accion);
        resultados.push({ type: 'tool_result', tool_use_id: b.id, content: x.salida });
      } catch (err) {
        console.error('Chat ' + config.area + ', herramienta ' + b.name, err);
        resultados.push({ type: 'tool_result', tool_use_id: b.id, content: 'No se pudo completar por un error del panel. No se sabe si quedó guardado.', is_error: true });
      }
    }
    mensajes.push({ role: 'user', content: resultados });
  }
  throw new ErrorPanel('El pedido necesitó demasiados pasos. Divídelo en partes.', 502);
}

async function responder(db, { area: clave, conversacion, texto, pieza }) {
  const area = Object.prototype.hasOwnProperty.call(AREAS, clave) ? AREAS[clave] : null;
  if (!area) throw new ErrorPanel('Esa área no tiene chat.', 404);
  if (!process.env.ANTHROPIC_API_KEY) throw new ErrorPanel('Falta la llave de Claude en Vercel.', 500);
  const config = (await pedir(db, 'area_config?select=*&area=eq.' + q(clave)))[0];
  if (!config || !config.activo) throw new ErrorPanel('El chat está apagado. Enciéndelo en “Gasto y ajustes”.', 409);
  await revisarTope(db, config);

  let filas = [];
  if (conversacion) {
    const c = await pedir(db, 'area_conversaciones?select=id&id=eq.' + q(conversacion) + '&area=eq.' + q(clave));
    if (!c.length) throw new ErrorPanel('Esa conversación ya no existe. Empieza una nueva.', 404);
    filas = await pedir(db, 'area_mensajes?select=autor,texto,acciones&conversacion_id=eq.' + q(conversacion) + '&order=id.asc');
  }

  const [sistema, situacion] = await Promise.all([area.instrucciones(db), area.contexto(db, { pieza })]);
  const { mensajes, registro } = armarHistorial(filas);
  const ahora = new Intl.DateTimeFormat('es-CL', { timeZone: empresa.zona, dateStyle: 'full', timeStyle: 'short' }).format(new Date());
  mensajes.push({
    role: 'user',
    content: [
      { type: 'text', text: registro + '<situacion_actual>\nAhora: ' + ahora + ' (' + empresa.pais + ').\n' + situacion + '\n</situacion_actual>' },
      { type: 'text', text: texto },
    ],
  });

  const acciones = [];
  let respuesta;
  try {
    respuesta = await conversar(db, { config, area, sistema, mensajes, acciones });
  } catch (err) {
    if (!acciones.length) throw err;
    // Algo ya se guardó: se deja constancia en la conversación en vez de perderlo.
    console.error('Chat ' + clave + ' interrumpido', err);
    respuesta = 'Me interrumpí antes de terminar, pero alcancé a guardar lo que ves abajo. ' + (err instanceof ErrorPanel ? err.message : 'Revísalo antes de pedírmelo de nuevo.');
  }

  if (!conversacion) {
    const titulo = texto.replace(/\s+/g, ' ').slice(0, 80);
    conversacion = (await pedir(db, 'area_conversaciones', {
      method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ area: clave, titulo }),
    }))[0].id;
  }
  await pedir(db, 'area_mensajes', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify([
      { conversacion_id: conversacion, autor: 'usuario', texto, acciones: [] },
      { conversacion_id: conversacion, autor: 'asistente', texto: respuesta.slice(0, 40000), acciones },
    ]),
  });
  // Sube la conversación en la lista. Si falla, solo cambia el orden.
  await pedir(db, 'area_conversaciones?id=eq.' + q(conversacion), {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ updated_at: new Date().toISOString() }),
  }).catch((e) => console.error('area_conversaciones', e.message));

  return { conversacion, respuesta, acciones, gasto: await gastoMes(db, clave) };
}

module.exports = { responder, armarHistorial, ErrorPanel };
