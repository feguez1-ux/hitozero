// Documentos y correos tipo de Hito Zero (formato y marca fijos).
// Cada plantilla arma, a partir del lead, el asunto, el correo (HTML + texto) y,
// si corresponde, un PDF adjunto. Felipe no redacta: solo elige la plantilla y
// confirma el correo del cliente.

const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const LOGO_B64 = require('./logo');
const { MONTO_MINIMO, contenidoPropuesta } = require('./propuesta');
const { armarContrato, ordinal } = require('./contrato');

const TZ = 'America/Santiago';
const NAVY = rgb(6 / 255, 20 / 255, 67 / 255);
const AZUL = rgb(0, 85 / 255, 1);
const GRIS = rgb(0.29, 0.34, 0.45);
const LINEA = rgb(0.86, 0.89, 0.96);

const FIRMA = {
  nombre: 'Felipe Rodríguez Fredes',
  cargo: 'Consultor Senior · Hito Zero',
  rut: '15.348.087-7',
  domicilio: 'calle Manuel Baquedano N° 890, comuna de Osorno',
  correo: 'contacto@hitozero.cl',
  web: 'hitozero.cl',
};
// Con www: hitozero.cl redirige a www, y así el logo y los enlaces del correo cargan directo.
const SITIO = 'https://www.hitozero.cl';
// Enlaces de WhatsApp de los correos: pasan por el sitio propio (redirecciones en vercel.json) porque
// los filtros de spam desconfían de los enlaces a un dominio distinto al del remitente.
const WHATSAPP = SITIO + '/whatsapp';
const WHATSAPP_REUNION = SITIO + '/whatsapp-reunion';
// Página donde el cliente revisa y acepta su cotización. Sin token (vista previa) no muestra ninguna.
const enlaceCotizacion = (token) => SITIO + '/cotizacion/' + (token ? '?c=' + token : '');

