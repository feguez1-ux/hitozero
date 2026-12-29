// Cómo se separa lo propio de Hito Zero del código, para armar la plantilla.
// La marca ⟦clave⟧ se completa con la ficha de cada empresa (ver kit/instalar.js). ⟦!clave⟧ es un trozo de código ya armado.

// No van en la plantilla: contenido propio de Hito Zero, o archivos que la plantilla trae en versión neutra (archivos/).
exports.omitir = [
  /^plantilla\//, /^publicaciones\//, /^assets\//, /^favicon\.ico$/, /^\.vercelignore$/, /^api\/_lib\/logo\.js$/,
  /^index\.html$/, /^privacidad\.html$/, /^README\.md$/, /^scripts\/generar-sitio\.js$/,
  /^api\/_lib\/(conocimiento|sitio)\.js$/, /^panel\/marketing-plan-config\.js$/,
  // El cotizador vende los servicios de Hito Zero y su migración trae precios y costos internos.
  // El cálculo (cotizador-calculo.js) sí va: lo usa api/_lib/propuesta.js.
  /^panel\/(cotizador|presentacion)(-catalogo|-maqueta|-lector|-lectura|-archivo|-recorrido)?\.(html|css|js)$/, /^supabase\/migrations\/(0028_cotizador|0029_contratos|0030_tareas_cotizador|0032_servicios_tienda|0034_[a-z_]+)\.sql$/,
];

// Si uno de estos cambia en Hito Zero, hay que revisar su versión neutra en archivos/ (ver huellas.json).
exports.conVersionNeutra = ['index.html', 'privacidad.html', 'api/_lib/conocimiento.js', 'panel/marketing-plan-config.js'];

