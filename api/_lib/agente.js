// Agente IA de WhatsApp (Claude). Lee la conversación del lead, decide la respuesta,
// usa herramientas (calendario, datos del lead, derivar a Felipe) y envía el mensaje.
//
//   ANTHROPIC_API_KEY  (obligatoria) llave de la API de Claude (platform.claude.com).
//
// Control de gasto: cada llamada guarda tokens y costo en agente_uso. Si el gasto del mes
// llega a agente_config.tope_mensual_usd, el agente se apaga solo y avisa por correo.

const sdk = require('@anthropic-ai/sdk');
const Anthropic = sdk.default || sdk;
const { pedir, q } = require('./db');
const { enviarTexto, enviarLista, NO_ENTREGADO } = require('./whatsapp');
const { avisar } = require('./correo');
const cal = require('./calendario');
const { agendar, filasMovimientos } = require('./reuniones');
const INSTRUCCIONES = require('./conocimiento');

const MAX_VUELTAS = 6;        // llamadas a Claude por mensaje (herramientas incluidas)
const HISTORIAL = 40;         // mensajes de la conversación que se envían como contexto

// Saludo fijo que sale al instante a un contacto nuevo, sin esperar a la IA (texto aprobado por Felipe).
const SALUDO = '¡Hola! 👋 Soy Agus, asistente virtual de Hito Zero. Te ayudaré a coordinar un *diagnóstico gratuito* de 30 minutos con uno de nuestros expertos. ¿Con quién tengo el gusto?';

// Mensajes que solo saludan: tras el saludo fijo no hace falta que la IA agregue nada.
function soloSaluda(texto) {
  const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return /^((hola|holi|holaa+|buenas|buen dia|buenos dias|buenas tardes|buenas noches|hi|hello|alo|saludos)( que tal| como estas| como esta)?\s?)+$/.test(t) || t === '';
}

// ¿Puede responder la asistente? (llave, encendida en el panel y bajo el tope de gasto)
async function disponible(db) {
  if (!process.env.ANTHROPIC_API_KEY) return false;
  const config = await configuracion(db);
  if (!config || !config.activo) return false;
  return (await gastoMes(db)) < Number(config.tope_mensual_usd);
}

// US$ por millón de tokens: [entrada, salida, escritura de caché, lectura de caché]
const PRECIOS = {
  'claude-sonnet-5-5': [2, 10, 2.5, 0.10],
  'claude-opus-5-5': [4, 20, 5, 0.20],
  'claude-haiku-5-5': [0.10, 0.50, 0.125, 0.01],
};

function costo(modelo, u) {
  const p = PRECIOS[modelo] || PRECIOS['claude-opus-5-5'];
  return ((u.input_tokens || 0) * p[0] + (u.output_tokens || 0) * p[1] +
    (u.cache_creation_input_tokens || 0) * p[2] + (u.cache_read_input_tokens || 0) * p[3]) / 1e6;
}

// --- Herramientas ---------------------------------------------------------------------
const nulo = (tipo, desc) => ({ type: [tipo, 'null'], description: desc });