// ---------- Utilidades ----------
function escapar(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function primerNombre(n) { return String(n || '').trim().split(/\s+/)[0] || ''; }
// "Hola Ana:", "Hola Ana y Pedro:", "Hola Ana, Pedro e Ignacio:".
function saludar(nombres) {
  const n = nombres.map(primerNombre).filter(Boolean);
  if (n.length < 2) return 'Hola ' + (n[0] || '') + ':';
  const ultimo = n[n.length - 1];
  const y = /^(i|hi(?![aeou]))/i.test(ultimo.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) ? ' e ' : ' y ';
  return 'Hola ' + n.slice(0, -1).join(', ') + y + ultimo + ':';
}
function fechaLarga(d) {
  return new Intl.DateTimeFormat('es-CL', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}
function fechaCorta(d) {
  return new Intl.DateTimeFormat('es-CL', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}
const pesos = (n) => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(n);

// ---------- Correo con la marca ----------
// Las plantillas entregan saludo, parrafos y cierre; aquí se juntan en una sola lista de bloques,
// que es lo que se puede editar en el panel. Cada bloque es un string (texto plano, admite \n),
// { lista: [strings] } o { boton: { texto, url } }.
function correoMarca({ titulo, saludo, parrafos, cierre }) {
  return armarCorreo({ titulo, bloques: [saludo, ...parrafos, cierre || 'Saludos cordiales,'] });
}

// para la vista previa, "editable" marca las partes que el panel deja modificar (título, cuerpo y botón).
function armarCorreo(partes, editable) {
  const { titulo, bloques } = partes;
  const enHtml = (t) => escapar(t).replace(/\n/g, '<br>') || '<br>';
  const marca = (parte) => (editable ? ' data-parte="' + parte + '"' : '');
  let cuerpoHtml = bloques.map((p) => {
    if (p.boton) {
      return '<p' + marca('boton') + ' style="margin:22px 0"><a href="' + escapar(p.boton.url) + '" style="display:inline-block;background:#0055FF;color:#ffffff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold;font-family:Arial,sans-serif">' + escapar(p.boton.texto) + '</a></p>';
    }
    if (p.lista) {
      return '<ul style="margin:0 0 14px;padding-left:20px">' + p.lista.map((i) => '<li style="margin:4px 0">' + enHtml(i) + '</li>').join('') + '</ul>';
    }
    return '<p style="margin:0 0 14px">' + enHtml(p) + '</p>';
  }).join('');
  if (editable) cuerpoHtml = '<div' + marca('cuerpo') + '>' + cuerpoHtml + '</div>';
  const html =
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' + escapar(titulo || 'Hito Zero') + '</title></head><body style="margin:0;padding:0;background:#f3f7fe">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f7fe;padding:24px 0"><tr><td align="center">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dbe4f5">' +
    '<tr><td style="background:#061443;padding:20px 28px"><img src="' + SITIO + '/assets/logo-firma.png" alt="Hito Zero" width="200" style="display:block;width:200px;height:auto"></td></tr>' +
    '<tr><td style="height:4px;background:#0055FF;background:linear-gradient(90deg,#0055FF,#00DFF5)"></td></tr>' +
    '<tr><td style="padding:28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#0d1a3d">' +
    (titulo || editable ? '<h1' + marca('titulo') + ' style="margin:0 0 18px;font-size:21px;color:#061443">' + escapar(titulo) + '</h1>' : '') + cuerpoHtml +
    '<p style="margin:18px 0 0;line-height:1.4"><b style="color:#061443">' + escapar(FIRMA.nombre) + '</b><br>' +
    '<span style="color:#4a5672;font-size:13px">' + escapar(FIRMA.cargo) + '<br>' +
    '<a href="mailto:' + FIRMA.correo + '" style="color:#0055FF">' + FIRMA.correo + '</a> · ' +
    '<a href="' + WHATSAPP + '" style="color:#0055FF">WhatsApp +56 9 2189 0707</a> · ' +
    '<a href="' + SITIO + '" style="color:#0055FF">' + FIRMA.web + '</a></span></p>' +
    '</td></tr>' +
    '<tr><td style="padding:14px 28px;background:#f8faff;border-top:1px solid #dbe4f5;font-family:Arial,sans-serif;font-size:12px;color:#4a5672">Hito Zero · Consultoría comercial y sistemas a medida con inteligencia artificial · Osorno, Chile</td></tr>' +
    '</table></td></tr></table></body></html>';
  const texto = (titulo ? [titulo, ''] : []).concat(bloques.map((p) => {
    if (p.boton) return p.boton.texto + ': ' + p.boton.url + '\n';
    if (p.lista) return p.lista.map((i) => '- ' + i).join('\n') + '\n';
    return p + '\n';
  })).concat([FIRMA.nombre, FIRMA.cargo, FIRMA.correo + ' · +56 9 2189 0707 · ' + FIRMA.web]).join('\n');
  return { html, texto, partes };
}

// ---------- Correo editado en el panel ----------
const BORRADOR = 'HZ-BORRADOR'; // número de la cotización mientras no se envía
const limpio = (t) => t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]/g, ' ');
const unaLinea = (t) => limpio(t).replace(/\s+/g, ' ').trim();

// Valida lo que llega del panel: { asunto, titulo, bloques }. Solo texto plano: el formato lo pone
// armarCorreo, que escapa todo. En bloques, el botón llega como { boton: true } y su enlace no cambia.
// Lanza un Error con un mensaje para mostrar en el panel.
function leerEdicion(e) {
  const mal = () => new Error('No se pudo leer el correo editado. Recarga la página e inténtalo de nuevo.');
  if (!e || typeof e.asunto !== 'string' || typeof e.titulo !== 'string' || !Array.isArray(e.bloques)) throw mal();
  const bloques = e.bloques.map((b) => {
    if (typeof b === 'string') return limpio(b).trim();
    if (b && b.boton === true) return { boton: true };
    if (b && Array.isArray(b.lista) && b.lista.every((i) => typeof i === 'string')) return { lista: b.lista.map((i) => limpio(i).trim()).filter(Boolean) };
    throw mal();
  }).filter((b) => !b.lista || b.lista.length);
  while (bloques[0] === '') bloques.shift();
  while (bloques[bloques.length - 1] === '') bloques.pop();
  const asunto = unaLinea(e.asunto), titulo = unaLinea(e.titulo);
  if (!asunto) throw new Error('Escribe el asunto del correo.');
  if (asunto.length > 200) throw new Error('El asunto es muy largo: usa menos de 200 caracteres.');
  if (!bloques.some((b) => typeof b === 'string' || b.lista)) throw new Error('El correo no tiene texto.');
  if (bloques.length > 200 || titulo.length > 300 || JSON.stringify(bloques).length > 30000) throw new Error('El correo es demasiado largo.');
  return { asunto, titulo, bloques };
}

// Reemplaza el asunto y el texto de un documento ya armado; conserva los adjuntos y el formato.
function aplicarEdicion(doc, edicion) {
  const numerar = (t) => (doc.numero ? t.split(BORRADOR).join(doc.numero) : t);
  const original = doc.partes.bloques.find((b) => b.boton);
  const bloques = edicion.bloques.map((b) => {
    if (b.boton) return original;
    return b.lista ? { lista: b.lista.map(numerar) } : numerar(b);
  }).filter((b) => b !== undefined);
  return { ...doc, asunto: numerar(edicion.asunto), ...armarCorreo({ titulo: numerar(edicion.titulo), bloques }) };
}

// ---------- PDF con la marca ----------
// Documento simple: logo, título, bloques de texto con ajuste de línea y pie.
async function pdfMarca(construir) {
  const doc = await PDFDocument.create();
  const fuente = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const cursiva = await doc.embedFont(StandardFonts.HelveticaOblique);
  const logo = await doc.embedPng(Buffer.from(LOGO_B64, 'base64'));
  const A4 = [595.28, 841.89], M = 56, ANCHO = A4[0] - 2 * M;
  let pagina, y, nPag = 0;

  function nuevaPagina() {
    pagina = doc.addPage(A4);
    nPag++;
    y = A4[1] - M;
    if (nPag === 1) {
      const w = 190, h = w * logo.height / logo.width;
      pagina.drawImage(logo, { x: (A4[0] - w) / 2, y: y - h, width: w, height: h });
      y -= h + 26;
    }
  }
  function pie() {
    const paginas = doc.getPages();
    paginas.forEach((p, i) => {
      p.drawLine({ start: { x: M, y: 46 }, end: { x: A4[0] - M, y: 46 }, thickness: 0.6, color: LINEA });
      const t = 'Hito Zero · Consultoría & Tecnología · ' + FIRMA.correo + ' · ' + FIRMA.web;
      p.drawText(t, { x: M, y: 32, size: 8.5, font: cursiva, color: GRIS });
      const n = (i + 1) + ' / ' + paginas.length;
      p.drawText(n, { x: A4[0] - M - fuente.widthOfTextAtSize(n, 8.5), y: 32, size: 8.5, font: fuente, color: GRIS });
    });
  }
  function espacio(alto) { if (y - alto < 70) nuevaPagina(); }

  // Texto con trozos de distinto estilo: [{t, b}] (b = negrita). Ajuste de línea por palabras.
  function parrafo(trozos, opt) {
    opt = opt || {};
    const size = opt.size || 10.5, alto = size * 1.5, color = opt.color || NAVY;
    const centrado = !!opt.centrado;
    if (typeof trozos === 'string') trozos = [{ t: trozos }];
    const palabras = [];
    trozos.forEach((tr) => {
      const f = tr.b ? negrita : (tr.i ? cursiva : fuente);
      String(tr.t).split(/(\s+)/).forEach((w) => { if (w) palabras.push({ w, f }); });
    });
    let linea = [], ancho = 0;
    const lineas = [];
    palabras.forEach((p) => {
      const esp = /^\s+$/.test(p.w);
      const w = p.f.widthOfTextAtSize(esp ? ' ' : p.w, size);
      if (!esp && ancho + w > ANCHO && linea.length) {
        while (linea.length && /^\s+$/.test(linea[linea.length - 1].w)) linea.pop();
        lineas.push(linea); linea = []; ancho = 0;
      }
      if (esp && !linea.length) return;
      linea.push({ w: esp ? ' ' : p.w, f: p.f, ancho: w });
      ancho += w;
    });
    if (linea.length) lineas.push(linea);
    lineas.forEach((l) => {
      espacio(alto);
      const total = l.reduce((s, p) => s + p.ancho, 0);
      let x = centrado ? M + (ANCHO - total) / 2 : M;
      l.forEach((p) => { pagina.drawText(p.w, { x, y: y - size, size, font: p.f, color }); x += p.ancho; });
      y -= alto;
    });
    y -= opt.despues == null ? 8 : opt.despues;
  }
  function titulo(t) {
    espacio(40);
    const size = 22, w = negrita.widthOfTextAtSize(t, size);
    pagina.drawText(t, { x: (A4[0] - w) / 2, y: y - size, size, font: negrita, color: NAVY });
    y -= size + 12;
  }
  function seccion(t) {
    espacio(70);
    y -= 6;
    pagina.drawText(t, { x: M, y: y - 14, size: 14, font: negrita, color: NAVY });
    y -= 22;
    pagina.drawRectangle({ x: M, y, width: 36, height: 2.5, color: AZUL });
    y -= 12;
  }
  // Tabla de dos columnas [[izq, der]]; la primera fila es encabezado.
  function tabla(filas, opt) {
    opt = opt || {};
    const size = 10, alto = 22, c1 = opt.col1 || ANCHO / 2;
    espacio(alto * filas.length + 10);
    filas.forEach((f, i) => {
      const enc = i === 0 && opt.encabezado !== false;
      if (enc) pagina.drawRectangle({ x: M, y: y - alto, width: ANCHO, height: alto, color: rgb(0.95, 0.96, 0.99) });
      pagina.drawLine({ start: { x: M, y: y - alto }, end: { x: M + ANCHO, y: y - alto }, thickness: 0.6, color: LINEA });
      const f1 = enc || f[2] ? negrita : fuente;
      const der = String(f[1]);
      let izq = String(f[0]);
      const cabe = opt.derechaNum ? ANCHO - 28 - f1.widthOfTextAtSize(der, size) : Infinity;
      if (f1.widthOfTextAtSize(izq, size) > cabe) {
        while (f1.widthOfTextAtSize(izq + '…', size) > cabe) izq = izq.slice(0, -1);
        izq = izq.trimEnd() + '…';
      }
      pagina.drawText(izq, { x: M + 8, y: y - 15, size, font: f1, color: enc ? GRIS : NAVY });
      const xd = opt.derechaNum ? M + ANCHO - 8 - f1.widthOfTextAtSize(der, size) : M + c1 + 8;
      pagina.drawText(der, { x: xd, y: y - 15, size, font: f1, color: enc ? GRIS : NAVY });
      y -= alto;
    });
    pagina.drawLine({ start: { x: M + c1, y: y }, end: { x: M + c1, y: y + alto * filas.length }, thickness: opt.derechaNum ? 0 : 0.6, color: LINEA });
    y -= 14;
  }

  nuevaPagina();
  await construir({ parrafo, titulo, seccion, tabla, espacio, nuevaPagina });
  pie();
  return Buffer.from(await doc.save());
}

// ---------- Plantillas ----------
const PLANTILLAS = {
  reunion: {
    nombre: 'Agendar reunión de diagnóstico',
    descripcion: 'Invita al cliente a una reunión de 30 minutos, sin costo, por Google Meet.',
    async armar(lead, extra, nombres = [lead.nombre]) {
      const t = (uno, varios) => (nombres.length > 1 ? varios : uno); // trato de tú o de ustedes
      const asunto = 'Agendemos una conversación · Hito Zero';
      const correo = correoMarca({
        titulo: 'Agendemos una conversación',
        saludo: saludar(nombres),
        parrafos: [
          t('Gracias por tu interés en Hito Zero. Me gustaría invitarte', 'Gracias por su interés en Hito Zero. Me gustaría invitarlos') + ' a una reunión de diagnóstico de 30 minutos, sin costo ni compromiso, para conocer ' + (lead.empresa ? lead.empresa : t('tu empresa', 'su empresa')) + ' y ver juntos cómo ordenar y acelerar ' + t('tu', 'su') + ' proceso comercial con tecnología e inteligencia artificial.',
          'En la reunión revisaremos:',
          { lista: [t('Cómo llegan hoy tus clientes y cómo les haces seguimiento.', 'Cómo llegan hoy sus clientes y cómo les hacen seguimiento.'), 'Dónde se pierden oportunidades o tiempo.', 'Qué mejoras rápidas y qué sistema a medida podrían ' + t('ayudarte.', 'ayudarles.')] },
          'Es por Google Meet (o presencial, si ' + t('estás', 'están') + ' en Osorno). Para coordinar, ' + t('responde este correo con dos o tres horarios que te acomoden', 'respondan este correo con dos o tres horarios que les acomoden') + ' entre lunes y jueves de 9:00 a 17:00 o el viernes de 9:00 a 14:00, o ' + t('escríbeme', 'escríbanme') + ' directamente por WhatsApp:',
          { boton: { texto: 'Coordinar por WhatsApp', url: WHATSAPP_REUNION } },
        ],
        cierre: 'Quedo atento. Saludos cordiales,',
      });
      return { asunto, ...correo, adjuntos: [] };
    },
  },

  seguimiento: {
    nombre: 'Seguimiento de propuesta y otros',
    descripcion: 'Recordatorio de la propuesta; el texto se puede cambiar para cualquier otro tema.',
    async armar(lead, extra, nombres = [lead.nombre]) {
      const t = (uno, varios) => (nombres.length > 1 ? varios : uno); // trato de tú o de ustedes
      const asunto = 'Seguimiento de nuestra propuesta · Hito Zero';
      const correo = correoMarca({
        titulo: 'Seguimiento de nuestra propuesta',
        saludo: saludar(nombres),
        parrafos: [
          t('Te escribo para saber si pudiste revisar la propuesta que te enviamos', 'Les escribo para saber si pudieron revisar la propuesta que les enviamos') + (lead.empresa ? ' para ' + lead.empresa : '') + t(' y si tienes', ' y si tienen') + ' alguna duda o comentario.',
          t('Si te sirve, podemos agendar una llamada breve de 15 minutos para revisarla juntos y ajustar lo que necesites. Solo responde este correo o escríbeme por WhatsApp.',
            'Si les sirve, podemos agendar una llamada breve de 15 minutos para revisarla juntos y ajustar lo que necesiten. Solo respondan este correo o escríbanme por WhatsApp.'),
          { boton: { texto: 'Escribir por WhatsApp', url: WHATSAPP } },
        ],
        cierre: 'Quedo atento. Saludos cordiales,',
      });
      return { asunto, ...correo, adjuntos: [] };
    },
  },

  cotizacion: {
    nombre: 'Cotización',
    descripcion: 'Correo con la cotización en PDF y un enlace para aceptarla en línea. Usa la propuesta del Cotizador o, si no hay, el monto de la ficha.',
    requiere: (lead) => {
      const monto = Number(lead.monto_estimado) || 0;
      if (monto >= MONTO_MINIMO) return null;
      return (monto > 0 ? 'El monto estimado de la ficha es ' + pesos(monto) + ', un monto simbólico.' : 'La ficha no tiene un monto estimado.') +
        ' Para cotizar, escribe el valor real en la ficha o arma una propuesta en el Cotizador.';
    },
    async armar(lead, extra, nombres = [lead.nombre]) {
      const hoy = new Date();
      const numero = extra && extra.numero ? 'HZ-' + new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric' }).format(hoy) + '-' + String(extra.numero).padStart(4, '0') : BORRADOR;
      const vence = new Date(hoy.getTime() + 15 * 86400000);
      const monto = Number(lead.monto_estimado) || 0;
      const t = (uno, varios) => (nombres.length > 1 ? varios : uno); // trato de tú o de ustedes
      const asunto = 'Cotización ' + numero + ' · Hito Zero';
      // Una sola fuente para el PDF y la página donde el cliente la acepta (cotizacion/).
      let contenido = {
        fecha: fechaLarga(hoy),
        vence: fechaLarga(vence),
        empresa: lead.empresa || null,
        contacto: lead.nombre || null,
        servicio: 'Consultoría comercial y desarrollo de un sistema a medida con inteligencia artificial, orientado a ordenar la captación, el seguimiento y el cierre de clientes.',
        etapas: ['Diagnóstico del proceso comercial y de las herramientas actuales.',
          'Diseño de la solución y plan de implementación.',
          'Implementación y puesta en marcha del sistema.',
          'Capacitación del equipo y acompañamiento durante 30 días.'],
        detalle: [['Consultoría y sistema a medida (etapas 1 a 4)', pesos(monto)]],
        total: pesos(monto),
        condiciones: ['Valores en pesos chilenos. Se emite boleta de honorarios.',
          'Forma de pago: 50% al aceptar la cotización y 50% a la entrega.',
          'Validez de la cotización: 15 días, hasta el ' + fechaLarga(vence) + '.',
          'Plazos de implementación según el diagnóstico; se informan antes de iniciar.',
          'Los servicios de terceros (licencias, hosting, mensajería, publicidad) no están incluidos, salvo que se indique.'],
      };
      let total = monto, pendientes = 0;
      // Con una propuesta del cotizador, el detalle, el plan y las condiciones salen de ella.
      if (extra && extra.propuesta) {
        const p = contenidoPropuesta(extra.propuesta, { fecha: contenido.fecha, vence: contenido.vence });
        contenido = { ...p.contenido, empresa: contenido.empresa, contacto: contenido.contacto };
        total = p.monto;
        pendientes = p.pendientes;
      }
      const pdf = await pdfMarca(async ({ parrafo, titulo, seccion, tabla, espacio }) => {
        titulo('Cotización');
        parrafo([{ t: 'N° ' + numero, b: true }, { t: '  ·  Osorno, ' + contenido.fecha }], { centrado: true, despues: 16 });
        seccion('Cliente');
        tabla([
          ['Empresa', lead.empresa || '—'],
          ['Contacto', lead.nombre || '—'],
          ['Correo', lead.correo || '—'],
          ['Teléfono', lead.telefono || '—'],
        ], { encabezado: false, col1: 120 });
        seccion('Servicio propuesto');
        parrafo(contenido.servicio);
        if (contenido.etapas.length) parrafo([{ t: contenido.servicios ? 'Etapas y semanas estimadas:' : 'Etapas incluidas:', b: true }], { despues: 2 });
        contenido.etapas.forEach((e, i) => parrafo((i + 1) + '. ' + e, { despues: contenido.servicios && i === contenido.etapas.length - 1 ? 10 : 0 }));
        (contenido.servicios || []).forEach((x) => {
          espacio(60);
          parrafo([{ t: x.nombre + '. ', b: true }, { t: x.resumen }], { despues: 1 });
          if (x.incluye.length) parrafo('Incluye: ' + x.incluye.join('; ') + '.', { size: 9.5, color: GRIS, despues: 1 });
          if (x.fuera.length) parrafo('No incluye: ' + x.fuera.join('; ') + '.', { size: 9.5, color: GRIS, despues: 1 });
          if (x.aparte) parrafo('Aparte: ' + x.aparte, { size: 9.5, color: GRIS, despues: 1 });
          parrafo('', { despues: 6 });
        });
        seccion(contenido.plan ? 'Pago inicial, una vez' : 'Valor');
        tabla([['Detalle', 'Monto'], ...contenido.detalle, ['Total', contenido.total, true]], { derechaNum: true });
        if (contenido.plan) {
          seccion('Pago mensual');
          tabla([[contenido.plan.nombre, 'Cada mes'], ...contenido.plan.detalle, ['Total mensual', contenido.plan.valor, true]], { derechaNum: true });
          if (contenido.plan.incluye.length) parrafo('El plan incluye: ' + contenido.plan.incluye.join('; ') + '.', { despues: 2 });
          parrafo(contenido.plan.inicio);
          if (contenido.planes.length) {
            seccion('Comparación de planes');
            contenido.planes.forEach((x) => { espacio(50); parrafo([{ t: x.nombre + (x.elegido ? ' (propuesto)' : '') + ', ' + x.valor + ' al mes. ', b: true }, { t: x.incluye.join('; ') + '.' }], { despues: 4 }); });
            parrafo('Cada valor ya suma los servicios mensuales que ese plan no cubre. Esta cotización considera el plan propuesto. Para cambiarlo, pídalo antes de aceptar.', { size: 9.5, color: GRIS });
          }
        }
        seccion('Condiciones');
        contenido.condiciones.forEach((l) => parrafo('• ' + l, { despues: 2 }));
        seccion('Aceptación');
        parrafo('Para aceptar la cotización N° ' + numero + ', use el botón “Ver y aceptar la cotización” del correo de envío, o responda ese correo confirmándola.');
        parrafo([{ t: FIRMA.nombre, b: true }], { despues: 0 });
        parrafo('Hito Zero · ' + FIRMA.correo + ' · +56 9 2189 0707', { color: GRIS, size: 9.5 });
      });
      const correo = correoMarca({
        titulo: t('Tu cotización está lista', 'Su cotización está lista'),
        saludo: saludar(nombres),
        parrafos: [
          'Gracias por la conversación. ' + t('Te', 'Les') + ' adjunto la cotización N° ' + numero + (lead.empresa ? ' para ' + lead.empresa : '') + ', con el detalle del servicio, el valor y las condiciones.',
          'La cotización tiene una validez de 15 días. ' + t('Puedes revisarla, hacer una consulta o aceptarla en línea aquí:', 'Pueden revisarla, hacer una consulta o aceptarla en línea aquí:'),
          { boton: { texto: 'Ver y aceptar la cotización', url: enlaceCotizacion(extra && extra.token) } },
          t('Si quieres ajustar algo o conversarla, responde este correo.', 'Si quieren ajustar algo o conversarla, respondan este correo.'),
        ],
      });
      return {
        asunto, ...correo, adjuntos: [{ nombre: 'Cotizacion-' + numero + '-Hito-Zero.pdf', contenido: pdf }], numero, monto: total, pendientes,
        cotizacion: { contenido, vence: new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(vence) },
      };
    },
  },

  // Se arma siempre desde una propuesta del cotizador (ver contrato.js). Va sin firmar: es un borrador.
  contrato: {
    nombre: 'Contrato de servicios',
    descripcion: 'Correo con el contrato en PDF, armado desde una propuesta del cotizador.',
    async armar(lead, extra, nombres = [lead.nombre]) {
      const t = (uno, varios) => (nombres.length > 1 ? varios : uno); // trato de tú o de ustedes
      const k = armarContrato(extra.propuesta, lead, new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()));
      const d = k.datos, blanco = (v, largo) => v || '_'.repeat(largo);
      const pdf = await pdfMarca(async ({ parrafo, titulo, seccion, tabla, espacio }) => {
        titulo('Contrato de servicios');
        parrafo([{ t: 'Hito Zero', b: true }, { t: ' y ' }, { t: d.razon_social || 'La Empresa', b: true }], { centrado: true, despues: 14 });
        seccion('Comparecencia');
        parrafo('En Osorno, a ' + k.fecha + ', comparecen:');
        parrafo([{ t: 'Por una parte', b: true }, { t: ', don ' + FIRMA.nombre + ', cédula nacional de identidad N° ' + FIRMA.rut + ', con domicilio en ' + FIRMA.domicilio + ', correo electrónico ' + FIRMA.correo + ', quien actúa bajo el nombre de fantasía ' }, { t: 'Hito Zero', b: true }, { t: ' (en adelante, “Hito Zero”).' }]);
        parrafo([{ t: 'Y por otra parte', b: true }, { t: ', ' + blanco(d.razon_social, 30) + ', rol único tributario N° ' + blanco(d.rut, 14) + ', representada por ' + blanco(d.representante, 30) + ', cédula nacional de identidad N° ' + blanco(d.ci, 14) + ', con domicilio en ' + blanco(d.domicilio, 30) + ', comuna de ' + blanco(d.comuna, 14) + ', correo electrónico ' + blanco(k.correo, 24) + ' (en adelante, “la Empresa”).' }]);
        parrafo('Hito Zero y la Empresa se denominarán conjuntamente “las Partes”, y acuerdan lo siguiente.');
        seccion('Condiciones comerciales');
        tabla([['Condición', 'Detalle'], ...k.condiciones], { col1: 200 });
        parrafo([{ t: 'Etapas y semanas estimadas, contadas desde el inicio: ', b: true }, { t: k.etapas.join(' ') }]);
        espacio(130); // el título no queda solo al final de la página
        seccion('Servicios contratados');
        k.servicios.forEach((x) => {
          espacio(50);
          parrafo([{ t: x.nombre + '. ', b: true }, { t: x.incluye.length ? 'Incluye: ' + x.incluye.join('; ') + '.' : x.resumen }], { despues: x.aparte || x.fuera.length ? 1 : 6 });
          if (x.fuera.length) parrafo('No incluye: ' + x.fuera.join('; ') + '.', { size: 9.5, color: GRIS, despues: x.aparte ? 1 : 6 });
          if (x.aparte) parrafo('Aparte: ' + x.aparte, { size: 9.5, color: GRIS, despues: 6 });
        });
        if (k.plan && k.plan.incluye.length) parrafo([{ t: k.plan.nombre + ', cada mes. ', b: true }, { t: 'Incluye: ' + k.plan.incluye.join('; ') + '.' }]);
        seccion('Cláusulas');
        k.clausulas.forEach((c, i) => {
          const partes = c.texto.split('\n');
          espacio(50);
          parrafo([{ t: ordinal(i) + '. ' + (c.titulo ? c.titulo + '. ' : ''), b: true }, { t: partes[0] }], partes.length > 1 ? { despues: 3 } : {});
          partes.slice(1).forEach((p, j) => parrafo(p, j === partes.length - 2 ? {} : { despues: 3 }));
        });
        espacio(210);
        seccion('Firmas');
        parrafo('En señal de aceptación, las Partes firman este contrato.', { despues: 34 });
        tabla([
          ['Hito Zero', 'La Empresa'],
          ['Firma: ' + '_'.repeat(28), 'Firma: ' + '_'.repeat(28)],
          [FIRMA.nombre, blanco(d.representante, 30)],
          ['C.I. N° ' + FIRMA.rut, 'C.I. N° ' + blanco(d.ci, 20)],
          ['Fecha: ____/____/________', 'Fecha: ____/____/________'],
        ]);
      });
      const correo = correoMarca({
        titulo: 'Contrato de servicios',
        saludo: saludar(nombres),
        parrafos: [
          t('Te', 'Les') + ' adjunto el contrato de servicios' + (lead.empresa ? ' para ' + lead.empresa : '') + ', con lo que conversamos: los servicios, los valores, los plazos y las condiciones.',
          'Para avanzar:',
          { lista: t(['Revisa que los datos de la empresa y del representante estén correctos.', 'Si algo no calza con lo conversado, responde este correo y lo ajustamos.', 'Si está todo bien, fírmalo y envíamelo de vuelta por este medio. Te responderé con la copia firmada por ambas partes.'],
            ['Revisen que los datos de la empresa y del representante estén correctos.', 'Si algo no calza con lo conversado, respondan este correo y lo ajustamos.', 'Si está todo bien, fírmenlo y envíenmelo de vuelta por este medio. Les responderé con la copia firmada por ambas partes.']) },
        ],
      });
      return {
        asunto: 'Contrato de servicios · Hito Zero', ...correo, adjuntos: [{ nombre: 'Contrato-de-servicios-Hito-Zero.pdf', contenido: pdf }],
        monto: k.monto, pendientes: k.pendientes,
        contrato: { datos: k.datos, clausulas: k.clausulas, base: k.base, editado: k.editado, faltan: ['razon_social', 'rut', 'representante', 'ci', 'domicilio', 'comuna'].filter((x) => !d[x]) },
      };
    },
  },

  nda: {
    nombre: 'Acuerdo de confidencialidad',
    descripcion: 'Correo con el acuerdo de confidencialidad recíproco en PDF, firmado por Hito Zero.',
    async armar(lead, extra, nombres = [lead.nombre]) {
      const hoy = new Date();
      const t = (uno, varios) => (nombres.length > 1 ? varios : uno); // trato de tú o de ustedes
      const blanco = '______________________________';
      const corto = '______________';
      const asunto = 'Acuerdo de confidencialidad · Hito Zero';
      const pdf = await pdfMarca(async ({ parrafo, titulo, seccion, tabla }) => {
        titulo('Acuerdo de confidencialidad');
        parrafo([{ t: 'Hito Zero', b: true }, { t: ' y ' }, { t: lead.empresa || 'La Empresa', b: true }], { centrado: true, despues: 2 });
        parrafo([{ t: 'Acuerdo recíproco · Instrumento privado para firma electrónica conforme a la Ley N° 19.799', i: true }], { centrado: true, size: 10, despues: 14 });
        seccion('Comparecencia');
        parrafo('En Osorno, a ' + fechaLarga(hoy) + ', comparecen:');
        parrafo([{ t: 'Por una parte', b: true }, { t: ', don ' + FIRMA.nombre + ', chileno, cédula nacional de identidad N° ' + FIRMA.rut + ', con domicilio en ' + FIRMA.domicilio + ', quien actúa bajo el nombre de fantasía ' }, { t: 'Hito Zero', b: true }, { t: ', consultoría comercial y sistemas a medida con inteligencia artificial (en adelante, “Hito Zero” o “el Consultor”).' }]);
        parrafo([{ t: 'Y por otra parte', b: true }, { t: ', ' + (lead.empresa || blanco) + ' (razón social), rol único tributario N° ' + corto + ', representada por don/doña ' + blanco + ', cédula nacional de identidad N° ' + corto + ', ambos con domicilio en ' + blanco + ', comuna de ' + corto + ' (en adelante, “la Empresa”).' }]);
        parrafo('Hito Zero y la Empresa se denominarán conjuntamente “las Partes” e individualmente “la Parte”. Las Partes, mayores de edad y con plena capacidad para obligarse, acuerdan el siguiente acuerdo de confidencialidad (en adelante, “el Acuerdo”).');
        seccion('Antecedentes');
        parrafo('Las Partes se encuentran evaluando y desarrollando una relación de colaboración consistente en el diagnóstico de sus procesos comerciales y operativos y, eventualmente, la asesoría, el diseño y el desarrollo de soluciones tecnológicas a medida (en adelante, “el Proyecto”).');
        parrafo('Para ello, cada Parte podrá entregar a la otra información de carácter reservado. Las Partes suscriben este Acuerdo con el objeto de proteger dicha información y establecer las condiciones bajo las cuales podrá ser utilizada.');
        seccion('Cláusulas');
        CLAUSULAS_NDA.forEach(([t, c]) => parrafo([{ t: t + ' ', b: true }, { t: c }]));
        seccion('Firmas');
        parrafo('En señal de aceptación, las Partes firman el presente Acuerdo.', { despues: 10 });
        tabla([
          ['Hito Zero', 'La Empresa'],
          ['Firmado electrónicamente por ' + FIRMA.nombre, blanco],
          [FIRMA.nombre, 'Nombre: ' + '____________________'],
          ['C.I. N° ' + FIRMA.rut, 'C.I. N° ' + '____________________'],
          ['En representación de Hito Zero', 'p.p. ' + '____________________'],
          ['Fecha: ' + fechaCorta(hoy), 'Fecha: ____/____/________'],
        ], { col1: 260 });
      });
      const correo = correoMarca({
        titulo: 'Acuerdo de confidencialidad',
        saludo: saludar(nombres),
        parrafos: [
          'Para avanzar con tranquilidad en el diagnóstico, ' + t('te', 'les') + ' adjunto nuestro acuerdo de confidencialidad recíproco, ya firmado por Hito Zero. Protege la información que ambas partes compartan durante el proyecto, incluido el uso responsable de herramientas de inteligencia artificial.',
          'Para firmarlo:',
          { lista: t(['Completa los datos de la empresa y del representante.', 'Fírmalo de forma electrónica o a mano y escanéalo.', 'Respóndeme este correo con el documento firmado.'],
            ['Completen los datos de la empresa y del representante.', 'Fírmenlo de forma electrónica o a mano y escanéenlo.', 'Respóndanme este correo con el documento firmado.']) },
          t('Si tienes', 'Si tienen') + ' cualquier duda sobre el acuerdo, conversemos.',
        ],
      });
      return { asunto, ...correo, adjuntos: [{ nombre: 'Acuerdo-de-confidencialidad-Hito-Zero.pdf', contenido: pdf }] };
    },
  },
};