// Reemplazos puntuales. [archivo, texto exacto en Hito Zero, texto en la plantilla, y 'neutro' si la plantilla dice algo distinto a propósito]
// El texto debe aparecer una sola vez: si el código cambia y ya no calza, empaquetar.js se detiene y lo dice.
const P = 'api/_lib/plantillas.js';
exports.puntuales = [
  [P, 'rgb(6 / 255, 20 / 255, 67 / 255)', '⟦!color_pdf_oscuro⟧'],
  [P, 'rgb(0, 85 / 255, 1)', '⟦!color_pdf_principal⟧'],
  [P, "'Invita al cliente a una reunión de 30 minutos, sin costo, por Google Meet.'", "'⟦!reunion_desc_api⟧'"],
  [P, "' a una reunión de diagnóstico de 30 minutos, sin costo ni compromiso, para conocer ' + (lead.empresa ? lead.empresa : t('tu empresa', 'su empresa')) + ' y ver juntos cómo ordenar y acelerar ' + t('tu', 'su') + ' proceso comercial con tecnología e inteligencia artificial.'",
    "' a una ⟦reunion⟧ de ⟦minutos⟧ minutos⟦!correo_costo⟧' + ⟦!correo_reunion⟧"],
  [P, "{ lista: [t('Cómo llegan hoy tus clientes y cómo les haces seguimiento.', 'Cómo llegan hoy sus clientes y cómo les hacen seguimiento.'), 'Dónde se pierden oportunidades o tiempo.', 'Qué mejoras rápidas y qué sistema a medida podrían ' + t('ayudarte.', 'ayudarles.')] }",
    '{ lista: ⟦!correo_temas⟧ }'],
  [P, "'Es por Google Meet (o presencial, si ' + t('estás', 'están') + ' en Osorno). Para coordinar, '", "⟦!correo_donde⟧'"],
  [P, " entre lunes y jueves de 9:00 a 17:00 o el viernes de 9:00 a 14:00, o ", '⟦!correo_horario⟧, o '],
  [P, '15 * 86400000', '⟦!validez⟧ * 86400000'],
  [P, "'Consultoría comercial y desarrollo de un sistema a medida con inteligencia artificial, orientado a ordenar la captación, el seguimiento y el cierre de clientes.'", '⟦!cotizacion_servicio⟧'],
  [P, "['Diagnóstico del proceso comercial y de las herramientas actuales.',\n          'Diseño de la solución y plan de implementación.',\n          'Implementación y puesta en marcha del sistema.',\n          'Capacitación del equipo y acompañamiento durante 30 días.']", '⟦!cotizacion_etapas⟧'],
  [P, "'Consultoría y sistema a medida (etapas 1 a 4)'", '⟦!cotizacion_detalle⟧'],
  [P, "['Valores en pesos chilenos. Se emite boleta de honorarios.',\n          'Forma de pago: 50% al aceptar la cotización y 50% a la entrega.',\n          'Validez de la cotización: 15 días, hasta el ' + fechaLarga(vence) + '.',\n          'Plazos de implementación según el diagnóstico; se informan antes de iniciar.',\n          'Los servicios de terceros (licencias, hosting, mensajería, publicidad) no están incluidos, salvo que se indique.']", '⟦!cotizacion_condiciones⟧'],
  [P, 'La cotización tiene una validez de 15 días. ', 'La cotización tiene una validez de ⟦!validez⟧ días. '],
  [P, "', don ' + FIRMA.nombre + ', chileno, cédula nacional de identidad N° ' + FIRMA.rut + ', con domicilio en ' + FIRMA.domicilio + ', quien actúa bajo el nombre de fantasía '", '⟦!comparecencia⟧'],
  [P, "', consultoría comercial y sistemas a medida con inteligencia artificial (en adelante, “Hito Zero” o “el Consultor”).'", '⟦!comparecencia_fin⟧'],
  [P, "'Las Partes se encuentran evaluando y desarrollando una relación de colaboración consistente en el diagnóstico de sus procesos comerciales y operativos y, eventualmente, la asesoría, el diseño y el desarrollo de soluciones tecnológicas a medida (en adelante, “el Proyecto”).'", '⟦!nda_objeto⟧'],
  [P, '\nconst CLAUSULAS_NDA', '⟦!quitar_nda_api⟧\nconst CLAUSULAS_NDA'],
  [P, "'Para avanzar con tranquilidad en el diagnóstico, '", "'Para avanzar con tranquilidad, '", 'neutro'],
  ['api/_lib/agente.js', 'Diagnóstico gratuito · 30 min', '⟦Oferta⟧ · ⟦minutos⟧ min'],
  ['api/_lib/agente.js', 'para la reunión de 30 minutos', 'para la reunión de ⟦minutos⟧ minutos'],
  ['api/_lib/agente.js', "'Dirección exacta en Osorno si es presencial; null si es online.'", "'⟦!lugar_regla⟧'"],
  ['api/_lib/agente.js', "enum: ['online', 'presencial']", 'enum: ⟦!modalidades⟧'],
  ['api/whatsapp.js', "'Para avanzar más rápido, cuéntanos el nombre de tu empresa y qué te gustaría mejorar en tu proceso comercial.'", '⟦!bienvenida⟧'],
  ['api/whatsapp.js', 'una consultor[ií]a gratuita\\b', '⟦!oferta_sitio_regex⟧'],
  ['vercel.json', 'Hola%2C%20vengo%20de%20Instagram%20y%20quiero%20agendar%20mi%20diagn%C3%B3stico%20gratis', '⟦agenda|url⟧'],
  ['vercel.json', 'Hola%2C%20quiero%20agendar%20la%20reuni%C3%B3n%20de%20diagn%C3%B3stico%20con%20Hito%20Zero.', '⟦reunion_texto|url⟧'],
  ['panel/reunion-notas.js', 'hito ?zero|felipe( \\w+)?', '⟦!nosotros⟧'],
  ['panel/documentos.js', "'Invitación a una reunión de 30 minutos por Google Meet, sin costo.'", "'⟦!reunion_desc⟧'"],
  ['panel/documentos.js', "    { id: 'contrato', nombre: 'Contrato de servicios', desc: 'Correo + PDF del contrato, armado desde una propuesta del Cotizador. Puedes cambiar las cláusulas.', pdf: true },\n", '⟦!plantilla_contrato⟧'],
  ['panel/documentos.js', '  var NOMBRES = {};\n', '⟦!quitar_nda_panel⟧  var NOMBRES = {};\n'],
  ['panel/clientes.js', "['Diagnóstico', 'Diseño y plan de implementación', 'Sistema en marcha', 'Capacitación del equipo']", '⟦!entregas⟧'],
  ['panel/clientes.js', "'Sistema comercial a medida'", '⟦!proyecto_nombre⟧'],
  ['panel/clientes.js', '\\nConsultor Senior\\n', '\\n⟦cargo⟧\\n'],
  ['panel/marketing-equipo.js', "{ 'Educar': 40, 'Dolor y diagnóstico': 30, 'Cómo trabajamos': 20, 'Confianza': 10 }", '⟦!mkt_mezcla⟧'],
  ['panel/marketing-equipo.js', "', 'Que siempre diga “diagnóstico gratuito”: es para todos. La consultoría gratuita es solo para quien gana el sorteo.'", '⟦!mkt_regla⟧'],
  ['panel/marketing-equipo.js', "    if (/consultor[ií]a (gratis|gratuita)/i.test(todo) && !/sorte(o|amos)|\\bgana(dora?)?\\b/i.test(todo)) nota('gratis', 'Marca y cumplimiento', 62, 'Ofrece una consultoría gratuita a cualquiera. Lo gratuito para todos es el diagnóstico; la consultoría se sortea.');\n    else if (/(agenda|pide|solicita|reserva) (tu|un|el) diagn[oó]stico(?! grat)/i.test(todo)) nota('gratis', 'Marca y cumplimiento', 62, 'Invita al diagnóstico sin decir que es gratuito.');\n", '⟦!mkt_oferta⟧'],
  ['panel/index.html', 'la consola de Claude tiene un límite mensual de US$20.', 'la consola de Claude tiene su propio límite mensual.', 'neutro'],
  ['supabase/migrations/0001_leads.sql', 'valor de la consultoría', 'valor del negocio', 'neutro'],
  ['supabase/migrations/0012_marketing.sql', '- Meta tiene reglas especiales para anuncios de servicios financieros: los anuncios hablan de sistemas y procesos, no de créditos ni financiamiento.\n', '⟦!mkt_financiero⟧'],
  ['supabase/migrations/0012_marketing.sql', 'agendar diagnósticos, que es', 'conseguir reuniones agendadas, que es', 'neutro'],
  ['supabase/migrations/0012_marketing.sql', 'en diagnósticos agendados', 'en reuniones agendadas', 'neutro'],
  ['supabase/migrations/0012_marketing.sql', '¿Un dueño de pyme se reconoce', '¿El cliente al que le hablamos se reconoce', 'neutro'],
  ['supabase/migrations/0016_marketing_plan.sql', "-- Dato informado por Felipe el 22 de diciembre de 2026.\nupdate public.marketing_config set plan_inicio = '2026-12-22', seguidores_inicio = 5 where id = 1;\n", '⟦!sql_seguidores⟧'],
];

