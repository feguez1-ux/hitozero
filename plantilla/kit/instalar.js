// Instalador: toma la ficha de la empresa (empresa.json) y crea una copia del sistema con sus datos.
//
//   node instalar.js empresa.json --validar      revisa la ficha y dice qué falta
//   node instalar.js empresa.json ../destino     crea la copia (la carpeta debe estar vacía o no existir)
//
// No se conecta a ningún servicio ni pide claves secretas: esas van en Vercel, nunca en la ficha.
const fs = require('fs');
const path = require('path');

const MARCA = /⟦(!?)([\wÁÉÍÓÚáéíóúñ]+)(?:\|(\w+))?⟧/g;
const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const NOMBRE_DIA = { miercoles: 'miércoles', sabado: 'sábado' };
const PENDIENTE = 'pendiente';

const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const sinTildes = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const html = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enRegex = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const lista = (v) => (Array.isArray(v) ? v : []);
// Texto dentro de un archivo JavaScript: con comillas simples y sin caracteres que lo rompan.
const js = (v) => "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n') + "'";
const listaJs = (v) => '[' + v.map(js).join(', ') + ']';

// ---------- Colores ----------
const partes = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
const aHex = (rgb) => rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
const mezclar = (hex, otro, cuanto) => { const b = partes(otro); return aHex(partes(hex).map((n, i) => n + (b[i] - n) * cuanto)); };
function contraste(a, b) {
  const luz = (h) => partes(h).map((n) => n / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// Hasta dónde puede llegar el degradado hacia el acento sin que se pierda el texto blanco.
function finDegradado(principal, acento) {
  for (let k = 1; k > 0; k -= 0.05) { const c = mezclar(principal, acento, k); if (contraste(c, 'ffffff') >= 4) return c; }
  return principal;
}

// ---------- Horario ----------
// "lunes a jueves de 9:00 a 17:00 y viernes de 9:00 a 14:00"
function horarioTexto(horario) {
  const grupos = [];
  DIAS.forEach((d, i) => {
    const h = horario[d];
    if (!h) return;
    const previo = grupos[grupos.length - 1];
    if (previo && previo.fin === i - 1 && previo.h.join() === h.join()) previo.fin = i;
    else grupos.push({ ini: i, fin: i, h });
  });
  const dia = (i) => NOMBRE_DIA[DIAS[i]] || DIAS[i];
  const t = grupos.map((g) => dia(g.ini) + (g.fin > g.ini ? (g.fin === g.ini + 1 ? ' y ' : ' a ') + dia(g.fin) : '') +
    ' de ' + g.h.map((x) => x.replace(/^0/, '')).join(' a '));
  return t.length > 1 ? t.slice(0, -1).join(', ') + ' y ' + t[t.length - 1] : t[0] || '';
}

function telefonoTexto(n) {
  return n.replace(/^(\d{2})(\d)(\d{4})(\d{4})$/, '+$1 $2 $3 $4');
}

// ---------- Validación ----------
function validar(c) {
  const errores = [], avisos = [];
  const leer = (ruta) => ruta.split('.').reduce((o, k) => (o == null ? o : o[k]), c);
  const texto = (ruta, max, opcional) => {
    const v = leer(ruta);
    if (v == null || v === '') { if (!opcional) errores.push('Falta ' + ruta); return ''; }
    if (typeof v !== 'string') { errores.push(ruta + ' debe ser texto'); return ''; }
    if (v.length > max) errores.push(ruta + ' es muy largo (máximo ' + max + ')');
    if (/["<>\\`⟦⟧\r\n]|\$\{/.test(v)) errores.push(ruta + ' no puede llevar comillas dobles, < > \\ ` ni saltos de línea');
    return v;
  };
  const forma = (ruta, re, ayuda, opcional) => { const v = texto(ruta, 200, opcional); if (v && !re.test(v)) errores.push(ruta + ': ' + ayuda); return v; };
  const DOMINIO = /^([a-z0-9-]+\.)+[a-z]{2,}$/, CORREO = /^[^\s@']+@[^\s@']+\.[a-z]{2,}$/i;

  texto('empresa.nombre', 60); texto('empresa.descripcion', 140); texto('empresa.lema', 60, true); texto('empresa.ciudad', 60);
  texto('empresa.razon_social', 120, true); texto('empresa.domicilio', 160, true);
  forma('empresa.id', /^[a-z][a-z0-9]{1,29}$/, 'solo minúsculas y números, sin espacios');
  forma('empresa.folio', /^[A-Z]{2,5}$/, 'de 2 a 5 letras mayúsculas (va en el número de las cotizaciones)');
  forma('empresa.dominio', DOMINIO, 'sin https ni www, por ejemplo empresa.cl');
  forma('empresa.direccion_sistema', DOMINIO, 'por ejemplo www.empresa.cl o sistema.empresa.cl');
  ['correo_contacto', 'correo_envio', 'correo_administrador'].forEach((k) => forma('empresa.' + k, CORREO, 'no parece un correo'));
  forma('empresa.whatsapp', /^\d{11,15}$/, 'solo números con código de país, por ejemplo 56912345678');
  forma('empresa.instagram', /^[a-z0-9._]{1,30}$/, 'el usuario, sin @', true);
  texto('responsable.nombre', 100); texto('responsable.nombre_corto', 40); texto('responsable.cargo', 60);
  ['oscuro', 'principal', 'acento'].forEach((k) => forma('colores.' + k, /^#[0-9a-f]{6}$/i, 'un color como #1A2B3C'));
  texto('asistente.nombre', 30);
  if (!['tu', 'usted'].includes(leer('asistente.trato'))) errores.push('asistente.trato debe ser "tu" o "usted"');
  texto('reunion.oferta', 60); texto('reunion.nombre', 60); texto('reunion.etapa', 20); texto('reunion.quien_atiende', 60);
  if (!['un', 'una'].includes(leer('reunion.articulo'))) errores.push('reunion.articulo debe ser "un" o "una"');
  const min = leer('reunion.minutos');
  if (!Number.isInteger(min) || min < 10 || min > 240) errores.push('reunion.minutos debe ser un número entre 10 y 240');
  if (!leer('reunion.online') && !leer('reunion.presencial')) errores.push('reunion: activa online, presencial o ambas');
  const horario = leer('reunion.horario') || {};
  if (!Object.keys(horario).length) errores.push('Falta reunion.horario');
  Object.entries(horario).forEach(([d, h]) => {
    if (!DIAS.includes(d)) errores.push('reunion.horario: "' + d + '" no es un día (sin tildes: miercoles, sabado)');
    else if (!Array.isArray(h) || h.length !== 2 || !h.every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)) || h[0] >= h[1]) errores.push('reunion.horario.' + d + ' debe ser ["09:00", "18:00"]');
  });
  // Estos textos admiten cualquier signo: se escapan al escribirlos.
  const libre = (ruta, max) => { const v = leer(ruta); if (typeof v !== 'string' || !v.trim()) errores.push('Falta ' + ruta); else if (v.length > max || /⟦|⟧|`|\$\{/.test(v)) errores.push(ruta + ': texto muy largo o con signos no permitidos'); };
  const listado = (ruta, max) => { const v = leer(ruta); if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === 'string' && x.trim() && x.length <= max && !/⟦|⟧|`|\$\{/.test(x))) errores.push(ruta + ' debe ser una lista de textos'); };
  libre('negocio.que_hace', 600); libre('negocio.diferencia', 600); libre('negocio.publico', 400);
  listado('negocio.temas_reunion', 160);
  [['negocio.servicios', 'nombre', 'detalle'], ['negocio.preguntas', 'pregunta', 'respuesta']].forEach(([ruta, a, b]) => {
    const v = leer(ruta);
    if (!Array.isArray(v) || !v.length || !v.every((x) => x && [a, b].every((k) => typeof x[k] === 'string' && x[k].trim() && !/⟦|⟧|`|\$\{/.test(x[k])))) errores.push(ruta + ' debe tener al menos un elemento con ' + a + ' y ' + b);
  });
  libre('cotizacion.servicio', 400); libre('cotizacion.detalle', 80);
  listado('cotizacion.etapas', 160); listado('cotizacion.condiciones', 240);
  const dias = leer('cotizacion.validez_dias');
  if (!Number.isInteger(dias) || dias < 1 || dias > 120) errores.push('cotizacion.validez_dias debe ser un número entre 1 y 120');

  if (leer('acuerdo_confidencialidad.activo')) {
    libre('acuerdo_confidencialidad.objeto', 400);
    [['empresa.razon_social', 120], ['empresa.rut', 20], ['empresa.domicilio', 160], ['responsable.rut', 20]].forEach(([r, m]) => texto(r, m));
    avisos.push('El acuerdo de confidencialidad es un modelo: un abogado debe revisarlo antes de enviarlo a clientes.');
  }
  const s = leer('secciones') || {};
  ['clientes', 'plantillas', 'marketing', 'asistente'].forEach((k) => { if (typeof s[k] !== 'boolean') errores.push('secciones.' + k + ' debe ser true o false'); });
  if (s.marketing && !leer('empresa.instagram')) errores.push('Para usar Marketing falta empresa.instagram');
  if (typeof leer('portada.activa') !== 'boolean') errores.push('portada.activa debe ser true o false');
  else if (!leer('portada.activa')) forma('portada.sitio_actual', /^https:\/\/[^\s'"]+$/, 'la dirección completa del sitio que ya tiene, con https://');

  // Identificadores públicos de sus cuentas. Pueden quedar pendientes mientras se crean.
  const cuentas = leer('cuentas') || {};
  [['supabase_id', /^[a-z]{20}$/], ['supabase_llave_publica', /^sb_publishable_[\w-]+$/], ['whatsapp_numero_id', /^\d{10,20}$/], ['whatsapp_cuenta_id', /^\d{10,20}$/], ['instagram_id', /^\d{10,20}$/]].forEach(([k, re]) => {
    const v = cuentas[k];
    if (!v || v === PENDIENTE) avisos.push('Pendiente: cuentas.' + k);
    else if (!re.test(v)) errores.push('cuentas.' + k + ' no tiene el formato esperado');
  });
  const todo = JSON.stringify(c);
  if (/sb_secret_|service_role|sk-ant-|EAA[A-Za-z0-9]{20}|\bre_[A-Za-z0-9]{8}|GOCSPX-|eyJ[\w-]{10,}/.test(todo)) errores.push('La ficha contiene una clave secreta. Sácala: las claves van solo en Vercel.');

  if (!errores.length) {
    const { oscuro, principal } = c.colores;
    if (contraste(oscuro.slice(1), 'ffffff') < 7) errores.push('colores.oscuro es muy claro: lleva textos y logo blancos encima');
    if (contraste(principal.slice(1), 'ffffff') < 4.5) errores.push('colores.principal es muy claro: el texto blanco de los botones no se leería. Usa un tono más oscuro.');
  }
  return { errores, avisos };
}

// ---------- De la ficha a los valores que van en los archivos ----------
function valores(c) {
  const e = c.empresa, r = c.responsable, m = c.reunion, n = c.negocio, k = c.cotizacion, col = c.colores;
  const cuenta = (x) => (c.cuentas && c.cuentas[x] && c.cuentas[x] !== PENDIENTE ? c.cuentas[x] : '');
  const hex = (x) => col[x].slice(1);
  const el = m.articulo === 'una' ? 'la' : 'el';
  const base = e.direccion_sistema.replace(/^www\./, '');
  const rgb = (x) => partes(hex(x)).join(',');
  const agenda = 'Hola, vengo de Instagram y quiero agendar ' + (m.oferta_agenda || m.articulo + ' ' + m.oferta);
  const sitio = m.oferta_sitio || m.oferta;
  const v = {
    nombre: e.nombre, nombre_archivo: sinTildes(e.nombre).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, ''), id: e.id,
    proyecto: c.proyecto || e.nombre, descripcion: e.descripcion, lema: e.lema || e.descripcion, ciudad: e.ciudad,
    url: 'https://' + e.direccion_sistema, url_base: 'https://' + base, base, dominio: e.dominio,
    correo_contacto: e.correo_contacto, correo_envio: e.correo_envio, correo_admin: e.correo_administrador,
    whatsapp: e.whatsapp, whatsapp_texto: e.whatsapp_texto || telefonoTexto(e.whatsapp), instagram: e.instagram || e.id, folio: e.folio,
    responsable: r.nombre, responsable_firma: r.nombre_firma || r.nombre, corto: r.nombre_corto, cargo: r.cargo, cierre: r.cierre || 'Quedo pendiente.', rut: r.rut || '', domicilio: e.domicilio || '',
    autor: c.autor_interno || 'equipo',
    oscuro: hex('oscuro'), oscuro2: col.oscuro2 ? hex('oscuro2') : mezclar(hex('oscuro'), hex('principal'), 0.25),
    principal: hex('principal'), principal_fuerte: col.principal_fuerte ? hex('principal_fuerte') : mezclar(hex('principal'), '000000', 0.18),
    enlace: col.enlace ? hex('enlace') : mezclar(hex('principal'), '000000', 0.16), acento: hex('acento'),
    acento_boton: col.acento_boton ? hex('acento_boton') : finDegradado(hex('principal'), hex('acento')),
    oscuro_rgb: rgb('oscuro'), principal_rgb: rgb('principal'), acento_rgb: rgb('acento'),
    asistente: c.asistente.nombre, quien: m.quien_atiende, Quien: mayuscula(m.quien_atiende),
    oferta: m.oferta, Oferta: mayuscula(m.oferta), oferta_el: el + ' ' + m.oferta,
    oferta_sitio: sitio, Oferta_sitio: mayuscula(sitio), oferta_sitio_un: (m.articulo_sitio || m.articulo) + ' ' + sitio,
    reunion: m.nombre, etapa: m.etapa, minutos: String(m.minutos), agenda, reunion_texto: 'Hola, quiero agendar la ' + m.nombre + ' con ' + e.nombre + '.',
    supabase_id: cuenta('supabase_id') || 'pendiente', supabase_llave: cuenta('supabase_llave_publica') || 'pendiente',
    whatsapp_numero_id: cuenta('whatsapp_numero_id'), whatsapp_cuenta_id: cuenta('whatsapp_cuenta_id'), instagram_id: cuenta('instagram_id'),
  };

  // Trozos ya listos para pegar en el código (llevan "!" en la marca).
  const horario = {};
  DIAS.forEach((d, i) => { if (m.horario[d]) horario[i + 1] = m.horario[d]; });
  const pdf = (x) => 'rgb(' + partes(hex(x)).map((y) => y + ' / 255').join(', ') + ')';
  const donde = m.online ? (m.presencial ? 'Es por Google Meet (o presencial, si \' + t(\'prefieres\', \'prefieren\') + \').' : 'Es por Google Meet.') : 'Es presencial, en ' + (m.lugar || e.ciudad).replace(/'/g, "\\'") + '.';
  const hoy = new Date(), en = (d) => new Date(hoy.getTime() + d * 86400000).toISOString().slice(0, 10);
  const vestida = (t) => sinTildes(t).toLowerCase();
  const crudo = {
    color_pdf_oscuro: pdf('oscuro'), color_pdf_principal: pdf('principal'),
    nosotros: [e.nombre, r.nombre_corto].map((t) => enRegex(vestida(t)).replace(/\s+/g, ' ?')).join('|') + '( \\w+)?',
    oferta_sitio_regex: enRegex(v.oferta_sitio_un) + '(?![\\wáéíóúñ])',
    horario_json: JSON.stringify(horario),
    bienvenida: js('Para avanzar más rápido, cuéntanos ' + (c.asistente.bienvenida_pide || 'tu nombre y en qué te podemos ayudar') + '.'),
    correo_reunion: "' para conocer ' + (lead.empresa ? lead.empresa : t('lo que necesitas', 'lo que necesitan')) + ' y ver juntos cómo podemos ' + t('ayudarte', 'ayudarles') + '.'",
    correo_costo: m.gratis === false ? '' : ', sin costo ni compromiso,',
    correo_temas: listaJs(n.temas_reunion),
    correo_donde: "'" + donde + ' Para coordinar, ',
    correo_horario: ' (horario: ' + horarioTexto(m.horario) + ')',
    reunion_desc: 'Invitación a una reunión de ' + m.minutos + ' minutos' + (m.online ? ' por Google Meet' : '') + (m.gratis === false ? '' : ', sin costo') + '.',
    reunion_desc_api: 'Invita al cliente a una reunión de ' + m.minutos + ' minutos' + (m.gratis === false ? '' : ', sin costo') + (m.online ? ', por Google Meet' : '') + '.',
    cotizacion_servicio: js(k.servicio), cotizacion_etapas: listaJs(k.etapas), cotizacion_detalle: js(k.detalle),
    cotizacion_condiciones: '[' + k.condiciones.map(js).concat("'Validez de la cotización: " + k.validez_dias + " días, hasta el ' + fechaLarga(vence) + '.'").join(', ') + ']',
    validez: String(k.validez_dias), entregas: listaJs(c.entregas_proyecto || k.etapas.map((x) => x.replace(/\.$/, '').slice(0, 120))),
    proyecto_nombre: js(k.detalle),
    comparecencia: "', ' + " + js((e.razon_social || e.nombre) + ', rol único tributario N° ' + (e.rut || '')) + " + ', representada por ' + FIRMA.nombre + ', cédula nacional de identidad N° ' + FIRMA.rut + ', con domicilio en ' + FIRMA.domicilio + ', en adelante '",
    comparecencia_fin: "' o “el Prestador”.'",
    nda_objeto: js('Las Partes se encuentran evaluando y desarrollando una relación de colaboración consistente en ' + ((c.acuerdo_confidencialidad || {}).objeto || '') + ' (en adelante, “el Proyecto”).'),
    quitar_nda_api: (c.acuerdo_confidencialidad || {}).activo ? '' : 'delete PLANTILLAS.nda; // El acuerdo de confidencialidad está apagado para esta empresa.\n',
    quitar_nda_panel: (c.acuerdo_confidencialidad || {}).activo ? '' : "  PLANTILLAS = PLANTILLAS.filter(function (p) { return p.id !== 'nda'; });\n",
    lugar_regla: m.presencial ? 'Dirección exacta en ' + v.ciudad + ' si es presencial; null si es online.' : 'Siempre null: solo se atiende online.',
    modalidades: JSON.stringify([m.online && 'online', m.presencial && 'presencial'].filter(Boolean)).replace(/"/g, "'").replace(',', ', '),
    mkt_mezcla: "{ 'Educar': 40, 'Problemas y soluciones': 30, 'Cómo trabajamos': 20, 'Confianza': 10 }",
    mkt_regla: "', 'Que la invitación nombre bien lo que se ofrece: “" + v.oferta.replace(/'/g, "\\'") + "”.'",
    mkt_oferta: '',
    mkt_metas: JSON.stringify([30, 60, 90].map((d, i) => ({ fecha: en(d), meta: [50, 120, 200][i] }))), mkt_inicio: en(0),
    mkt_marca: marcaMarketing(c, v), mkt_financiero: '', menu_cotizador: '', plantilla_contrato: '', sql_piezas: '', sql_seguidores: '',
    ajustes_sql: "update public.agente_config set horario = '" + JSON.stringify(horario) + "', duracion_min = " + m.minutos + ', tope_mensual_usd = ' + Number(c.asistente.tope_mensual_usd || 15) + ', activo = ' + !!c.secciones.asistente + ' where id = 1;',
    html_servicios: n.servicios.map((s) => '          <article class="card"><h3>' + html(s.nombre) + '</h3><p>' + html(s.detalle) + '</p></article>').join('\n'),
    html_preguntas: n.preguntas.map((p) => '          <details><summary>' + html(p.pregunta) + '</summary><p>' + html(p.respuesta) + '</p></details>').join('\n'),
    html_que_hace: html(n.que_hace), html_diferencia: html(n.diferencia), html_temas: n.temas_reunion.map((t) => '            <li>' + html(t) + '</li>').join('\n'),
    html_gratis: m.gratis === false ? '' : '          <p class="free-badge"><b>Gratis</b> ' + html(mayuscula(m.oferta)) + '</p>\n',
    html_instagram: e.instagram ? '          <p class="ig-line"><a class="ig-link" href="https://www.instagram.com/' + e.instagram + '/" target="_blank" rel="noopener">@' + e.instagram + '</a></p>\n' : '',
    mes: new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'America/Santiago' }).format(hoy),
    html_ia: c.secciones.asistente ? ' Los mensajes que nos escribes por WhatsApp los responde una asistente virtual con inteligencia artificial, y nuestro equipo puede verlos y continuar la conversación.' : '',
  };
  return { v, crudo };
}

function marcaMarketing(c, v) {
  const n = c.negocio;
  return '# Propuesta de valor\n' + n.que_hace + '\nPuerta de entrada: ' + v.oferta + '.\nDiferencia: ' + n.diferencia +
    '\n\n# A quién le hablamos\n' + n.publico +
    '\n\n# Pilares de contenido\n1. Problemas y soluciones: situaciones cotidianas del cliente y cómo se resuelven.\n2. Educar: ideas prácticas que se pueden aplicar hoy.\n3. Cómo trabajamos: el paso a paso y qué recibe el cliente.\n4. Confianza: experiencia, principios y cuidado del cliente.' +
    '\n\n# Tono\nProfesional, cercano y claro. Español de Chile neutro, ' + (c.asistente.trato === 'usted' ? 'trato de usted' : 'tuteo') + '. Frases cortas y ejemplos concretos. Sin tecnicismos ni exageraciones.\nMáximo 2 emojis por texto, y solo si aportan.' +
    '\n\n# Límites\n- No inventar clientes, testimonios, casos, cifras ni resultados. Un ejemplo hipotético se presenta como ejemplo.\n- No prometer porcentajes ni montos, no publicar precios ni plazos sin aprobación.\n- No criticar a competidores por su nombre.' +
    lista(c.asistente.no_hacer).map((x) => '\n- ' + x).join('') +
    '\n\n# Identidad visual\nColores #' + v.oscuro + ', #' + v.principal + ' y #' + v.acento + ' sobre fondos blancos o muy claros. Títulos en Montserrat, textos en Inter. Estilo limpio, con espacio y una idea por lámina.' +
    '\n\n# Llamado a la acción\nUno solo por pieza, según su objetivo:\n- Dar a conocer la cuenta: seguir a @' + v.instagram + ', compartir, guardar o comentar.\n- Generar clientes: pedir ' + v.oferta_el + ', por mensaje directo, por WhatsApp o en ' + v.dominio + '.';
}

// Lo que necesita la asistente para conversar. No lleva RUT ni domicilio particular.
function fichaAsistente(c, v) {
  const m = c.reunion;
  return {
    nombre: v.nombre, descripcion: v.descripcion, dominio: v.dominio, correo: v.correo_contacto, instagram: c.empresa.instagram || '', ciudad: v.ciudad,
    responsable: v.corto, asistente: v.asistente, trato: c.asistente.trato, estilo: c.asistente.estilo || '',
    oferta: v.oferta, articulo: m.articulo, gratis: m.gratis !== false, quien: v.quien, minutos: m.minutos, online: !!m.online, presencial: !!m.presencial,
    lugar: m.presencial ? (m.lugar || v.ciudad) : '', horario: horarioTexto(m.horario),
    preguntas_cliente: lista(c.asistente.preguntas_para_calificar), reglas: lista(c.asistente.reglas), no_hacer: lista(c.asistente.no_hacer),
    acuerdo: !!(c.acuerdo_confidencialidad || {}).activo, que_hace: c.negocio.que_hace, diferencia: c.negocio.diferencia, publico: c.negocio.publico,
    servicios: c.negocio.servicios, preguntas: c.negocio.preguntas, temas: c.negocio.temas_reunion,
  };
}

// ---------- Escritura ----------
const ESCAPES = {
  js: (t) => t.replace(/\\/g, '\\\\').replace(/'/g, "\\'"),
  html, md: (t) => t, css: (t) => t,
  sql: (t) => t.replace(/'/g, "''"),
  json: (t) => JSON.stringify(t).slice(1, -1),
};
const TIPO = { '.js': 'js', '.txt': 'js', '.html': 'html', '.svg': 'html', '.xml': 'html', '.css': 'css', '.sql': 'sql', '.json': 'json', '.webmanifest': 'json', '.md': 'md' };

function llenar(texto, archivo, datos) {
  const escape = ESCAPES[TIPO[path.extname(archivo)]] || ESCAPES.md;
  return texto.replace(MARCA, (marca, crudo, clave, filtro) => {
    const valor = (crudo ? datos.crudo : datos.v)[clave];
    if (valor === undefined) throw new Error(archivo + ': no hay valor para ' + marca);
    if (crudo || filtro === 'crudo') return valor;
    if (filtro === 'url') return encodeURIComponent(valor);
    return escape(valor);
  });
}

function archivos(dir, rel = '') {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((d) => {
    const r = path.posix.join(rel, d.name);
    return d.isDirectory() ? archivos(dir, r) : [r];
  });
}

const VENDIDO = /^(panel\/vendor|licencias|node_modules)\//; // código de terceros: se copia tal cual
const esTexto = (a) => TIPO[path.extname(a)] && !VENDIDO.test(a) || a === 'robots.txt';

// Oculta en el menú las secciones que la empresa no usa. Los archivos quedan, por si las activa después.
function quitarSecciones(texto, archivo, s) {
  if (!/^panel\/[\w-]+\.html$/.test(archivo)) return texto;
  const fuera = { clientes: '/panel/clientes.html', plantillas: '/panel/documentos.html', marketing: '/panel/marketing.html', asistente: '#/asistente' };
  Object.entries(fuera).forEach(([k, ruta]) => {
    // Se ocultan en vez de borrarse: panel.js las busca por su id.
    if (!s[k]) texto = texto.replace(new RegExp('<a (href="(?:/panel/)?' + enRegex(ruta.replace('/panel/', '')) + '")', 'g'), (m, h) => '<a hidden ' + h);
  });
  if (!s.marketing && archivo === 'panel/resumen.html') texto = texto.replace('<section aria-labelledby="mk-titulo">', '<section aria-labelledby="mk-titulo" hidden>');
  return texto;
}

function instalar(c, destino, origen) {
  const datos = valores(c);
  for (const a of archivos(origen)) {
    const salida = path.join(destino, a.replace(/⟦id⟧/g, datos.v.id));
    fs.mkdirSync(path.dirname(salida), { recursive: true });
    if (!esTexto(a)) { fs.copyFileSync(path.join(origen, a), salida); continue; }
    fs.writeFileSync(salida, quitarSecciones(llenar(fs.readFileSync(path.join(origen, a), 'utf8'), a, datos), a, c.secciones));
  }
  fs.writeFileSync(path.join(destino, 'api/_lib/empresa.json'), JSON.stringify(fichaAsistente(c, datos.v), null, 2) + '\n');
  if (!c.portada.activa) {
    fs.writeFileSync(path.join(destino, 'index.html'), '<!DOCTYPE html>\n<html lang="es-CL"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>' + html(datos.v.nombre) +
      '</title><meta http-equiv="refresh" content="0; url=' + html(c.portada.sitio_actual) + '"></head><body><p><a href="' + html(c.portada.sitio_actual) + '">Ir a ' + html(datos.v.nombre) + '</a></p></body></html>\n');
  }
  return datos;
}

module.exports = { validar, valores, llenar, instalar, archivos, esTexto, horarioTexto, contraste, MARCA };

if (require.main === module) {
  const [ficha, destino] = process.argv.slice(2);
  if (!ficha || !destino) { console.error('Uso: node instalar.js empresa.json --validar | carpeta-destino'); process.exit(2); }
  const c = JSON.parse(fs.readFileSync(ficha, 'utf8'));
  const { errores, avisos } = validar(c);
  avisos.forEach((a) => console.log('Aviso  ' + a));
  errores.forEach((e) => console.log('ERROR  ' + e));
  if (errores.length) process.exit(1);
  console.log('La ficha está completa.');
  if (destino !== '--validar') {
    if (fs.existsSync(destino) && fs.readdirSync(destino).some((x) => x !== '.git')) { console.error('La carpeta ' + destino + ' no está vacía.'); process.exit(1); }
    instalar(c, destino, path.join(__dirname, '..', 'sistema'));
    console.log('Copia creada en ' + destino + '. Falta: logos.py y revisar.js.');
  }
}