const CLAUSULAS_NDA = [
  ['Primera. Información Confidencial.', 'Se entenderá por Información Confidencial toda información, cualquiera sea su forma o soporte, que una Parte (“Parte Reveladora”) entregue o ponga a disposición de la otra (“Parte Receptora”) con ocasión del Proyecto. Incluye, sin que la enumeración sea taxativa: información financiera, comercial, contable y tributaria; bases de datos de clientes y proveedores; precios, márgenes, tasas y condiciones comerciales; procesos, metodologías y estrategias; documentos, planillas, correos y grabaciones; y desarrollos de software, código fuente, diseños y arquitectura de sistemas.'],
  ['Segunda. Exclusiones.', 'No se considerará Información Confidencial aquella que la Parte Receptora pueda acreditar que: (a) era de dominio público al momento de su entrega o lo sea posteriormente sin culpa de la Parte Receptora; (b) ya obraba legítimamente en su poder antes de recibirla; (c) fue recibida de un tercero sin obligación de reserva; o (d) fue desarrollada en forma independiente, sin uso de la Información Confidencial.'],
  ['Tercera. Obligaciones de la Parte Receptora.', 'La Parte Receptora se obliga a: (a) mantener la Información Confidencial en estricta reserva; (b) utilizarla exclusivamente para los fines del Proyecto; (c) no divulgarla, copiarla ni reproducirla sino en la medida necesaria para el Proyecto; (d) darla a conocer solo a aquellos dependientes, asesores o colaboradores que necesiten conocerla para el Proyecto, quienes deberán estar sujetos a obligaciones de confidencialidad equivalentes, respondiendo la Parte Receptora por su cumplimiento; y (e) aplicar medidas de seguridad razonables, no inferiores a las que utiliza para proteger su propia información reservada.'],
  ['Cuarta. Uso de herramientas tecnológicas e inteligencia artificial.', 'La Empresa reconoce que Hito Zero presta sus servicios utilizando plataformas tecnológicas en la nube y herramientas de inteligencia artificial. Hito Zero podrá procesar Información Confidencial en dichas herramientas únicamente para ejecutar el Proyecto, y se obliga a: (a) utilizar proveedores que mantengan compromisos de confidencialidad y seguridad de la información; (b) no autorizar que la Información Confidencial sea utilizada por dichos proveedores para entrenar modelos de inteligencia artificial, en la medida en que el proveedor permita esa configuración; (c) mantener la información en cuentas con acceso restringido y protegido; y (d) no grabar reuniones sin el consentimiento previo y expreso de la Empresa.'],
  ['Quinta. Datos personales.', 'Si la Información Confidencial contiene datos personales, la Parte Receptora los tratará conforme a la Ley N° 19.628 sobre Protección de la Vida Privada y sus modificaciones, únicamente para los fines del Proyecto, y adoptará las medidas de seguridad necesarias para evitar su pérdida, uso indebido o acceso no autorizado.'],
  ['Sexta. Requerimiento de autoridad.', 'Si la Parte Receptora es requerida por resolución judicial o de autoridad competente para revelar Información Confidencial, deberá informarlo a la Parte Reveladora a la brevedad, en cuanto la ley lo permita, y revelar solo la información estrictamente requerida.'],
  ['Séptima. Propiedad.', 'Toda la Información Confidencial es y seguirá siendo de propiedad de la Parte Reveladora. Este Acuerdo no otorga licencia ni derecho alguno sobre ella, ni sobre marcas, metodologías o desarrollos de la otra Parte, salvo lo que las Partes pacten expresamente por escrito.'],
  ['Octava. Vigencia.', 'Este Acuerdo rige desde su firma y se mantendrá vigente mientras dure la relación entre las Partes. Las obligaciones de confidencialidad subsistirán por un plazo de tres (3) años contados desde el término de dicha relación, cualquiera sea su causa.'],
  ['Novena. Devolución y eliminación.', 'Al término del Proyecto, o en cualquier momento a solicitud escrita de la Parte Reveladora, la Parte Receptora deberá devolver o eliminar la Información Confidencial y sus copias, incluidas las almacenadas en medios digitales y servicios en la nube, dentro de diez (10) días hábiles, y confirmarlo por escrito. Se exceptúan las copias que deban conservarse por obligación legal, las que seguirán sujetas a este Acuerdo.'],
  ['Décima. Incumplimiento.', 'El incumplimiento de este Acuerdo facultará a la Parte afectada para exigir la indemnización de los perjuicios causados, conforme a las reglas generales, sin perjuicio de las demás acciones que correspondan.'],
  ['Undécima. Ausencia de otras obligaciones.', 'Este Acuerdo no obliga a las Partes a celebrar ningún contrato posterior ni constituye sociedad, mandato o relación laboral entre ellas.'],
  ['Duodécima. Ley aplicable y domicilio.', 'Este Acuerdo se rige por las leyes de la República de Chile. Para todos los efectos legales, las Partes fijan domicilio en la comuna de Osorno y se someten a la competencia de sus tribunales ordinarios de justicia.'],
  ['Decimotercera. Firma electrónica y ejemplares.', 'Las Partes acuerdan que este Acuerdo podrá suscribirse mediante firma electrónica, simple o avanzada, conforme a la Ley N° 19.799 sobre documentos electrónicos, firma electrónica y servicios de certificación de dicha firma, la que tendrá la misma validez que la firma manuscrita. Podrá firmarse en ejemplares separados, que en conjunto constituirán un solo instrumento.'],
];

function catalogo() {
  return Object.keys(PLANTILLAS).map((id) => ({ id, nombre: PLANTILLAS[id].nombre, descripcion: PLANTILLAS[id].descripcion, adjunto: ['cotizacion', 'nda', 'contrato'].includes(id) }));
}

module.exports = { PLANTILLAS, catalogo, escapar, armarCorreo, leerEdicion, aplicarEdicion };