// El cotizador no va en la plantilla: se quita del menú de cada página.
['index', 'resumen', 'alertas', 'clientes', 'documentos', 'marketing', 'respaldo'].forEach((a) => {
  exports.puntuales.push(['panel/' + a + '.html', '        <a href="/panel/cotizador.html">Cotizador</a>\n', '⟦!menu_cotizador⟧']);
});

// Trozos grandes, delimitados por su comienzo y su final (que no se incluye).
exports.tramos = [
  ['supabase/migrations/0012_marketing.sql', '# Propuesta de valor\n', '$skill$),\n\n(\'Publicaciones de Instagram\'', '⟦!mkt_marca⟧'],
  ['supabase/migrations/0013_publicacion_instagram.sql', '-- Imágenes de las piezas que Felipe ya aprobó', '-- 2) Una pieza aprobada', '⟦!sql_piezas⟧'],
];

// Reemplazos en todos los archivos, en este orden.
exports.generales = [
  // Degradado de los botones: llevan texto blanco, así que el color final no siempre puede ser el acento.
  ['linear-gradient(90deg,#0055FF,#00DFF5)', 'linear-gradient(90deg,#⟦principal⟧,#⟦acento_boton⟧)'],
  ['https://www.hitozero.cl', '⟦url⟧'], ['https://hitozero.cl', '⟦url_base⟧'],
  ['contacto@hitozero.cl', '⟦correo_contacto⟧'], ['web@hitozero.cl', '⟦correo_envio⟧'], ['frodriguez@hitozero.cl', '⟦correo_admin⟧'],
  ['hitozero.cl/', '⟦base⟧/'], ['hitozero.cl', '⟦dominio⟧'], ['hitozero_ia', '⟦instagram⟧'],
  ['Hito Zero · Consultoría & Tecnología', '⟦nombre⟧ · ⟦lema⟧'], ['Consultoría comercial y sistemas a medida con inteligencia artificial', '⟦descripcion⟧'],
  ['Hitozero', '⟦proyecto⟧'], ['hitozero', '⟦id⟧'], ['Hito-Zero', '⟦nombre_archivo⟧'], ['Hito Zero', '⟦nombre⟧'],
  ['Felipe Rodríguez Fredes', '⟦responsable⟧'], ['Felipe Rodríguez', '⟦responsable_firma⟧'], ['Felipe', '⟦corto⟧'], ['felipe', '⟦autor⟧'],
  ['Consultor Senior', '⟦cargo⟧'], ['56921890707', '⟦whatsapp⟧'], ['+56 9 2189 0707', '⟦whatsapp_texto⟧'],
  ['oyrveduzpclurohzqfsp', '⟦supabase_id⟧'], ['sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q', '⟦supabase_llave⟧'],
  ['1555796987617739', '⟦whatsapp_numero_id⟧'], ['1041622648993112', '⟦whatsapp_cuenta_id⟧'], ['17841466701657170', '⟦instagram_id⟧'],
  ['HZ-', '⟦folio⟧-'],
  ['una consultoría gratuita', '⟦oferta_sitio_un⟧'], ['Consultoría gratuita', '⟦Oferta_sitio⟧'], ['consultoría gratuita', '⟦oferta_sitio⟧'],
  ['el diagnóstico gratuito', '⟦oferta_el⟧'], ['Diagnóstico gratuito', '⟦Oferta⟧'], ['diagnóstico gratuito', '⟦oferta⟧'],
  ['reunión de diagnóstico', '⟦reunion⟧'], ['uno de nuestros expertos', '⟦quien⟧'], ['Uno de nuestros expertos', '⟦Quien⟧'],
  ['Osorno', '⟦ciudad⟧'], ['Quedo atento.', '⟦cierre⟧'],
  ['#061443', '#⟦oscuro⟧'], ['#0a2266', '#⟦oscuro2⟧'], ['#0055FF', '#⟦principal⟧'], ['#0046d6', '#⟦principal_fuerte⟧'], ['#0047d6', '#⟦enlace⟧'], ['#00DFF5', '#⟦acento⟧'],
  ['rgba(6,20,67,', 'rgba(⟦oscuro_rgb⟧,'], ['rgba(0,85,255,', 'rgba(⟦principal_rgb⟧,'], ['rgba(0,223,245,', 'rgba(⟦acento_rgb⟧,'],
];