const HERRAMIENTAS = [
  {
    name: 'ver_horarios_disponibles',
    description: 'Consulta el calendario del equipo de Hito Zero y devuelve horarios libres para la reunión de 30 minutos. Sin fecha: próximos días hábiles (3 opciones por día). Con fecha (YYYY-MM-DD): todos los horarios libres de ese día. Úsala siempre antes de ofrecer horarios.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { fecha: nulo('string', 'Día específico en formato YYYY-MM-DD, o null para los próximos días.') },
      required: ['fecha'],
      additionalProperties: false,
    },
  },
  {
    name: 'agendar_reunion',
    description: 'Agenda el diagnóstico gratuito en el calendario del equipo, la registra en el sistema y devuelve la confirmación (con link de Google Meet si es online). Usa como inicio el valor exacto entregado por ver_horarios_disponibles.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        inicio: { type: 'string', description: 'Inicio en formato ISO con zona horaria, tal como lo entregó ver_horarios_disponibles.' },
        modalidad: { type: 'string', enum: ['online', 'presencial'] },
        direccion: nulo('string', 'Dirección exacta en Osorno si es presencial; null si es online.'),
        correo: nulo('string', 'Correo del cliente para enviarle la invitación, o null si no lo dio.'),
      },
      required: ['inicio', 'modalidad', 'direccion', 'correo'],
      additionalProperties: false,
    },
  },
  {
    name: 'cancelar_reunion',
    description: 'Cancela la próxima reunión agendada de este cliente (también para reagendar: cancela y luego agenda la nueva).',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string', description: 'Motivo breve de la cancelación.' } },
      required: ['motivo'],
      additionalProperties: false,
    },
  },
  {
    name: 'confirmar_asistencia',
    description: 'Marca como confirmada la próxima reunión del cliente, cuando responde que asistirá.',
    strict: true,
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'guardar_datos_cliente',
    description: 'Guarda en la ficha del cliente los datos que conozcas. Usa null en lo que no sepas (no borra lo ya guardado).',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        nombre: nulo('string', 'Nombre y apellido de la persona.'),
        empresa: nulo('string', 'Nombre de la empresa.'),
        correo: nulo('string', 'Correo electrónico.'),
        industria: nulo('string', 'Rubro o industria.'),
        ciudad: nulo('string', 'Ciudad.'),
        comuna: nulo('string', 'Comuna.'),
        tamano_empresa: { anyOf: [{ type: 'string', enum: ['micro', 'pequena', 'mediana', 'grande'] }, { type: 'null' }], description: 'Tamaño estimado de la empresa, o null si no se sabe.' },
        necesidad: nulo('string', 'Resumen breve de lo que necesita o quiere mejorar.'),
      },
      required: ['nombre', 'empresa', 'correo', 'industria', 'ciudad', 'comuna', 'tamano_empresa', 'necesidad'],
      additionalProperties: false,
    },
  },
  {
    name: 'ofrecer_horarios',
    description: 'Envía al cliente los horarios como opciones A, B, C… que puede tocar en WhatsApp (más la opción "Ver otras alternativas"). Úsala SIEMPRE para ofrecer horarios, en vez de escribirlos. Después de usarla no escribas nada más: ese mensaje es tu respuesta.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        introduccion: { type: 'string', description: 'Texto breve que va antes de los horarios (1 a 3 líneas), sin listar los horarios ni la pregunta final: el sistema agrega "Estos son los próximos horarios disponibles:", las opciones y el cierre.' },
        inicios: {
          type: 'array',
          description: 'De 1 a 9 horarios (normalmente 3, de días distintos), con el valor "inicio" exacto que entregó ver_horarios_disponibles.',
          items: { type: 'string' },
        },
      },
      required: ['introduccion', 'inicios'],
      additionalProperties: false,
    },
  },
  {
    name: 'derivar_a_experto',
    description: 'Pasa la conversación a un experto del equipo: la asistente deja de responder a este cliente y el equipo recibe un correo. Úsala en los casos indicados en las instrucciones.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        motivo: { type: 'string', description: 'Por qué se deriva (una frase).' },
        resumen: { type: 'string', description: 'Resumen para el equipo: quién es, qué necesita y qué se conversó.' },
      },
      required: ['motivo', 'resumen'],
      additionalProperties: false,
    },
  },
];

// --- Acceso a datos ------------------------------------------------------------------
async function configuracion(db) {
  const filas = await pedir(db, 'agente_config?id=eq.1&select=*');
  return filas[0];
}

async function gastoMes(db) {
  return Number(await pedir(db, 'rpc/agente_gasto_mes', { method: 'POST', body: '{}' })) || 0;
}

async function proximaReunion(db, leadId) {
  const filas = await pedir(db, 'reuniones?select=*&lead_id=eq.' + q(leadId) +
    '&estado=eq.agendada&fecha=gte.' + q(new Date(Date.now() - 3600000).toISOString()) + '&order=fecha.asc&limit=1');
  return filas[0] || null;
}

async function actividad(db, leadId, tipo, descripcion) {
  await pedir(db, 'actividades', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ lead_id: leadId, tipo, descripcion: String(descripcion).slice(0, 5000) }),
  }).catch((e) => console.error('actividad', e.message));
}

async function guardarMensaje(db, fila) {
  await pedir(db, 'whatsapp_conversacion', {
    method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fila),
  });
}

