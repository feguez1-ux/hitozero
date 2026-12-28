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
  // Paso "¿Qué necesita resolver?": los servicios agrupados por lo que busca el cliente. parte: lo que se elige al activarla.
  var NECESIDADES = [
    { id: 'clientes', nombre: 'Ordenar clientes y ventas', texto: 'Saber quién es cada cliente, en qué va y qué sigue.', servicios: ['crm-propio', 'crm-comercial', 'planilla-google', 'avisos-tareas', 'tablero', 'cotizaciones-online', 'clientes-cobros', 'carga-datos'], parte: ['crm-propio', 'avisos-tareas'] },
    { id: 'whatsapp', nombre: 'Responder por WhatsApp', texto: 'Atender a toda hora y agendar reuniones sin intervención.', servicios: ['whatsapp-numero', 'agente-whatsapp', 'agenda', 'recordatorios', 'asistente-manuales'], parte: ['whatsapp-numero', 'agente-whatsapp', 'agenda', 'recordatorios'] },
    { id: 'tienda', nombre: 'Vender por internet', texto: 'Una tienda propia con carro y pago en línea.', servicios: ['tienda-online', 'pago-en-linea', 'productos-admin', 'traslado-tienda', 'canal-empresas'], parte: ['tienda-online', 'pago-en-linea', 'productos-admin'] },
    { id: 'bodega', nombre: 'Controlar bodega y despachos', texto: 'Saber cuánto hay, qué falta y dónde va cada pedido.', servicios: ['stock-bodegas', 'pedidos-despacho', 'compras-proveedores'], parte: ['stock-bodegas', 'pedidos-despacho'] },
    { id: 'marketing', nombre: 'Atraer más clientes', texto: 'Publicar en redes con una línea clara y constante.', servicios: ['estrategia-grafica', 'contenido-12', 'perfiles-redes', 'conexion-redes', 'agente-marketing', 'campanas'], parte: ['estrategia-grafica', 'contenido-12'] },
    { id: 'web', nombre: 'Tener una página web', texto: 'Que encuentren a la empresa y sepan qué hace.', servicios: ['web-una-pagina', 'web-corporativa', 'dominio-correo'], parte: ['web-una-pagina'] },
    { id: 'equipo', nombre: 'Que lo use todo el equipo', texto: 'Cada persona entra con su cuenta y ve solo lo suyo.', servicios: ['usuarios-permisos', 'taller-ia'], parte: ['usuarios-permisos'] }
  ];
  // La puesta en marcha acompaña a todo lo que funciona sobre la base técnica.
  var PUESTA_EN_MARCHA = ['levantamiento', 'base-tecnica', 'capacitacion'];
  raiz.CotizadorCatalogo = { grupos: GRUPOS, partidas: PARTIDAS, necesidades: NECESIDADES, puestaEnMarcha: PUESTA_EN_MARCHA };
})(window);