// La etapa "Diagnóstico" del embudo puede llamarse de otra forma en cada empresa (por dentro sigue siendo "diagnostico").
exports.etapa = ['panel/panel.js', 'panel/resumen.js', 'panel/reuniones.js', 'panel/alertas.html'];

// Nada de esto puede quedar en el ZIP.
exports.prohibido = [
  /hito\W?zero/i, /felipe/i, /rodr[ií]guez/i, /fredes/i, /baquedano/i, /osorno/i, /2189/, /oyrveduz/, /15[.]?348/, /\bagus\b/i, /\bHZ\b/,
  /consultor[ií]a/i, /factoring/i, /diagn[oó]stico gratuito/i, /1555796987617739|1041622648993112|17841466701657170/, /0055ff|061443|00dff5/i,
  /feguez/i, /finedchile/i, /artifact\/[A-Za-z0-9]{10}/, /claude\.ai\/code/,
];
// Claves y datos personales de cualquiera.
exports.secretos = [
  /sb_(secret|publishable)_[A-Za-z0-9]{6}/, /eyJ[A-Za-z0-9_-]{15}/, /sk-ant-\w{8}/, /EAA[A-Za-z0-9]{20}/, /\bre_[A-Za-z0-9]{12}/, /GOCSPX-\w{6}/, /ghp_\w{8}|github_pat_\w{8}/, /1\/\/0[A-Za-z0-9_-]{20}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY(?! BLOCK-----%)/, /postgres(ql)?:\/\/\S+:\S+@/, /\b\d{1,2}\.\d{3}\.\d{3}-[\dkK]\b/, /\+?56 ?9 ?(?!1234 ?5678|0000 ?0000)\d{4} ?\d{4}/,
  /[\w.+-]+@(?!empresa\.cl|⟦)[\w-]+\.(cl|com|net|org)\b/i,
];
