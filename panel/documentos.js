// Sección "Plantillas" del panel (hitozero.cl/panel/documentos.html).
// Elige cliente y plantilla, revisa la vista previa (generada por /api/documento con
// el mismo formato que se envía), cambia el asunto o el texto si hace falta, elige quién lo recibe (contacto principal y socios) y envía.
// Acepta ?lead=<id>, ?plantilla=<id> y ?propuesta=<id> para abrir con todo ya elegido.
// La cotización puede armarse con el monto de la ficha o con una propuesta del cotizador. El contrato, solo con una propuesta:
// sus datos y cláusulas se editan aquí y se guardan en propuestas.contrato.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TZ = 'America/Santiago';
  var PLANTILLAS = [
    { id: 'reunion', nombre: 'Agendar reunión de diagnóstico', desc: 'Invitación a una reunión de 30 minutos por Google Meet, sin costo.' },
    { id: 'cotizacion', nombre: 'Cotización', desc: 'Correo + PDF con número correlativo y enlace para aceptarla en línea. Usa la propuesta del Cotizador o, si no hay, el monto de la ficha.', pdf: true },
    { id: 'contrato', nombre: 'Contrato de servicios', desc: 'Correo + PDF del contrato, armado desde una propuesta del Cotizador. Puedes cambiar las cláusulas.', pdf: true },
    { id: 'nda', nombre: 'Acuerdo de confidencialidad', desc: 'Correo + PDF del acuerdo recíproco, firmado por Hito Zero.', pdf: true },
    { id: 'seguimiento', nombre: 'Seguimiento de propuesta y otros', desc: 'Recordatorio de la propuesta, o cualquier otro tema: cambia el texto en la vista previa.' }
  ];
  var NOMBRES = {};
  PLANTILLAS.forEach(function (p) { NOMBRES[p.id] = p.nombre; });

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var leads = [], leadActual = null, plantilla = null, vistaOk = false, borrador = null, urlsPdf = [], pedidoVista = 0;
  var propuestaVista = ''; // la que se muestra, para volver a ella si no se descartan los cambios
  var contrato = null; // datos y cláusulas del contrato en pantalla
  var pendientes = 0; // valores del cotizador sin aprobar en la propuesta elegida
  var reemplaza = []; // cotizaciones abiertas que la nueva dejará sin efecto
  var original = null, enviado = null; // correo tal como salió de la plantilla y último texto enviado (JSON)
  var fmtPesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
  var fmtFechaHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });

  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (hijos || []).forEach(function (h) { if (h != null) n.appendChild(typeof h === 'string' ? document.createTextNode(h) : h); });
    return n;
  }
  function mensaje(t, tipo) { var m = $('doc-msg'); m.textContent = t || ''; m.className = 'msg' + (tipo ? ' ' + tipo : ''); }
  function etiquetaLead(l) { return l.nombre + (l.empresa ? ' · ' + l.empresa : ''); }

  async function token() {
    var s = await db.auth.getSession();
    return s.data && s.data.session ? s.data.session.access_token : '';
  }
  async function api(datos) {
    var r = await fetch('/api/documento', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await token()) },
      body: JSON.stringify(datos)
    });
    var j = await r.json().catch(function () { return { ok: false, error: 'Respuesta inválida del servidor (' + r.status + ')' }; });
    if (!r.ok || !j.ok) throw new Error(j.error || ('Error ' + r.status));
    return j;
  }

  // ---------- Clientes ----------
  function pintarLeads() {
    var filtro = $('buscar').value.trim().toLowerCase();
    var sel = $('lead');
    while (sel.firstChild) sel.removeChild(sel.firstChild);
    leads.filter(function (l) { return !filtro || etiquetaLead(l).toLowerCase().indexOf(filtro) >= 0; })
      .forEach(function (l) {
        var o = el('option', { value: l.id, text: etiquetaLead(l) });
        if (leadActual && leadActual.id === l.id) o.selected = true;
        sel.appendChild(o);
      });
  }
  function elegirLead(id, propuesta) {
    leadActual = leads.filter(function (l) { return l.id === id; })[0] || null;
    $('para').value = leadActual && leadActual.correo ? leadActual.correo : '';
    pintarDestinatarios();
    if (propuesta !== undefined) { actualizarVista(); return; }
    // La cotización se arma desde la propuesta del cliente: se espera a saber si tiene una.
    detenerVista();
    if (leadActual && plantilla) $('vista-vacia').textContent = 'Preparando vista previa…';
    cargarPropuestas().then(function (falla) {
      if (falla === null) return; // eligió a otro cliente mientras cargaba
      actualizarVista();
      if (falla) mensaje(falla, 'error');
    });
  }

  // ---------- Propuestas del cotizador ----------
  // Deja elegida la pedida o, si no, la más reciente. Devuelve null si ya cambió el cliente, o el texto de la falla.
  async function cargarPropuestas(elegida) {
    var sel = $('propuesta'), lead = leadActual;
    while (sel.options.length > 1) sel.remove(1);
    propuestaVista = '';
    mostrarPropuestas();
    if (!lead) return '';
    var r = await db.from('propuestas').select('id,titulo,total_inicial,total_mensual').eq('lead_id', lead.id).order('updated_at', { ascending: false });
    if (lead !== leadActual) return null;
    // Sin cotizador instalado (la tabla no existe), queda solo el monto de la ficha.
    if (r.error) return /^(PGRST205|42P01)$/.test(r.error.code) ? '' : 'No se pudieron cargar las propuestas del Cotizador. Recarga la página antes de enviar una cotización.';
    r.data.forEach(function (p) { sel.appendChild(el('option', { value: p.id, 'data-titulo': p.titulo, text: p.titulo + ' (' + valores(fmtPesos.format(p.total_inicial), +p.total_mensual ? fmtPesos.format(p.total_mensual) : '') + ')' })); });
    if (elegida) sel.value = elegida;
    if (sel.selectedIndex < 1) sel.selectedIndex = r.data.length ? 1 : 0;
    mostrarPropuestas();
    return '';
  }
  function valores(inicial, mensual) { return inicial + (mensual ? ' inicial y ' + mensual + ' al mes' : ''); }
  // De dónde salen los valores de la cotización que se está viendo.
  function origen() {
    var c = borrador.cotizacion.contenido, sel = $('propuesta'), id = propuestaElegida(), otras = sel.options.length - 1 - (id ? 1 : 0);
    return el('p', { class: 'origen' }, [
      el('strong', { text: valores(c.total, c.plan && c.plan.valor) + '. ' }),
      id ? 'Usa tu propuesta del Cotizador “' + sel.selectedOptions[0].dataset.titulo + '”.' + (otras ? ' Este cliente tiene ' + (otras === 1 ? 'otra guardada' : 'otras ' + otras + ' guardadas') + ': puedes cambiarla en “Desde dónde se arma”.' : '')
        : 'Cotización general, con el monto estimado de la ficha.' + (otras ? ' Este cliente tiene ' + (otras === 1 ? 'una propuesta guardada' : otras + ' propuestas guardadas') + ' en el Cotizador que no se está usando.' : '')
    ]);
  }
  function mostrarPropuestas() {
    var sel = $('propuesta'), contrato = plantilla === 'contrato';
    $('campo-propuesta').hidden = (plantilla !== 'cotizacion' && !contrato) || sel.options.length < 2;
    sel.options[0].hidden = sel.options[0].disabled = contrato; // el contrato no sale del monto de la ficha
    if (contrato && !sel.value && sel.options.length > 1) sel.selectedIndex = 1;
    propuestaVista = sel.value;
  }
  function propuestaElegida() { return plantilla === 'cotizacion' || plantilla === 'contrato' ? $('propuesta').value || null : null; }

  // ---------- Destinatarios ----------
  // Sin socios se ve solo el correo del cliente. Con socios, todos parten marcados y se puede quitar a alguno.
  function pintarDestinatarios() {
    var socios = (leadActual && leadActual.contactos_adicionales) || [];
    var cont = $('para-socios'), incluir = $('para-incluir');
    cont.textContent = '';
    incluir.hidden = !socios.length;
    incluir.checked = !socios.length || !!leadActual.correo;
    $('para-nombre').textContent = socios.length ? leadActual.nombre + ' (contacto principal)' : 'Correo del cliente';
    socios.forEach(function (s) {
      var c = el('input', { type: 'checkbox', value: s.correo });
      c.checked = true;
      c.addEventListener('change', cambiarDestinatarios);
      cont.appendChild(el('label', { class: 'destinatario socio-doc' }, [c, el('span', null, [
        el('strong', { text: s.nombre }), el('span', { class: 'muted', text: s.correo })
      ])]));
    });
    $('para-ayuda').textContent = socios.length ? 'Desmarca a quien no deba recibirlo. Es un solo correo: todos ven quiénes lo recibieron.' : '';
  }
  // Lo que recibe /api/documento; correos = lista final sin repetidos, para confirmar.
  function destinatarios() {
    var principal = $('para-incluir').checked, para = $('para').value.trim().toLowerCase();
    var socios = Array.prototype.map.call($('para-socios').querySelectorAll('input:checked'), function (c) { return c.value; });
    return {
      para: para, socios: socios, sin_principal: !principal,
      correos: (principal ? [para] : []).concat(socios.filter(function (c) { return !principal || c !== para; }))
    };
  }

  // ---------- Plantillas ----------
  function pintarPlantillas() {
    var cont = $('plantillas');
    PLANTILLAS.forEach(function (p) {
      var input = el('input', { type: 'radio', name: 'plantilla', value: p.id });
      input.addEventListener('change', async function () {
        if (await puedeDescartar()) { plantilla = p.id; mostrarPropuestas(); actualizarVista(); return; }
        input.checked = false;
        var antes = cont.querySelector('input[value="' + plantilla + '"]');
        if (antes) antes.checked = true;
      });
      cont.appendChild(el('label', { class: 'plantilla' }, [input, el('span', null, [
        el('strong', { text: p.nombre + (p.pdf ? ' (PDF)' : '') }), el('span', { class: 'muted', text: p.desc })
      ])]));
    });
  }

  // ---------- Vista previa ----------
  function limpiarVista() {
    urlsPdf.forEach(function (u) { URL.revokeObjectURL(u); });
    urlsPdf = [];
    borrador = null;
    $('vista-adjuntos').textContent = '';
    original = enviado = null;
    $('vista-asunto').value = '';
    $('vista-editar').hidden = true;
    $('btn-original').hidden = true;
    $('vista-correo').hidden = true;
    $('vista-vacia').hidden = false;
  }
  // Lo que se veía ya no corresponde: no se puede enviar hasta que esté la nueva.
  function detenerVista() {
    vistaOk = false;
    $('btn-enviar').disabled = true;
    limpiarVista();
    mensaje('');
    return ++pedidoVista;
  }
  async function actualizarVista() {
    var pedido = detenerVista();
    if (!leadActual || !plantilla) return;
    var d = destinatarios();
    contrato = null;
    if (d.sin_principal && !d.socios.length) { $('vista-vacia').textContent = 'Elige al menos un destinatario.'; return; }
    $('vista-vacia').textContent = 'Preparando vista previa…';
    try {
      var j = await api({ accion: 'vista', plantilla: plantilla, lead_id: leadActual.id, para: d.para, socios: d.socios, sin_principal: d.sin_principal, propuesta_id: propuestaElegida() });
      if (pedido !== pedidoVista) return; // cambió la selección
      $('vista-asunto').value = j.asunto;
      reemplaza = j.reemplaza || [];
      pendientes = j.pendientes || 0;
      contrato = j.contrato;
      borrador = j.borrador ? { cotizacion: j.borrador, pdf: j.adjuntos[0].base64 } : null;
      // <base>: un clic en los enlaces del correo no reemplaza la vista previa. El sandbox bloquea la ventana nueva: la abre abrirEnlace.
      $('vista-correo').srcdoc = j.html.replace('<body', '<head><base target="_blank">' + ESTILO_EDICION + '</head><body');
      $('vista-correo').hidden = false;
      $('vista-editar').hidden = false;
      $('vista-vacia').hidden = true;
      (j.adjuntos || []).forEach(function (a) {
        var bytes = Uint8Array.from(atob(a.base64), function (c) { return c.charCodeAt(0); });
        var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        urlsPdf.push(url);
        $('vista-adjuntos').appendChild(el('a', { href: url, target: '_blank', rel: 'noopener', class: 'adjunto', text: '📎 ' + a.nombre + ' (ver PDF)' }));
      });
      if (borrador) {
        var ver = el('button', { type: 'button', class: 'btn btn-sm', text: 'Ver la página del cliente' });
        ver.addEventListener('click', verComoCliente);
        $('vista-adjuntos').prepend(origen());
        $('vista-adjuntos').append(ver, el('p', { class: 'muted', text: 'El botón del correo abre esa página. Aquí se muestra como borrador, sin enviar ni aceptar nada. El número definitivo se asigna al enviar; después, en la ficha verás si el cliente la abrió.' }));
      }
      if (contrato) pintarContrato();
      vistaOk = true;
      $('btn-enviar').disabled = false;
    } catch (e) {
      if (pedido !== pedidoVista) return;
      $('vista-vacia').textContent = e.message;
      if (plantilla === 'cotizacion') $('vista-vacia').append(' ', el('a', { href: '/panel/#/lead/' + leadActual.id, text: 'Abrir la ficha' }), ' · ', el('a', { href: '/panel/cotizador.html', text: 'Abrir el Cotizador' }));
    }
  }

  // ---------- Contrato ----------
  var DATOS_CONTRATO = [['fecha', 'Fecha del contrato', 'date'], ['razon_social', 'Razón social'], ['rut', 'RUT de la empresa'], ['representante', 'Representante'], ['ci', 'Cédula del representante'], ['domicilio', 'Domicilio'], ['comuna', 'Comuna']];
  function pintarContrato() {
    var b = el('button', { type: 'button', class: 'btn btn-sm', text: 'Editar contrato' });
    b.addEventListener('click', async function () { if (await puedeDescartar()) editarContrato(); });
    $('vista-adjuntos').append(b, el('p', { class: 'aviso-contrato' }, [
      el('strong', { text: 'Borrador: debe revisarlo un abogado antes de usarlo con un cliente. ' }),
      (contrato.editado ? 'Las cláusulas tienen cambios tuyos. ' : '') + (contrato.faltan.length ? 'Faltan datos de la empresa; saldrán como líneas para completar. ' : '') + 'Los servicios, montos y plazos se cambian en el Cotizador.'
    ]));
  }
  function editarContrato() {
    var id = propuestaElegida(), campos = {}, lista = el('div', { class: 'clausulas' });
    var dlg = el('dialog', { class: 'dialogo dialogo-contrato', 'aria-labelledby': 't-contrato' });
    var grilla = el('div', { class: 'datos-contrato' }, DATOS_CONTRATO.map(function (c) {
      var n = campos[c[0]] = el('input', { type: c[2] || 'text', maxlength: '200', autocomplete: 'off' });
      n.value = contrato.datos[c[0]] || '';
      return el('label', null, [c[1], n]);
    }));
    function clausula(c) {
      var titulo = el('input', { type: 'text', maxlength: '120', 'aria-label': 'Título de la cláusula' }), cuerpo = el('textarea', { rows: '5', maxlength: '6000', 'aria-label': 'Texto de la cláusula' });
      titulo.value = c.titulo; cuerpo.value = c.texto;
      var quitar = el('button', { type: 'button', class: 'btn-link', text: 'Quitar' });
      var caja = el('div', { class: 'clausula' }, [el('div', { class: 'clausula-cab' }, [el('span', { class: 'n', 'aria-hidden': 'true' }), titulo, quitar]), cuerpo]);
      quitar.addEventListener('click', function () { caja.remove(); });
      return caja;
    }
    function pintar(cs) { lista.textContent = ''; cs.forEach(function (c) { lista.appendChild(clausula(c)); }); }
    pintar(contrato.clausulas);
    function leer() {
      return Array.prototype.map.call(lista.children, function (n) { return { titulo: n.querySelector('input').value.trim(), texto: n.querySelector('textarea').value.replace(/\r\n?/g, '\n').trim() }; })
        .filter(function (c) { return c.titulo || c.texto; });
    }
    function estado() { return JSON.stringify([DATOS_CONTRATO.map(function (c) { return campos[c[0]].value.trim(); }), leer()]); }
    var agregar = el('button', { type: 'button', class: 'btn-link', text: '+ Agregar cláusula' });
    agregar.addEventListener('click', function () { var n = clausula({ titulo: '', texto: '' }); lista.appendChild(n); n.querySelector('input').focus(); });
    var restaurar = el('button', { type: 'button', class: 'btn-link', text: 'Volver a las cláusulas originales' });
    restaurar.addEventListener('click', function () { pintar(contrato.base); aviso.textContent = 'Volviste a las cláusulas originales. Se aplica al guardar.'; aviso.className = 'msg'; });
    var aviso = el('p', { class: 'msg', role: 'status' }), guardar = el('button', { type: 'submit', class: 'btn btn-sm', text: 'Guardar contrato' });
    var cancelar = el('button', { type: 'button', class: 'btn-link', text: 'Cancelar' });
    var form = el('form', { class: 'stack' }, [
      el('h2', { id: 't-contrato', text: 'Editar contrato' }),
      el('p', { class: 'muted', text: 'Los cambios valen solo para este cliente. Las cláusulas se numeran solas.' }),
      grilla, el('h3', { text: 'Cláusulas' }), lista, el('div', { class: 'acciones' }, [agregar, restaurar]),
      el('div', { class: 'acciones pie-contrato' }, [guardar, cancelar, aviso])
    ]);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var clausulas = leer(), datos = {};
      if (!clausulas.length) { aviso.textContent = 'El contrato necesita al menos una cláusula.'; aviso.className = 'msg error'; return; }
      DATOS_CONTRATO.forEach(function (c) { datos[c[0]] = campos[c[0]].value.trim(); });
      // Sin cambios en las cláusulas no se guarda copia: así recibe las mejoras del contrato base.
      var iguales = JSON.stringify(clausulas) === JSON.stringify(contrato.base);
      guardar.disabled = true;
      aviso.textContent = 'Guardando…'; aviso.className = 'msg';
      var r = await db.from('propuestas').update({ contrato: { datos: datos, clausulas: iguales ? null : clausulas } }).eq('id', id).select('id').single();
      guardar.disabled = false;
      if (r.error) { aviso.textContent = 'No se pudo guardar: ' + r.error.message; aviso.className = 'msg error'; return; }
      dlg.close();
      actualizarVista();
    });
    var inicial = estado();
    function cerrar(e) { if (e) e.preventDefault(); if (estado() === inicial || window.confirm('Hay cambios sin guardar en el contrato. ¿Quieres descartarlos?')) dlg.close(); }
    cancelar.addEventListener('click', function () { cerrar(); });
    dlg.addEventListener('cancel', cerrar);
    dlg.addEventListener('close', function () { dlg.remove(); });
    dlg.appendChild(form);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // ---------- Edición del correo ----------
  // Se escribe directamente sobre la vista previa: el título y el cuerpo quedan editables; el logo,
  // el botón (se puede borrar) y la firma, no. Al servidor viaja solo texto, nunca HTML.
  // Los cambios se calculan comparando con el original, sin depender de eventos dentro del recuadro.
  var ESTILO_EDICION = '<style>[contenteditable=true]{outline:1px dashed #b8c8ea;outline-offset:6px;border-radius:4px;cursor:text}' +
    '[contenteditable=true]:focus{outline:2px solid #0055FF}[data-parte=boton]{cursor:default}</style>';
  var BLOQUES = /^(P|DIV|H[1-6]|BLOCKQUOTE|TABLE|TR|TD)$/;

  function parte(nombre) {
    var doc = $('vista-correo').contentDocument;
    return doc && doc.querySelector('[data-parte="' + nombre + '"]');
  }
  // Convierte lo que se ve en el cuerpo en bloques: párrafos, listas y el botón.
  function leerBloques(cuerpo) {
    var bloques = [], texto = '';
    function cerrar(vacio) {
      var t = texto.replace(/ *\n */g, '\n').replace(/\n$/, '').trim();
      if (t || vacio) bloques.push(t);
      texto = '';
    }
    function recorrer(n) {
      if (n.nodeType === 3) { texto += n.nodeValue.replace(/\s+/g, ' '); return; }
      if (n.nodeType !== 1) return;
      if (n.tagName === 'BR') { texto += '\n'; return; }
      if (n.getAttribute('data-parte') === 'boton') { cerrar(); bloques.push({ boton: true }); return; }
      if (n.tagName === 'UL' || n.tagName === 'OL') {
        cerrar();
        var previos = bloques;
        bloques = [];
        Array.prototype.forEach.call(n.childNodes, function (h) { recorrer(h); cerrar(); });
        previos.push({ lista: bloques.filter(function (b) { return typeof b === 'string'; }) });
        bloques = previos;
        return;
      }
      var esBloque = BLOQUES.test(n.tagName), antes;
      if (esBloque) { cerrar(); antes = bloques.length; }
      Array.prototype.forEach.call(n.childNodes, recorrer);
      if (esBloque) cerrar(bloques.length === antes); // un párrafo vacío es una línea en blanco
    }
    Array.prototype.forEach.call(cuerpo.childNodes, recorrer);
    cerrar();
    return bloques;
  }
  function leerCorreo() {
    return {
      asunto: $('vista-asunto').value.trim(),
      titulo: parte('titulo') ? parte('titulo').textContent.replace(/\s+/g, ' ').trim() : '',
      bloques: leerBloques(parte('cuerpo'))
    };
  }
  // El correo modificado, o null si sigue igual al de la plantilla.
  function edicion() {
    if (!original || !parte('cuerpo')) return null;
    var actual = leerCorreo();
    return JSON.stringify(actual) === original ? null : actual;
  }
  function sinEnviar() {
    var e = edicion();
    return !!e && JSON.stringify(e) !== enviado;
  }
  function marcarEdicion() { $('btn-original').hidden = !edicion(); }

  // Abre la página del cliente con el borrador. Los datos viajan en sessionStorage: la pestaña nueva
  // recibe su propia copia al abrirse, que se borra al cerrarla, y aquí se quitan enseguida.
  function verComoCliente() {
    if (!borrador) return;
    var abierta = null;
    try {
      sessionStorage.setItem('hz_borrador', JSON.stringify(borrador));
      abierta = window.open('/cotizacion/?borrador=1', '_blank');
      sessionStorage.removeItem('hz_borrador');
    } catch (e) { /* sin almacenamiento */ }
    if (!abierta) mensaje('El navegador bloqueó la pestaña nueva. Permite las ventanas emergentes de hitozero.cl y vuelve a intentarlo.', 'error');
  }
  // Los enlaces del correo no pueden abrirse solos dentro de la vista previa: se abren desde aquí.
  function abrirEnlace(e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.isContentEditable) return;
    e.preventDefault();
    if (borrador && parte('boton') && parte('boton').contains(a)) verComoCliente();
    else if (/^https?:/.test(a.href)) window.open(a.href, '_blank', 'noopener');
  }

  function prepararEdicion() {
    var doc = $('vista-correo').contentDocument, cuerpo = parte('cuerpo'), titulo = parte('titulo');
    if (!cuerpo) return;
    [titulo, cuerpo].forEach(function (n) {
      n.setAttribute('contenteditable', 'true');
      n.setAttribute('role', 'textbox');
      n.setAttribute('aria-label', n === titulo ? 'Título del correo' : 'Texto del correo');
    });
    cuerpo.setAttribute('aria-multiline', 'true');
    if (parte('boton')) parte('boton').setAttribute('contenteditable', 'false');
    // Al pegar entra solo el texto, sin colores ni tamaños de otro documento.
    doc.addEventListener('paste', function (e) {
      e.preventDefault();
      var t = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
      if (titulo.contains(e.target)) t = t.replace(/\s+/g, ' ');
      doc.execCommand('insertText', false, t);
    });
    doc.addEventListener('click', abrirEnlace);
    doc.addEventListener('drop', function (e) { e.preventDefault(); });
    doc.addEventListener('beforeinput', function (e) {
      var nuevaLinea = e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak';
      if (/^format/.test(e.inputType) || (nuevaLinea && doc.activeElement === titulo)) e.preventDefault();
    });
    doc.addEventListener('input', marcarEdicion);
    original = JSON.stringify(leerCorreo());
  }

  // Pregunta antes de perder un correo modificado que no se ha enviado.
  function puedeDescartar() {
    if (!sinEnviar()) return Promise.resolve(true);
    var dlg = $('dlg-descartar');
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise(function (listo) {
      dlg.addEventListener('close', function () { listo(dlg.returnValue === 'descartar'); }, { once: true });
    });
  }
  // La plantilla saluda a los elegidos. Si el correo ya se modificó, se conserva y se avisa.
  function cambiarDestinatarios() {
    if (!edicion()) { actualizarVista(); return; }
    mensaje('Cambiaste quién lo recibe y se mantuvo tu texto: revisa el saludo del correo.');
  }

  // ---------- Envío ----------
  $('form-doc').addEventListener('submit', function (e) {
    e.preventDefault();
    var d = destinatarios();
    if (!vistaOk || !leadActual || !plantilla) return;
    if (!d.sin_principal && (!$('para').checkValidity() || !d.para)) { mensaje('Revisa el correo del cliente.', 'error'); return; }
    if (d.sin_principal && !d.socios.length) { mensaje('Elige al menos un destinatario.', 'error'); return; }
    if (!$('vista-asunto').value.trim()) { mensaje('Escribe el asunto del correo.', 'error'); return; }
    $('confirmar-texto').textContent = '“' + NOMBRES[plantilla] + '” para ' + etiquetaLead(leadActual) + ' a ' + d.correos.join(', ') + '. Asunto: “' + $('vista-asunto').value.trim() + '”.' + (borrador ? ' Valor: ' + valores(borrador.cotizacion.contenido.total, borrador.cotizacion.contenido.plan && borrador.cotizacion.contenido.plan.valor) + '.' : '') + (edicion() ? ' Se envía con los cambios que hiciste.' : '') +
      (plantilla === 'cotizacion' && reemplaza.length ? ' Reemplaza a la cotización N° ' + reemplaza.join(' y ') + ', que el cliente ya no podrá aceptar.' : '') +
      (contrato ? ' Este contrato es un borrador: confirma que un abogado lo revisó.' + (contrato.faltan.length ? ' Quedan datos de la empresa en blanco para que los complete el cliente.' : '') : '') +
      (pendientes ? ' Ojo: ' + pendientes + (pendientes === 1 ? ' valor sigue' : ' valores siguen') + ' sin tu aprobación en el Cotizador.' : '');
    $('dlg-confirmar').returnValue = ''; // Escape no debe repetir la respuesta anterior
    $('dlg-confirmar').showModal();
  });
  $('dlg-confirmar').addEventListener('close', async function () {
    if ($('dlg-confirmar').returnValue !== 'ok') return;
    var boton = $('btn-enviar');
    var d = destinatarios(), lead = leadActual, propuesta = propuestaElegida(), cambios = edicion(), pedido = pedidoVista;
    boton.disabled = true;
    mensaje('Enviando…');
    try {
      var j = await api({ accion: 'enviar', plantilla: plantilla, lead_id: lead.id, para: d.para, socios: d.socios, sin_principal: d.sin_principal, propuesta_id: propuesta, edicion: cambios });
      if (pedido === pedidoVista) enviado = JSON.stringify(cambios);
      mensaje('Enviado' + (d.correos.length > 1 ? ' a ' + d.correos.length + ' personas' : '') + (j.numero ? ' (cotización N° ' + j.numero + ')' : '') + '. Quedó en el historial del lead.', 'ok');
      if (!lead.correo && !d.sin_principal) lead.correo = d.para;
      cargarHistorial();
    } catch (err) {
      mensaje(err.message, 'error');
    }
    boton.disabled = false;
  });

  // ---------- Historial ----------
  async function cargarHistorial() {
    var r = await db.from('documentos_enviados').select('created_at,plantilla,para,otros_destinatarios,numero,leads(id,nombre,empresa)').order('created_at', { ascending: false }).limit(25);
    var tb = $('historial-envios');
    while (tb.firstChild) tb.removeChild(tb.firstChild);
    var filas = r.data || [];
    if (r.error) { tb.appendChild(el('tr', null, [el('td', { colspan: '4', class: 'vacio', text: 'No se pudo cargar: ' + r.error.message })])); return; }
    if (!filas.length) { tb.appendChild(el('tr', null, [el('td', { colspan: '4', class: 'vacio', text: 'Aún no has enviado ninguna plantilla.' })])); return; }
    filas.forEach(function (d) {
      tb.appendChild(el('tr', null, [
        el('td', { text: fmtFechaHora.format(new Date(d.created_at)) }),
        el('td', null, [d.leads ? el('a', { href: '/panel/#/lead/' + d.leads.id, text: etiquetaLead(d.leads) }) : '—']),
        el('td', { text: (NOMBRES[d.plantilla] || d.plantilla) + (d.numero ? ' N° ' + d.numero : '') }),
        el('td', { text: [d.para].concat(d.otros_destinatarios || []).join(', ') })
      ]));
    });
  }

  // ---------- Inicio ----------
  async function iniciar() {
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) { location.replace('/panel/'); return; }
    var admin = await db.from('administradores').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (admin.error || !admin.data) { location.replace('/panel/'); return; }
    $('usuario').textContent = session.user.email;
    try { localStorage.setItem('hz_no_contar', '1'); } catch (e) {}
    $('cargando').hidden = true;
    $('vista-docs').hidden = false;

    pintarPlantillas();
    var r = await db.from('leads').select('id,nombre,empresa,correo,contactos_adicionales,estado,updated_at').order('updated_at', { ascending: false });
    leads = r.data || [];
    var inicial = new URLSearchParams(location.search).get('lead');
    // Con ?plantilla=<id> (desde el seguimiento del embudo) se abre ya elegida.
    var opcion = $('plantillas').querySelector('input[value="' + CSS.escape(new URLSearchParams(location.search).get('plantilla') || '') + '"]');
    if (opcion) { opcion.checked = true; plantilla = opcion.value; }
    if (inicial) {
      leadActual = leads.filter(function (l) { return l.id === inicial; })[0] || null;
      var falla = await cargarPropuestas(new URLSearchParams(location.search).get('propuesta'));
      var elegida = $('propuesta').value;
      elegirLead(inicial, elegida);
      if (falla) mensaje(falla, 'error');
    }
    pintarLeads();
    cargarHistorial();
  }

  $('vista-correo').addEventListener('load', prepararEdicion);
  $('vista-asunto').addEventListener('input', marcarEdicion);
  $('btn-original').addEventListener('click', async function () { if (await puedeDescartar()) actualizarVista(); });
  window.addEventListener('beforeunload', function (e) { if (sinEnviar()) e.preventDefault(); });
  $('buscar').addEventListener('input', pintarLeads);
  $('lead').addEventListener('change', async function () {
    var id = $('lead').value;
    if (await puedeDescartar()) elegirLead(id);
    else $('lead').value = leadActual ? leadActual.id : '';
  });
  $('propuesta').addEventListener('change', async function () {
    if (await puedeDescartar()) { propuestaVista = $('propuesta').value; actualizarVista(); }
    else $('propuesta').value = propuestaVista;
  });
  $('para-incluir').addEventListener('change', cambiarDestinatarios);
  // Escribir el correo del contacto principal lo vuelve a incluir.
  $('para').addEventListener('input', function () {
    if ($('para-incluir').checked || !$('para').value.trim()) return;
    $('para-incluir').checked = true;
    cambiarDestinatarios();
  });
  $('btn-salir').addEventListener('click', async function () { await db.auth.signOut(); location.replace('/panel/'); });
  db.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') location.replace('/panel/'); });

  iniciar().catch(function (e) {
    $('cargando').hidden = true;
    $('vista-docs').hidden = false;
    mensaje('Error al cargar: ' + e.message, 'error');
  });
})();