async function actualizarLead(db, leadId, cambios) {
  await pedir(db, 'leads?id=eq.' + q(leadId), {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(cambios),
  });
}

// Conversación → mensajes para Claude (cliente = user; agente, Felipe y sistema = assistant).
function armarMensajes(filas) {
  const mensajes = [];
  for (const f of filas) {
    if (f.autor === 'sistema' && f.texto.startsWith(NO_ENTREGADO)) continue; // el cliente nunca lo recibió
    const rol = f.autor === 'cliente' ? 'user' : 'assistant';
    let texto = f.texto;
    if (f.autor === 'felipe') texto = '[Experto del equipo] ' + texto;
    if (f.autor === 'sistema') texto = '[Mensaje automático] ' + texto;
    const ultimo = mensajes[mensajes.length - 1];
    if (ultimo && ultimo.role === rol) ultimo.content += '\n' + texto;
    else mensajes.push({ role: rol, content: texto });
  }
  while (mensajes.length && mensajes[0].role !== 'user') mensajes.shift();
  return mensajes;
}

function contexto(lead, reunion, extra) {
  const ahora = new Date();
  const datos = [
    'Fecha y hora actual en Chile: ' + cal.etiqueta(ahora) + ' (' + cal.fechaLocalIso(ahora) + ').',
    'Datos guardados del cliente:',
    '- Nombre: ' + (lead.nombre || '—'),
    '- Empresa: ' + (lead.empresa || '—'),
    '- Correo: ' + (lead.correo || '—'),
    '- Rubro: ' + (lead.industria || '—'),
    '- Ciudad: ' + (lead.ciudad || '—'),
    '- Teléfono: ' + (lead.telefono || '—'),
    '- Estado comercial: ' + lead.estado,
  ];
  if (reunion) {
    datos.push('Reunión agendada: ' + cal.etiqueta(new Date(reunion.fecha)) + ', ' +
      (reunion.tipo === 'online' ? 'online por Meet ' + (reunion.meet_url || '') : 'presencial en ' + (reunion.lugar || 'Osorno')) +
      (reunion.confirmada ? ' (confirmada).' : ' (sin confirmar).'));
  } else {
    datos.push('No tiene reunión agendada.');
  }
  if (extra) datos.push('', extra);
  return datos.join('\n');
}

// --- Horarios para tocar ------------------------------------------------------------------
const LETRAS = 'ABCDEFGHI';
const OTRAS = 'Ver otras alternativas';

