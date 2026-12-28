// Lector de maquetas y pilotos: revisa los textos de un archivo y dice qué partes tiene, qué integra y qué falta preguntar.
// Trabaja con reglas dentro del navegador: no ejecuta el archivo, no lo envía a ninguna parte y no usa inteligencia artificial.
// Este archivo se puede abrir sin iniciar sesión: aquí no van precios ni datos de clientes.
//
// PARTES: senales son pistas distintas; una parte aparece cuando el archivo muestra al menos "min" de ellas (2 si no se indica).
//   cara       publico: lo ve el cliente final. equipo: lo usa la empresa por dentro.
//   servicios  ids de cotizador_items. despues: se propone para más adelante, no en el valor inicial.
//   sin        no cuenta si también apareció alguna de esas partes
(function (raiz) {
  'use strict';

  var PARTES = [
    { id: 'tienda', cara: 'publico', nombre: 'Tienda y catálogo', texto: 'Productos ordenados por categoría, con búsqueda, ficha y precio.', min: 4, servicios: ['tienda-online'],
      senales: [/\bcatalogo\b/, /(agregar|anadir|sumar|agregado) al carr(o|ito)/, /\bcategorias?\b/, /\bfiltr(ar|os?)\b/, /\bsku\b/, /ficha tecnica/, /\bagotado|sin stock|en stock|con stock\b/, /productos relacionados|se instala con|tambien te puede/, /tu carr(o|ito)|ver carr(o|ito)|carr(o|ito) (de compras|vacio)/] },
    { id: 'pago', cara: 'publico', nombre: 'Pago en línea', texto: 'El cliente paga con tarjeta o transferencia y la compra queda registrada.', servicios: ['pago-en-linea'],
      senales: [/webpay|transbank|mercado ?pago|\bflow\b|khipu|stripe|paypal/, /\b(ir a pagar|pagar (ahora|con|\$)|finalizar compra|checkout|confirmar (compra|pago))/, /tarjeta de (credito|debito)|debito o credito|credito o debito/, /pago (aprobado|rechazado|confirmado|recibido|seguro)/, /pago por transferencia|datos de transferencia/] },
    { id: 'seguimiento', cara: 'publico', nombre: 'Seguimiento del pedido', texto: 'El cliente ve en qué va su compra sin tener que llamar.', servicios: ['pedidos-despacho'],
      senales: [/segui(r|miento)( de)?( tu| mi| el| del)? (pedido|compra|despacho|envio)/, /(numero|n°|estado) (de|del) (tu )?pedido/, /pedido (recibido|en camino|entregado|en preparacion|despachado)/, /donde (va|esta) (tu|mi) (pedido|compra)/] },
    { id: 'cotizar', cara: 'publico', nombre: 'Cotizaciones en línea', texto: 'El cliente pide o recibe una cotización formal y la acepta en línea.', servicios: ['cotizaciones-online'],
      senales: [/(pedir|pide|solicita|solicitar|generar|descargar|enviar|recibir) (tu |una |la )?cotizacion/, /cotizacion (formal|enviada|aceptada|n°|numero|lista)/, /valid(a|ez).{0,25}\bdias\b/, /acepta(r)? (la )?cotizacion/] },
    { id: 'canal', cara: 'publico', nombre: 'Canal para empresas', texto: 'Cada empresa o instalador entra con su cuenta y ve su propio precio.', servicios: ['canal-empresas'],
      senales: [/\b(instaladores?|distribuidores|mayoristas?|revendedores|integradores)\b/, /precio (de )?(instalador|mayorista|distribuidor|empresa|especial|preferente|canal)/, /(solicita|pide|crea|abre).{0,15}cuenta.{0,25}(empresa|instalador|mayorista|distribuidor)?/, /(inscrib|registr)\w* (tu |un |el )?proyecto/] },
    { id: 'manuales', cara: 'publico', nombre: 'Asistente que responde con los manuales', texto: 'Resuelve dudas técnicas a toda hora e indica de qué documento lo sacó.', min: 3, servicios: ['asistente-manuales'],
      senales: [/\basistente\b/, /\bmanual(es)?\b/, /(pag\.|pagina) ?\d+/, /\bfuentes?:|segun (el|la) (manual|ficha)|hoja de datos|datasheet/, /inteligencia artificial|\bcon ia\b|\bpor ia\b|\bla ia\b/, /preguntale|pregunta(me)? (lo que|por)|en que te ayudo|hazme una pregunta/] },
    { id: 'reserva', cara: 'publico', nombre: 'Reserva de horas', texto: 'El cliente elige día y hora según la disponibilidad real.', servicios: ['agenda'],
      senales: [/(agenda|agendar|reserva|reservar|pide|toma) (tu |una |mi |la )?(hora|cita|reunion|visita|llamada)/, /(horas?|horarios?) disponibles?/, /(hora|cita|reunion|visita|reserva) (confirmada|agendada)/, /elige (un |el )?(dia|horario|hora)/] },
    { id: 'web', cara: 'publico', nombre: 'Página web de la empresa', texto: 'Presenta a la empresa, sus servicios y cómo contactarla.', servicios: ['web-corporativa'], sin: ['tienda'],
      senales: [/\b(quienes somos|sobre nosotros|nuestra empresa|nuestra historia)\b/, /\bnuestros (servicios|clientes|proyectos)\b/, /\b(contactanos|escribenos|hablemos|contacto)\b/, /\b(testimonios|preguntas frecuentes|casos de exito)\b/] },

    { id: 'resumen', cara: 'equipo', nombre: 'Resumen con indicadores', texto: 'Los números del negocio en una sola pantalla.', servicios: ['tablero'],
      senales: [/\b(dashboard|indicadores|kpi)\b/, /ventas (de hoy|del dia|del mes|de la semana|de los ultimos|por (mes|dia|canal))/, /(vs|versus|respecto|sobre) (el |la |al )?(mes|semana|ayer|periodo)/, /ticket promedio|de donde llegan los clientes|tasa de cierre|meta del mes|tasa de conversion/, /necesita(n)? (tu )?atencion|por resolver hoy|lo urgente/] },
    { id: 'crm', cara: 'equipo', nombre: 'Clientes y oportunidades', texto: 'Cada cliente y negocio con su estado y lo que sigue.', min: 3, servicios: ['crm-propio'],
      senales: [/\boportunidad(es)?\b/, /\b(embudo|pipeline|crm)\b/, /\b(leads?|prospectos?)\b/, /\b(negociacion|propuesta enviada|ganad[oa]s?|perdid[oa]s?)\b/, /ficha del cliente|historial del cliente|proximo paso|nuevo cliente/] },
    { id: 'despacho', cara: 'equipo', nombre: 'Ventas y despacho', texto: 'Cada pedido avanza por etapas hasta la entrega.', min: 3, servicios: ['pedidos-despacho'],
      senales: [/\bdespachos?\b/, /(por|en) prepara(r|cion)|preparando/, /(numero|n°) de guia|\bguia\b/, /list[oa]s? para (retir|despach)/, /retiro en (tienda|bodega|sucursal|local)/, /starken|chilexpress|blue ?express|correos de chile|transportista/] },
    { id: 'stock', cara: 'equipo', nombre: 'Control de stock', texto: 'Cuánto hay, dónde está y qué falta reponer.', servicios: ['stock-bodegas'],
      senales: [/stock (minimo|critico|bajo|por bodega|actual)|bajo (el )?minimo/, /\b(reponer|reposicion|quiebre de stock)\b/, /movimientos? de (stock|inventario|bodega)|ajust(e|ar) (de )?(stock|inventario)|entrada de stock/, /\bbodegas?\b/, /\binventario\b/, /unidades en camino|llegan? el/] },
    { id: 'compras', cara: 'equipo', nombre: 'Compras a proveedores', texto: 'Órdenes de compra que suman al stock cuando llegan.', servicios: ['compras-proveedores'],
      senales: [/\bproveedor(es)?\b/, /ord(en|enes) de compra/, /marcar (como )?recibid[oa]|recibir (la )?(orden|compra|mercaderia)/, /compras a proveedores|nueva compra/] },
    { id: 'productos', cara: 'equipo', nombre: 'Administrador de productos', texto: 'El equipo cambia precios, fotos y textos sin ayuda técnica.', servicios: ['productos-admin'],
      senales: [/(nuevo|agregar|editar|crear|guardar) (un |el )?producto/, /(arrastra|sube|subir|agregar|cambiar).{0,20}(fotos?|imagen|imagenes)/, /(cambiar|editar|actualizar) (el )?precio/, /descripcion (propuesta|con ia|del producto)|foto principal/] },
    { id: 'whatsapp', cara: 'equipo', nombre: 'WhatsApp con agente', texto: 'Responde a toda hora y una persona puede tomar la conversación.', min: 3, servicios: ['whatsapp-numero', 'agente-whatsapp'],
      senales: [/\bwhatsapp\b/, /\bconversacion(es)?\b/, /tomar (la |el |esta )?(conversacion|control|chat)|(derivar|pasar|traspas\w+) a (una persona|un ejecutivo|alguien)/, /\b(asistente|agente|chatbot|bot)\b/, /(responde|atiende|contesta) (sola|solo|a toda hora|automatic)|24\/7|24 horas/] },
    { id: 'reuniones', cara: 'equipo', nombre: 'Agenda y recordatorios', texto: 'Reuniones en el calendario, con aviso antes de cada una.', min: 3, servicios: ['agenda', 'recordatorios'],
      senales: [/\breuniones\b/, /google (calendar|meet)|\bmeet\b|calendario|\bzoom\b/, /\brecordatorios?\b/, /(agendar|nueva|proxima) reunion/, /resumen de la reunion|acuerdos de la reunion|\bminuta\b/] },
    { id: 'avisos', cara: 'equipo', nombre: 'Avisos y tareas', texto: 'El sistema recuerda lo que hay que hacer.', servicios: ['avisos-tareas'],
      senales: [/\b(tareas? (pendientes?|de hoy|vencidas?)|pendientes de hoy)\b/, /avis(o|a|ar|os) (automatic\w+|al equipo|por correo|cuando)/, /\b(alertas|notificaciones)\b/, /te avisamos|avisame/] },
    { id: 'cobros', cara: 'equipo', nombre: 'Clientes, proyectos y cobros', texto: 'Qué se entregó, qué se pagó y qué falta cobrar.', servicios: ['clientes-cobros'],
      senales: [/\b(cobranza|cobros?|por cobrar)\b/, /\b(abonos?|cuotas?|saldo pendiente)\b/, /(factura|pago|cuota)s? (vencid|pendiente)\w*/, /avance del proyecto|proyectos? (en curso|activos?)/] },
    { id: 'usuarios', cara: 'equipo', nombre: 'Usuarios y permisos', texto: 'Cada persona ve solo lo que necesita para su trabajo.', servicios: ['usuarios-permisos'],
      senales: [/usuarios y (accesos|permisos|roles)|gestion de usuarios/, /(nuevo|agregar|invitar|crear|quitar) (un )?usuario/, /\b(roles?|permisos?)\b/, /(entrar|ingresar|acceso) como|codigo (en|de) (el |tu )?(celular|verificacion)|doble factor/, /\b(gerencia|administrador|vendedor|bodeguero)\b/] },
    { id: 'gestion', cara: 'equipo', nombre: 'Conexión con otro sistema', texto: 'Comparte datos con el sistema que la empresa ya usa, sin digitarlos dos veces.', min: 1, servicios: ['integracion'],
      senales: [/(boletas?|facturas?) electronicas?|(^|[^\w-])sii\b/, /\b(bsale|defontana|softland|nubox|laudus|sap|erp)\b/] },
    { id: 'marketing', cara: 'equipo', nombre: 'Marketing y publicaciones', texto: 'Propone piezas, la empresa las aprueba y se publican en la fecha elegida.', min: 3, despues: true, servicios: ['conexion-redes', 'agente-marketing'],
      senales: [/\b(instagram|facebook|linkedin|tiktok)\b/, /\bmarketing\b/, /(programar|aprobar|publicar|programada|publicada).{0,25}(publicacion|pieza|post|instagram|redes)|(publicacion|pieza|post)(es|s)? (programad|aprobad|publicad)\w+/, /\b(carrusel|reels?|historia|calendario de contenido)\b/, /\b(piezas?|contenidos?)\b/] },
    { id: 'campanas', cara: 'equipo', nombre: 'Campañas pagadas', texto: 'Anuncios con presupuesto y resultados.', despues: true, servicios: ['campanas'],
      senales: [/(meta|google|facebook|instagram) ads|anuncios? pagad\w+|campanas? pagad\w+/, /presupuesto diario|costo por (lead|clic|resultado)|\bcpc\b|\broas\b/] },
    { id: 'firma', cara: 'equipo', nombre: 'Contratos con firma', texto: 'El contrato se envía, se firma y queda guardado.', despues: true, servicios: ['contratos-firma'],
      senales: [/firma (electronica|digital)|firmar (el )?contrato/, /contrato (firmado|enviado|por firmar)/] }
  ];

  // con: también aparece si está alguna de esas partes. pide: servicios que la usan; sin ellos no se le muestra al cliente.
  var INTEGRA = [
    { nombre: 'Webpay de Transbank', senal: /webpay|transbank/, para: 'Cobrar con tarjeta.', necesita: 'La afiliación a nombre de la empresa. La comisión se paga aparte.', pide: ['pago-en-linea'] },
    { nombre: 'Mercado Pago', senal: /mercado ?pago/, para: 'Cobrar en línea.', necesita: 'Una cuenta a nombre de la empresa. La comisión se paga aparte.', pide: ['pago-en-linea'] },
    { nombre: 'WhatsApp', senal: /\bwhatsapp\b/, para: 'Conversar con los clientes desde el número de la empresa.', necesita: 'Un número dedicado y una cuenta en Meta.', pide: ['whatsapp-numero'] },
    { nombre: 'Inteligencia artificial', senal: /inteligencia artificial|\bcon ia\b|\bpor ia\b|\bla ia\b|\bchatbot\b/, para: 'Entender preguntas y proponer respuestas o textos.', necesita: 'La información de la empresa, como manuales y preguntas frecuentes.', pide: ['agente-whatsapp', 'asistente-manuales', 'agente-marketing'] },
    { nombre: 'Google Calendar y Meet', senal: /google (calendar|meet)|\bmeet\b/, con: ['reserva', 'reuniones'], para: 'Agendar reuniones con enlace de video.', necesita: 'Una cuenta de Google.', pide: ['agenda'] },
    { nombre: 'Instagram y Facebook', senal: /\binstagram\b|\bfacebook\b/, para: 'Publicar el contenido aprobado.', necesita: 'Cuentas profesionales con acceso.', pide: ['conexion-redes'] },
    { nombre: 'Starken', senal: /\bstarken\b/, para: 'Despachar y seguir los envíos.', necesita: 'Una cuenta de empresa. La tarifa y el estado en línea son opcionales.', pide: ['pedidos-despacho'] },
    { nombre: 'Chilexpress', senal: /\bchilexpress\b/, para: 'Despachar y seguir los envíos.', necesita: 'Una cuenta de empresa. La tarifa y el estado en línea son opcionales.', pide: ['pedidos-despacho'] },
    { nombre: 'Blue Express', senal: /\bblue ?express\b/, para: 'Despachar y seguir los envíos.', necesita: 'Una cuenta de empresa. La tarifa y el estado en línea son opcionales.', pide: ['pedidos-despacho'] },
    { nombre: 'Boletas y facturas electrónicas', senal: /(boletas?|facturas?) electronicas?|(^|[^\w-])sii\b/, para: 'Emitir documentos tributarios.', necesita: 'El sistema con que hoy los emite.', pide: ['integracion'] },
    { nombre: 'Tienda actual', senal: /\b(jumpseller|shopify|woocommerce|prestashop)\b/, para: 'Traer o conectar los productos.', necesita: 'Acceso de administrador.', pide: ['traslado-tienda', 'integracion'] },
    { nombre: 'Sistema de gestión actual', senal: /\b(bsale|defontana|softland|nubox|laudus|sap|erp)\b/, para: 'Compartir ventas, stock o facturas.', necesita: 'Confirmar que permite conectarse.', pide: ['integracion'] },
    { nombre: 'Mapas', senal: /google maps|\bcomo llegar\b/, para: 'Mostrar la ubicación.', necesita: 'Las direcciones.', pide: ['web-una-pagina', 'web-corporativa', 'tienda-online'] }
  ];

  // Lo que casi ninguna maqueta muestra y cambia el precio. si: partes que lo hacen necesario. salvo: ya aparece en el archivo.
  var PREGUNTAS = [
    { si: ['tienda', 'pago'], salvo: /(boletas?|facturas?) electronicas?|(^|[^\w-])sii\b/, texto: '¿Con qué sistema emite hoy sus boletas y facturas? La maqueta no lo muestra.' },
    { si: ['tienda'], texto: '¿Ya vende por internet? ¿Quiere reemplazar esa tienda o mantenerla y conectarla?' },
    { si: ['tienda', 'stock'], texto: '¿Cuántos productos tiene y con qué sistema lleva hoy el inventario?' },
    { si: ['pago'], texto: '¿Ya tiene el medio de pago a nombre de la empresa?' },
    { si: ['tienda', 'despacho'], salvo: /devoluci/, texto: '¿Cómo maneja las devoluciones y los cambios?' },
    { si: ['whatsapp'], texto: '¿Qué número usará para WhatsApp? Debe quedar dedicado al sistema.' },
    { si: ['manuales'], texto: '¿Tiene los manuales y las respuestas frecuentes en archivos ordenados?' },
    { si: ['crm', 'cobros'], texto: '¿Dónde está hoy la lista de clientes y cuántos son?' },
    { si: ['usuarios', 'crm', 'stock'], texto: '¿Cuántas personas lo usarán y qué debería ver cada una?' },
    { si: ['canal'], texto: '¿Qué precio o descuento recibe cada tipo de cliente?' },
    { si: ['web', 'tienda'], texto: '¿Quién administra el dominio de la empresa?' }
  ];

  var ENTIDADES = { aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', nbsp: ' ', amp: '&', iquest: '¿', iexcl: '¡', deg: '°', middot: '·' };
  function plano(t) { return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

  // Deja solo lo que se leería en pantalla, venga del HTML o de los textos dentro del código.
  function frases(codigo) {
    var vistas = {}, lista = [];
    codigo.replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/?(b|strong|em|i|span|small|a)\b[^<>]*>/gi, ' ')
      .replace(/\\u([0-9a-fA-F]{4})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&(\w+);/g, function (t, n) { return ENTIDADES[n] || ' '; })
      .split(/<[^<>]*>|["'`<>\n]|\\n|\$\{|\}/).forEach(function (t) {
        t = t.replace(/\s+/g, ' ').trim();
        if (t.length < 3 || t.length > 900 || !/[a-záéíóúñ]{3}/i.test(t) || /[={;]|=>|&&|\|\||\w\(\w*\)|\w\.\w+\(|^[\w./#:-]*[_/#][\w./#:-]*$|^[,:)\]]|^\/\/|[[(]$/.test(t)) return;
        if (!vistas[t]) { vistas[t] = true; lista.push({ texto: t, plano: plano(t) }); }
      });
    return lista;
  }
  // Un trozo corto alrededor de la pista, para que se reconozca la pantalla.
  function cita(f, donde) {
    if (f.texto.length <= 90) return f.texto;
    var desde = f.plano.length === f.texto.length ? Math.max(0, donde - 35) : 0;
    if (desde) desde = f.texto.indexOf(' ', desde) + 1;
    var t = f.texto.slice(desde, desde + 85);
    return (desde ? '… ' : '') + t.slice(0, Math.max(40, t.lastIndexOf(' '))) + ' …';
  }

  function analizar(codigo) {
    var todas = frases(codigo), halladas = {};
    function pista(re) {
      for (var i = 0; i < todas.length; i++) { var m = re.exec(todas[i].plano); if (m) return cita(todas[i], m.index); }
      return null;
    }
    var partes = PARTES.map(function (x) {
      var pistas = x.senales.map(pista).filter(Boolean), min = x.min || 2;
      if (pistas.length < min) return null;
      halladas[x.id] = true;
      return { id: x.id, cara: x.cara, nombre: x.nombre, texto: x.texto, servicios: x.servicios, despues: !!x.despues, sin: x.sin, segura: pistas.length > min,
        pistas: pistas.filter(function (t, i) { return pistas.indexOf(t) === i; }).sort(function (a, b) { return /^\w+$/.test(a) - /^\w+$/.test(b); }).slice(0, 3) };
    }).filter(Boolean).filter(function (x) { return !(x.sin || []).some(function (s) { return halladas[s]; }); });
    var conocidas = PARTES.reduce(function (t, x) { return t.concat(x.senales); }, []).concat(INTEGRA.map(function (x) { return x.senal; }));
    return {
      textos: todas.length,
      partes: partes,
      integra: INTEGRA.filter(function (x) { return pista(x.senal) || (x.con || []).some(function (s) { return halladas[s]; }); }).map(function (x) { return { nombre: x.nombre, para: x.para, necesita: x.necesita, pide: x.pide }; }),
      preguntas: PREGUNTAS.filter(function (x) { return x.si.some(function (s) { return halladas[s]; }) && !(x.salvo && pista(x.salvo)); }).map(function (x) { return x.texto; }),
      // Títulos que ninguna regla reconoce: Felipe decide si son un servicio.
      otras: titulos(codigo).filter(function (t) { var n = plano(t); return !conocidas.some(function (re) { return re.test(n); }); }).slice(0, 10),
      simulada: !/\bfetch\s*\(|XMLHttpRequest|\baxios\b|createClient\s*\(|firebase|new WebSocket/.test(codigo)
    };
  }
  function titulos(codigo) {
    var re = /<h[1-3]\b[^<>]*>([^<>`$"'{}]{4,60})<\/h[1-3]>/gi, m, lista = [];
    while ((m = re.exec(codigo))) {
      var t = m[1].replace(/&(\w+);/g, function (_, n) { return ENTIDADES[n] || ' '; }).replace(/\s+/g, ' ').trim();
      if (t && lista.indexOf(t) < 0) lista.push(t);
    }
    return lista;
  }

  // ---------- Archivos ----------
  var LEIBLE = /\.(html?|m?jsx?|tsx?|vue|svelte|json|md|txt)$/i, MB = 1048576, TOPE = 40 * MB;
  function falla(t) { return new Error(t); }
  // Lee los textos de un ZIP con lo que trae el navegador.
  async function leerZip(archivo) {
    var datos = new Uint8Array(await archivo.arrayBuffer()), v = new DataView(datos.buffer), fin = datos.length - 22;
    while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
    if (fin < 0) throw falla('El ZIP está dañado o incompleto.');
    var n = v.getUint16(fin + 10, true), p = v.getUint32(fin + 16, true), salida = [], total = 0, deco = new TextDecoder();
    for (var i = 0; i < n && p + 46 <= datos.length && v.getUint32(p, true) === 0x02014b50; i++) {
      var cifrado = v.getUint16(p + 8, true) & 1, metodo = v.getUint16(p + 10, true), comprimido = v.getUint32(p + 20, true), largo = v.getUint32(p + 24, true);
      var ln = v.getUint16(p + 28, true), nombre = deco.decode(datos.subarray(p + 46, p + 46 + ln)), local = v.getUint32(p + 42, true);
      p += 46 + ln + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (!LEIBLE.test(nombre) || /(^|\/)(node_modules|\.git|__MACOSX|vendor)\/|package-lock|\.min\.js$/.test(nombre)) continue;
      if (cifrado) throw falla('El ZIP tiene clave. Súbelo sin clave.');
      total += largo;
      if (total > TOPE) throw falla('El ZIP tiene demasiado contenido. Sube solo las pantallas de la maqueta.');
      if (metodo !== 0 && metodo !== 8) continue;
      var desde = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      var flujo = new Blob([datos.subarray(desde, desde + comprimido)]).stream();
      salida.push({ nombre: nombre, texto: await textoDe(metodo ? flujo.pipeThrough(new DecompressionStream('deflate-raw')) : flujo, largo) });
    }
    return salida;
  }
  // Corta si el contenido real supera lo que el ZIP declara.
  async function textoDe(flujo, largo) {
    var lector = flujo.getReader(), deco = new TextDecoder(), t = '', leido = 0, r;
    while (!(r = await lector.read()).done) {
      leido += r.value.length;
      if (leido > largo) { lector.cancel(); throw falla('El ZIP está dañado.'); }
      t += deco.decode(r.value, { stream: true });
    }
    return t + deco.decode();
  }
  // Devuelve los textos y, si es un solo HTML, su contenido para mostrarlo en la presentación.
  async function leer(archivos) {
    var textos = [], peso = 0;
    for (var i = 0; i < archivos.length; i++) {
      var a = archivos[i];
      peso += a.size;
      if (peso > TOPE) throw falla('Pesa más de 40 MB. Sube solo las pantallas de la maqueta.');
      if (/\.zip$/i.test(a.name)) textos = textos.concat(await leerZip(a));
      else if (LEIBLE.test(a.name)) textos.push({ nombre: a.name, texto: await a.text() });
      else throw falla(/\.(pdf|png|jpe?g|webp|pptx?|docx?|fig)$/i.test(a.name) ? 'Todavía no leo imágenes, PDF ni presentaciones. Sube la maqueta en HTML o en un ZIP.' : 'No reconozco “' + a.name + '”. Sube la maqueta en HTML o en un ZIP.');
    }
    if (!textos.length) throw falla('No encontré pantallas en ese archivo. Sube la maqueta en HTML o en un ZIP.');
    var paginas = textos.filter(function (t) { return /\.html?$/i.test(t.nombre); });
    return { nombre: archivos.length > 1 ? archivos.length + ' archivos' : archivos[0].name, codigo: textos.map(function (t) { return t.texto; }).join('\n'), html: textos.length === 1 && paginas.length === 1 ? paginas[0].texto : null };
  }

  raiz.LectorMaqueta = { analizar: analizar, leer: leer };
})(typeof window === 'undefined' ? module.exports : window);
