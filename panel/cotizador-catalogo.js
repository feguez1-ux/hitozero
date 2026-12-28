// Cotizador: grupos de servicios y combinaciones para partir.
// Este archivo se puede abrir sin iniciar sesión: aquí no van precios, costos ni notas internas.
// Los servicios y planes están en la tabla cotizador_items (migración 0028), que solo leen los administradores.
//
// cotizador_items.datos de un servicio:
//   grupo, nombre, resumen, incluye[], sirve, depende, aparte     lo que se le puede explicar al cliente
//   inicial, mensual   pesos netos; con "unidad", el inicial es por unidad y se elige la cantidad
//   desde              true: el valor es un punto de partida
//   dias, horas        plazo propio en días hábiles y horas de trabajo (ver calcular en cotizador-calculo.js)
//   tareas[]           { id, nombre, fase, horas, valor, fija, extra, quita, deja }. Las que no son "extra" suman el inicial.
//                      fija: indispensable. extra: parte sin marcar y suma al precio. En una propuesta, "puesta" guarda si se marcó.
//                      quita / deja: línea de "incluye" que sale, o se cambia por otra, al desmarcarla
//   requiere[]         servicios que necesita; "crm" se cumple con cualquiera de esas alternativas
//   opcionDe           alternativas entre las que se elige una sola
//   nota, bloqueado, mercado, piso_inicial, piso_mensual, costo_inicial, costo_mensual   solo para Felipe
// De un plan: nombre, resumen, incluye[], mensual, cubre[] (servicios cuyo mensual ya viene en él), piso y costo.
(function (raiz) {
  'use strict';

  var GRUPOS = [
    { id: 'base', nombre: 'Base técnica', texto: 'De aquí parte todo proyecto. Es lo que sostiene al resto, como los cimientos de una casa.' },
    { id: 'crm', nombre: 'CRM: orden de clientes y ventas', texto: 'Un CRM es la lista ordenada de tus clientes: quién es, en qué va y qué sigue. Se elige una de las tres alternativas y después se le suman funciones.' },
    { id: 'whatsapp', nombre: 'WhatsApp', texto: 'Para responder rápido y no perder a quien escribe fuera de horario.' },
    { id: 'digital', nombre: 'Presencia digital', texto: 'Lo que un cliente encuentra cuando busca a la empresa.' },
    { id: 'marketing', nombre: 'Marketing y contenido', texto: 'Para que lleguen clientes nuevos de forma constante.' },
    { id: 'medida', nombre: 'A la medida', texto: 'Lo que es propio de cada empresa. El valor se ajusta después de revisar el caso.' }
  ];

  // Combinaciones para no partir de una hoja en blanco.
  var PARTIDAS = [
    { id: 'base', nombre: 'Base recomendada', texto: 'Orden de clientes y ventas', servicios: ['levantamiento', 'base-tecnica', 'capacitacion', 'crm-propio', 'avisos-tareas'] },
    { id: 'ventas', nombre: 'Vender por WhatsApp', texto: 'Base, agente, agenda y cobros', servicios: ['levantamiento', 'base-tecnica', 'capacitacion', 'crm-propio', 'avisos-tareas', 'cotizaciones-online', 'clientes-cobros', 'whatsapp-numero', 'agente-whatsapp', 'agenda', 'recordatorios'] },
    { id: 'redes', nombre: 'Crecer en redes', texto: 'Web, perfiles y contenido', servicios: ['web-una-pagina', 'perfiles-redes', 'estrategia-grafica', 'contenido-12'] },
    { id: 'completo', nombre: 'Completo', texto: 'Ventas, WhatsApp y marketing', servicios: ['levantamiento', 'base-tecnica', 'capacitacion', 'crm-propio', 'avisos-tareas', 'cotizaciones-online', 'clientes-cobros', 'whatsapp-numero', 'agente-whatsapp', 'agenda', 'recordatorios', 'web-una-pagina', 'perfiles-redes', 'conexion-redes', 'estrategia-grafica', 'agente-marketing', 'contenido-12'] }
  ];
  // Temas: lo que ve el cliente. Cada tema suma los subtemas marcados de sus servicios. parte: lo que se elige al activarlo.
  var TEMAS = [
    { id: 'base', nombre: 'Base del sistema', texto: 'Diseño de la solución, alojamiento seguro, usuarios y capacitación.', servicios: ['levantamiento', 'base-tecnica', 'usuarios-permisos', 'capacitacion'], parte: [] },
    { id: 'crm', nombre: 'CRM y ventas', texto: 'Quién es cada cliente, en qué va y qué sigue.', servicios: ['crm-propio', 'crm-comercial', 'planilla-google', 'avisos-tareas', 'tablero', 'carga-datos'], parte: ['crm-propio', 'avisos-tareas'] },
    { id: 'whatsapp', nombre: 'Agente de WhatsApp', texto: 'Atiende a toda hora, registra al cliente y agenda reuniones.', servicios: ['whatsapp-numero', 'agente-whatsapp', 'agenda', 'recordatorios'], parte: ['whatsapp-numero', 'agente-whatsapp', 'agenda', 'recordatorios'] },
    { id: 'manuales', nombre: 'Asistente que conoce los manuales', texto: 'Resuelve dudas técnicas e indica de qué documento sacó la respuesta.', servicios: ['asistente-manuales'], parte: ['asistente-manuales'] },
    { id: 'correos', nombre: 'Correos y plantillas', texto: 'Correos con la marca de la empresa, enviados desde el sistema.', servicios: ['correos-plantillas', 'dominio-correo'], parte: ['correos-plantillas'] },
    { id: 'cobros', nombre: 'Cotizaciones, contratos y cobros', texto: 'Desde la cotización hasta el pago, con su estado.', servicios: ['cotizaciones-online', 'contratos-firma', 'clientes-cobros'], parte: ['cotizaciones-online', 'clientes-cobros'] },
    { id: 'tienda', nombre: 'Tienda en línea', texto: 'Catálogo, carro y pago en línea, con precios para cada tipo de cliente.', servicios: ['tienda-online', 'pago-en-linea', 'productos-admin', 'canal-empresas', 'traslado-tienda'], parte: ['tienda-online', 'pago-en-linea', 'productos-admin'] },
    { id: 'operacion', nombre: 'Stock, despacho y compras', texto: 'Cuánto hay, qué falta y dónde va cada pedido.', servicios: ['stock-bodegas', 'pedidos-despacho', 'compras-proveedores'], parte: ['stock-bodegas', 'pedidos-despacho'] },
    { id: 'web', nombre: 'Página web', texto: 'Que encuentren a la empresa y sepan qué hace.', servicios: ['web-una-pagina', 'web-corporativa'], parte: ['web-una-pagina'] },
    { id: 'marketing', nombre: 'Marketing y redes', texto: 'Publicar con una línea clara y constante.', servicios: ['estrategia-grafica', 'contenido-12', 'perfiles-redes', 'conexion-redes', 'agente-marketing', 'reel', 'campanas'], parte: ['estrategia-grafica', 'contenido-12'] },
    { id: 'medida', nombre: 'A la medida', texto: 'Conexiones con otros sistemas y funciones propias de la empresa.', servicios: ['integracion', 'funcion-modulo', 'funcion-hora', 'taller-ia'], parte: [] }
  ];
  // Subtema es la tarea que el cliente reconoce como una función. Las demás (definir, diseñar, probar) se suman en una sola línea.
  var TODAS_A_LA_VISTA = ['levantamiento', 'base-tecnica', 'capacitacion', 'estrategia-grafica', 'taller-ia', 'reel', 'perfiles-redes', 'funcion-hora', 'campanas'];
  function esSubtema(s, t) { return t.fase === 'desarrollo' || TODAS_A_LA_VISTA.indexOf(s.id) >= 0 || (s.id === 'whatsapp-numero' && (t.id === 't1' || t.id === 't2')); }
  // Servicios de cada tema. Los que no están en ninguno, como los que crea Felipe, van en "A la medida".
  function porTema(servicios) {
    var usados = TEMAS.reduce(function (t, x) { return t.concat(x.servicios); }, []);
    return TEMAS.map(function (x) {
      return { tema: x, servicios: x.servicios.map(function (id) { return servicios.find(function (s) { return s.id === id; }); }).filter(Boolean)
        .concat(x.id === 'medida' ? servicios.filter(function (s) { return usados.indexOf(s.id) < 0; }) : []) };
    }).filter(function (x) { return x.servicios.length; });
  }
  // La puesta en marcha acompaña a todo lo que funciona sobre la base técnica.
  var PUESTA_EN_MARCHA = ['levantamiento', 'base-tecnica', 'capacitacion'];
  raiz.CotizadorCatalogo = { grupos: GRUPOS, partidas: PARTIDAS, porTema: porTema, esSubtema: esSubtema, puestaEnMarcha: PUESTA_EN_MARCHA };
})(window);