function etiquetaCorta(d) {
  // "Jue 24 dic · 10:00" (máx. 24 caracteres con "A) " delante)
  const p = new Intl.DateTimeFormat('es-CL', {
    timeZone: cal.ZONA, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d).reduce((o, x) => (o[x.type] = x.value, o), {});
  const cap = (t) => (t || '').replace('.', '').replace(/^./, (c) => c.toUpperCase());
  return cap(p.weekday) + ' ' + p.day + ' ' + (p.month || '').replace('.', '') + ' · ' + p.hour + ':' + p.minute;
}

// Arma la oferta de horarios: texto plano (para guardar y como respaldo) y filas de la lista.
function armarOferta(entrada) {
  const inicios = (Array.isArray(entrada.inicios) ? entrada.inicios : []).slice(0, 9)
    .map((x) => new Date(x)).filter((d) => !isNaN(d));
  if (!inicios.length) throw new Error('Sin horarios válidos: usa los valores "inicio" de ver_horarios_disponibles.');
  const intro = String(entrada.introduccion || '').trim();
  const lineas = inicios.map((d, i) => '*' + LETRAS[i] + ')* ' + cal.etiqueta(d).replace(/^./, (c) => c.toUpperCase()));
  const cuerpo = (intro ? intro + '\n\n' : '') + 'Estos son los próximos horarios disponibles:\n' + lineas.join('\n') +
    '\n\nToca *Elegir horario* y marca tu opción, o elige "' + OTRAS + '".';
  const filas = inicios.map((d, i) => ({
    id: 'horario|' + cal.fechaLocalIso(d),
    title: (LETRAS[i] + ') ' + etiquetaCorta(d)).slice(0, 24),
    description: 'Diagnóstico gratuito · 30 min',
  }));
  filas.push({ id: 'otras', title: OTRAS, description: 'Te muestro otros días u horarios' });
  // Lo que queda en la conversación (y lo que se envía si la lista falla).
  const textoPlano = (intro ? intro + '\n\n' : '') + 'Estos son los próximos horarios disponibles:\n' + lineas.join('\n') +
    '\n\n¿Prefieres la opción ' + LETRAS.slice(0, inicios.length).split('').join(', ').replace(/, ([^,]*)$/, ' o $1') +
    ', o quieres ver otras alternativas?';
  return { cuerpo, filas, textoPlano };
}

// --- Ejecución de herramientas ---------------------------------------------------------
async function ejecutar(nombre, entrada, c) {
  const { db, lead, config } = c;
  switch (nombre) {
    case 'ver_horarios_disponibles': {
      if (!cal.configurado()) return 'El calendario aún no está conectado. Pide al cliente 2 o 3 días y rangos horarios que le acomoden y deriva a un experto para que confirme.';
      if (entrada.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(entrada.fecha)) return 'Fecha inválida: usa YYYY-MM-DD.';
      const lista = await cal.horariosLibres({ horario: config.horario, duracionMin: config.duracion_min, fecha: entrada.fecha });
      if (!lista.length) return entrada.fecha ? 'No hay horarios libres ese día.' : 'No hay horarios libres en los próximos 14 días.';
      return JSON.stringify(lista.map((d) => ({ inicio: cal.fechaLocalIso(d), texto: cal.etiqueta(d) })));
    }

    case 'ofrecer_horarios': {
      c.oferta = armarOferta(entrada);
      return 'Horarios enviados al cliente como opciones para tocar. No escribas nada más.';
    }

    case 'agendar_reunion': {
      if (!cal.configurado()) return 'El calendario aún no está conectado: deriva a un experto.';
      const inicio = new Date(entrada.inicio);
      if (isNaN(inicio)) return 'Inicio inválido.';
      if (entrada.modalidad === 'presencial' && !entrada.direccion) return 'Para una reunión presencial necesito la dirección exacta en Osorno.';
      const existente = await proximaReunion(db, lead.id);
      if (existente) return 'El cliente ya tiene una reunión el ' + cal.etiqueta(new Date(existente.fecha)) + '. Si quiere cambiarla, primero usa cancelar_reunion.';
      const correo = entrada.correo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entrada.correo) ? entrada.correo.trim() : null;
      const presencial = entrada.modalidad === 'presencial';
      const r = await agendar(db, { lead, config, inicio, presencial, direccion: entrada.direccion, correo });
      if (r.problema) return r.problema + ' Consulta de nuevo ver_horarios_disponibles.';
      await avisar({
        asunto: 'Reunión agendada por WhatsApp: ' + r.quien,
        titulo: 'La asistente agendó una reunión',
        filas: [['Cliente', r.quien], ['Teléfono', lead.telefono || '—'], ['Cuándo', r.texto], ['Meet', r.meetUrl || '—']].concat(filasMovimientos(r)),
        leadId: lead.id,
      }).catch(() => {});
      return JSON.stringify({ ok: true, cuando: cal.etiqueta(inicio), modalidad: entrada.modalidad, link_meet: r.meetUrl, direccion: presencial ? entrada.direccion : null, invitacion_enviada_a: correo });
    }

    case 'cancelar_reunion': {
      const r = await proximaReunion(db, lead.id);
      if (!r) return 'El cliente no tiene reuniones agendadas.';
      if (r.google_event_id && cal.configurado()) await cal.cancelarEvento(r.google_event_id);
      await pedir(db, 'reuniones?id=eq.' + q(r.id), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estado: 'cancelada', resultado: 'Cancelada: ' + entrada.motivo }),
      });
      if (lead.estado === 'reunion_agendada') {
        await actualizarLead(db, lead.id, { estado: 'contactado' });
        lead.estado = 'contactado';
      }
      const cuando = cal.etiqueta(new Date(r.fecha));
      await actividad(db, lead.id, 'reunion', 'Reunión del ' + cuando + ' cancelada por el cliente: ' + entrada.motivo);
      await avisar({
        asunto: 'Reunión cancelada por WhatsApp: ' + lead.nombre,
        titulo: 'El cliente canceló la reunión',
        filas: [['Cliente', lead.nombre], ['Era el', cuando], ['Motivo', entrada.motivo]],
        leadId: lead.id,
      }).catch(() => {});
      return 'Reunión del ' + cuando + ' cancelada.';
    }

    case 'confirmar_asistencia': {
      const r = await proximaReunion(db, lead.id);
      if (!r) return 'El cliente no tiene reuniones agendadas.';
      await pedir(db, 'reuniones?id=eq.' + q(r.id), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ confirmada: true }) });
      await actividad(db, lead.id, 'reunion', 'El cliente confirmó su asistencia a la reunión del ' + cal.etiqueta(new Date(r.fecha)));
      return 'Asistencia confirmada para el ' + cal.etiqueta(new Date(r.fecha)) + '.';
    }

    case 'guardar_datos_cliente': {
      const cambios = {};
      const largo = { nombre: 120, empresa: 160, industria: 80, ciudad: 80, comuna: 80 };
      for (const k of Object.keys(largo)) if (entrada[k]) cambios[k] = String(entrada[k]).trim().slice(0, largo[k]);
      if (entrada.correo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entrada.correo)) cambios.correo = entrada.correo.trim();
      if (entrada.tamano_empresa) cambios.tamano_empresa = entrada.tamano_empresa;
      if (Object.keys(cambios).length) {
        await actualizarLead(db, lead.id, cambios);
        Object.assign(lead, cambios);
      }
      if (entrada.necesidad) await actividad(db, lead.id, 'nota', 'Necesidad (según la asistente): ' + entrada.necesidad);
      return 'Datos guardados.';
    }

    case 'derivar_a_experto': {
      c.derivado = true;
      await actualizarLead(db, lead.id, { agente_activo: false, agente_motivo: entrada.motivo.slice(0, 500) });
      await actividad(db, lead.id, 'sistema', 'La asistente derivó la conversación a Felipe: ' + entrada.motivo);
      await avisar({
        asunto: 'Te derivaron un cliente de WhatsApp: ' + lead.nombre,
        titulo: 'La asistente te pasó esta conversación',
        filas: [['Cliente', lead.nombre + (lead.empresa ? ' (' + lead.empresa + ')' : '')], ['Teléfono', lead.telefono || '—'],
          ['Motivo', entrada.motivo], ['Resumen', entrada.resumen]],
        leadId: lead.id,
      }).catch(() => {});
      return 'Derivado. Despídete diciendo que uno de nuestros expertos le escribirá personalmente a la brevedad y no sigas la conversación.';
    }

    default:
      return 'Herramienta desconocida.';
  }
}

// --- Conversación con Claude ----------------------------------------------------------------
// Bucle de herramientas. ejecutarHerramienta(nombre, entrada) devuelve el texto del resultado.
// Devuelve { respuesta, herramientas: [{nombre, entrada, salida}], costo }.
async function conversar({ db, config, lead, reunion, mensajes, ejecutarHerramienta, leadId, extra }) {
  const client = new Anthropic();
  const modelo = config.modelo;
  const herramientas = [];
  let respuesta = '';
  let total = 0;
  // El system se arma una sola vez: si cambia entre vueltas (hora, datos del cliente recién
  // guardados), la API rechaza los bloques de razonamiento de la vuelta anterior.
  const sistema = [
    { type: 'text', text: INSTRUCCIONES, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: contexto(lead, reunion, extra) },
  ];

  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const r = await client.beta.messages.create({
      model: modelo,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: sistema,
      tools: HERRAMIENTAS,
      messages: mensajes,
    });

    const u = r.usage || {};
    const c$ = costo(modelo, u);
    total += c$;
    await pedir(db, 'agente_uso', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        lead_id: leadId || null, modelo: r.model || modelo,
        input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0,
        cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0,
        costo_usd: c$.toFixed(5),
      }),
    }).catch((e) => console.error('agente_uso', e.message));

    const texto = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (r.stop_reason === 'refusal') break;
    if (r.stop_reason !== 'tool_use') {
      respuesta = texto;
      break;
    }

    mensajes.push({ role: 'assistant', content: r.content });
    const resultados = [];
    for (const b of r.content) {
      if (b.type !== 'tool_use') continue;
      let salida;
      let error = false;
      try {
        salida = await ejecutarHerramienta(b.name, b.input || {});
      } catch (err) {
        console.error('Herramienta ' + b.name, err);
        salida = 'Error al ejecutar ' + b.name + ': ' + err.message.slice(0, 300);
        error = true;
      }
      herramientas.push({ nombre: b.name, entrada: b.input || {}, salida: String(salida).slice(0, 1500), error });
      resultados.push({ type: 'tool_result', tool_use_id: b.id, content: String(salida), is_error: error });
    }
    mensajes.push({ role: 'user', content: resultados });
    // ofrecer_horarios ya es la respuesta: no se vuelve a llamar a Claude (ahorra una vuelta).
    if (herramientas.some((h) => h.nombre === 'ofrecer_horarios' && !h.error)) break;
  }
  return { respuesta, herramientas, costo: total };
}

// --- Bucle principal --------------------------------------------------------------------
// Devuelve true si el agente se hizo cargo (respondió o decidió no responder);
// false si no está disponible (sin llave, apagado o pausado en este lead).
// opciones.saludoEnviado: ya salió el saludo fijo; la IA solo agrega algo si el cliente preguntó algo concreto.
// opciones.tiempos: objeto donde se anotan los segundos de cada paso (para medir, sin datos personales).
async function responder(db, leadId, waId, opciones) {
  const op = opciones || {};
  const tiempos = op.tiempos || {};
  const t0 = Date.now();
  const marca = (k, desde) => { tiempos[k] = Math.round((Date.now() - desde) / 100) / 10; return Date.now(); };
  if (!process.env.ANTHROPIC_API_KEY) return false;
  const config = await configuracion(db);
  if (!config || !config.activo) return false;
  const lead = (await pedir(db, 'leads?select=*&id=eq.' + q(leadId)))[0];
  if (!lead || !lead.agente_activo) return false;

  // Tope de gasto mensual.
  const gasto = await gastoMes(db);
  if (gasto >= Number(config.tope_mensual_usd)) {
    await pedir(db, 'agente_config?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ activo: false }) });
    await avisar({
      asunto: 'Asistente de WhatsApp apagada: se alcanzó el tope de gasto',
      titulo: 'La asistente se apagó sola',
      filas: [['Gasto del mes', 'US$ ' + gasto.toFixed(2)], ['Tope', 'US$ ' + Number(config.tope_mensual_usd).toFixed(2)],
        ['Qué hacer', 'Responde tú desde el panel, o sube el tope y vuelve a encenderla en el panel.']],
      leadId,
    }).catch(() => {});
    return false;
  }

  const filas = await pedir(db, 'whatsapp_conversacion?select=autor,texto,created_at&lead_id=eq.' + q(leadId) +
    '&order=created_at.desc&limit=' + HISTORIAL);
  const mensajes = armarMensajes(filas.reverse());
  let extra = null;
  if (op.saludoEnviado && mensajes.length && mensajes[mensajes.length - 1].role === 'assistant') {
    // El saludo fijo quedó como último mensaje: se quita de esta llamada y se le cuenta a la IA.
    mensajes.pop();
    extra = 'IMPORTANTE: ya se le envió automáticamente al cliente este saludo tuyo: "' + SALUDO + '". ' +
      'No te presentes ni saludes de nuevo. Si su mensaje solo saluda, dice que quiere agendar o no pregunta nada concreto, ' +
      'responde exactamente NADA (el saludo ya le pidió su nombre). Si hizo una pregunta concreta, respóndela en 1 o 2 líneas ' +
      'y termina pidiéndole con amabilidad su nombre.';
  }
  if (!mensajes.length || mensajes[mensajes.length - 1].role !== 'user') return true; // nada nuevo que responder

  const reunion = await proximaReunion(db, leadId);
  let t = marca('contexto_s', t0);
  const c = { db, lead, config, derivado: false };
  let { respuesta } = await conversar({ db, config, lead, reunion, mensajes, ejecutarHerramienta: (n, e) => ejecutar(n, e, c), leadId, extra });
  t = marca('ia_s', t);
  if (op.saludoEnviado && !c.oferta && !c.derivado && (!respuesta || /^\W*nada\W*$/i.test(respuesta.trim()))) {
    tiempos.ia_sin_mensaje = true;
    return true; // el saludo fijo bastó
  }

  if (c.oferta) {
    // Horarios como lista para tocar; si WhatsApp la rechaza, se envían como texto.
    let wamid;
    try {
      wamid = await enviarLista(waId, { cuerpo: c.oferta.cuerpo, boton: 'Elegir horario', seccion: 'Horarios disponibles', filas: c.oferta.filas });
    } catch (err) {
      console.error('Lista de horarios', err.message);
      wamid = await enviarTexto(waId, c.oferta.textoPlano);
    }
    marca('envio_s', t);
    await guardarMensaje(db, { lead_id: leadId, direccion: 'saliente', autor: 'agente', texto: c.oferta.textoPlano.slice(0, 5000), wamid });
    if (lead.estado === 'nuevo') await actualizarLead(db, leadId, { estado: 'contactado' }).catch(() => {});
    return true;
  }

  if (!respuesta) {
    // Sin respuesta útil: se deriva para que nadie quede sin atender.
    if (!c.derivado) {
      await ejecutar('derivar_a_experto', { motivo: 'La asistente no logró generar una respuesta', resumen: 'Revisa la conversación en el panel.' }, c).catch(() => {});
    }
    respuesta = '¡Gracias por tu mensaje! Uno de nuestros expertos te escribirá personalmente a la brevedad.';
  }

  const wamid = await enviarTexto(waId, respuesta);
  marca('envio_s', t);
  await guardarMensaje(db, { lead_id: leadId, direccion: 'saliente', autor: 'agente', texto: respuesta.slice(0, 5000), wamid });
  if (lead.estado === 'nuevo') await actualizarLead(db, leadId, { estado: 'contactado' }).catch(() => {});
  return true;
}

// --- Simulación (panel) ------------------------------------------------------------------
// Prueba la asistente sin WhatsApp: consulta el calendario real (solo lectura) pero no agenda,
// no cancela, no guarda datos ni envía correos. Funciona aunque la asistente esté apagada.
async function simular(db, historial) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('Falta ANTHROPIC_API_KEY');
  const config = await configuracion(db);
  const mensajes = armarMensajes(historial);
  if (!mensajes.length || mensajes[mensajes.length - 1].role !== 'user') throw new Error('El último mensaje debe ser del cliente.');
  const lead = { nombre: 'Cliente de prueba', estado: 'nuevo' };
  let oferta = null;
  const sim = async (nombre, entrada) => {
    switch (nombre) {
      case 'ofrecer_horarios':
        oferta = armarOferta(entrada);
        return 'Horarios enviados al cliente como opciones para tocar. No escribas nada más.';
      case 'ver_horarios_disponibles':
        return ejecutar(nombre, entrada, { db, lead, config });
      case 'agendar_reunion':
        return 'Reunión agendada (SIMULACIÓN, no se creó en el calendario) para ' + entrada.inicio +
          '. Link de Meet: https://meet.google.com/simulacion-de-prueba';
      case 'cancelar_reunion':
        return 'Reunión cancelada (SIMULACIÓN).';
      case 'confirmar_asistencia':
        return 'Asistencia confirmada (SIMULACIÓN).';
      case 'guardar_datos_cliente':
        return 'Datos guardados (SIMULACIÓN).';
      case 'derivar_a_experto':
        return 'Derivado (SIMULACIÓN, no se envió correo). Despídete diciendo que uno de nuestros expertos le escribirá personalmente y no sigas la conversación.';
      default:
        return 'Herramienta desconocida.';
    }
  };
  const r = await conversar({ db, config, lead, reunion: null, mensajes, ejecutarHerramienta: sim, leadId: null });
  if (oferta) {
    return { respuesta: oferta.cuerpo, opciones: oferta.filas.map((f) => f.title), herramientas: r.herramientas, costo: r.costo, modelo: config.modelo };
  }
  return { respuesta: r.respuesta || '(la asistente no generó respuesta)', herramientas: r.herramientas, costo: r.costo, modelo: config.modelo };
}

module.exports = { responder, disponible, soloSaluda, SALUDO, guardarMensaje, simular, armarMensajes, armarOferta, HERRAMIENTAS, costo };
