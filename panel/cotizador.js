// Cotizador a la medida (hitozero.cl/panel/cotizador.html).
// Catálogo: tabla cotizador_items (campos explicados en panel/cotizador-catalogo.js, que trae los grupos).
// Cálculo: panel/cotizador-calculo.js. Cada propuesta guarda copia de textos y precios en "propuestas".
// Acepta ?lead=<id> (parte con ese cliente) y ?propuesta=<id> (abre una guardada).
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TZ = 'America/Santiago';
  var BASE = window.CotizadorCatalogo, Calculo = window.CotizadorCalculo;
  var COPIA = ['id', 'grupo', 'nombre', 'resumen', 'incluye', 'sirve', 'depende', 'aparte', 'inicial', 'desde', 'unidad', 'cantidad', 'mensual', 'dias', 'horas', 'requiere', 'opcionDe', 'pendiente'];
  var ICONOS = {
    base: '<path d="M12 3l8.5 4.5L12 12 3.5 7.5z"/><path d="M3.5 12L12 16.5 20.5 12M3.5 16.5L12 21l8.5-4.5"/>',
    crm: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 19.5c.6-3.5 3.2-5.5 6.5-5.5s5.9 2 6.5 5.5M16 5.3a3.5 3.5 0 0 1 0 6.4M18 14.5c2 .8 3.2 2.5 3.5 5"/>',
    whatsapp: '<path d="M4 20l1.3-4A8.3 8.3 0 1 1 8.5 19z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/>',
    digital: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.4 3.6 5.2 3.6 8.5S14.5 18.1 12 20.5C9.5 18.1 8.4 15.3 8.4 12S9.5 5.9 12 3.5z"/>',
    marketing: '<path d="M4 10v4h3l8 4.5v-13L7 10zM18.5 9.5a3.5 3.5 0 0 1 0 5M8 14l1.2 5h2.3"/>',
    medida: '<path d="M4 16.5L16.5 4 20 7.5 7.5 20H4zM13.5 7l3.5 3.5"/>'
  };

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var fmtPesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
  var fmtFecha = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  var fmtCambio = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium' });

  var DESCUENTO_MAX = 15;  // porcentaje sobre el inicial desde el que se avisa

  var leads = [], servicios = [], planes = [];
  var p = null;         // propuesta en pantalla
  var guardada = '';    // la última versión guardada, para saber si hay cambios
  var abiertos = {};    // servicios con el detalle desplegado
  var relojNota = null;

  // ---------- Utilidades ----------
  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (attrs[k] == null) return;
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (hijos || []).forEach(function (h) { if (h != null) n.appendChild(typeof h === 'string' ? document.createTextNode(h) : h); });
    return n;
  }
  function boton(texto, clase, hacer, attrs) {
    var b = el('button', Object.assign({ type: 'button', class: clase, text: texto }, attrs));
    b.addEventListener('click', hacer);
    return b;
  }
  function pesos(n) { return fmtPesos.format(Number(n) || 0); }
  function fecha(ymd) { return fmtFecha.format(new Date(ymd + 'T12:00:00Z')); }
  function hoy() { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()); }
  function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
  function numero(id) { return Math.max(0, Math.round(Number($(id).value) || 0)); }
  function mensaje(t, tipo) { $('msg').textContent = t || ''; $('msg').className = 'msg' + (tipo ? ' ' + tipo : ''); }
  function buscar(lista, id) { return lista.find(function (x) { return x.id === id; }); }
  function clonar(x) { return JSON.parse(JSON.stringify(x)); }

  // ---------- Catálogo ----------
  // "pendiente" acompaña a los valores que Felipe todavía no aprueba.
  function armarCatalogo(filas) {
    function de(tipo) {
      return filas.filter(function (f) { return f.tipo === tipo; }).map(function (f) { return Object.assign({}, f.datos, { id: f.id, pendiente: !f.aprobado }); });
    }
    servicios = de('servicio');
    planes = de('plan');
  }
  function copiar(s) {
    var c = {};
    COPIA.forEach(function (k) { if (s[k] != null) c[k] = s[k]; });
    return clonar(c);
  }
  // Lo elegido usa los datos de la propuesta; el resto, los del catálogo. Suma los que solo existen en esta propuesta.
  function visibles() {
    return servicios.map(function (s) {
      var propio = buscar(p.datos.servicios, s.id);
      return propio ? Object.assign({}, s, { pendiente: false }, propio) : s;
    }).concat(p.datos.servicios.filter(function (s) { return !buscar(servicios, s.id); }));
  }
  function planesVisibles() {
    return planes.map(function (x) { return p.datos.plan && p.datos.plan.id === x.id ? p.datos.plan : x; });
  }

  // ---------- Propuesta ----------
  function nueva(leadId) {
    p = {
      id: null, lead_id: leadId || null, titulo: '',
      datos: {
        servicios: [], plan: null, sin_plan: false, plan_elegido: false, descuento: { tipo: 'no', valor: 0, motivo: '' }, iva: 'no',
        pct_inicio: 50, inicio: hoy(), dias: null, dias_plan: 30, meses: 6
      }
    };
    aplicarPartida(BASE.partidas[0]);
    marcarGuardada();
  }
  function huella() { return JSON.stringify([p.lead_id, p.titulo, p.datos]); }
  function marcarGuardada() { guardada = huella(); }
  function hayCambios() { return !!p && huella() !== guardada; }

  function ids() { return p.datos.servicios.map(function (s) { return s.id; }); }
  function ponerIds(lista) {
    var todos = visibles();
    // Mismo orden que en pantalla, para que el resumen se lea igual.
    p.datos.servicios = todos.filter(function (s) { return lista.indexOf(s.id) >= 0; }).map(copiar);
    proponerPlan();
  }
  function aplicarPartida(partida) {
    ponerIds(partida.servicios.filter(function (id) { return buscar(servicios, id); }));
  }
  // Mientras Felipe no elija un plan, acompaña a lo seleccionado.
  function proponerPlan() {
    if (p.datos.sin_plan || p.datos.plan_elegido) return;
    p.datos.plan = clonar(buscar(planes, recomendado().id));
  }
  // El plan más completo que no encarece la mensualidad más de un 20% respecto del más barato.
  function recomendado() {
    var totales = planesVisibles().map(function (x) { return { id: x.id, total: Calculo.calcular({ servicios: p.datos.servicios, plan: x }).mensual.neto }; });
    var minimo = Math.min.apply(null, totales.map(function (t) { return t.total; }));
    return totales.filter(function (t) { return t.total <= minimo * 1.2; }).pop();
  }
  function cuentas() { return Calculo.calcular(p.datos); }

  function alternar(s) {
    var antes = clonar(p.datos), actuales = ids(), todos = visibles();
    var r = actuales.indexOf(s.id) >= 0 ? Calculo.quitar(s.id, actuales, todos) : Calculo.agregar(s.id, actuales, todos);
    ponerIds(r.ids);
    pintar();
    var nombres = function (l) { return l.map(function (id) { return '“' + buscar(todos, id).nombre + '”'; }).join(', '); };
    var partes = [];
    if (r.agregados.length) partes.push('También agregué ' + nombres(r.agregados) + ', porque lo necesita.');
    if (r.quitados.length) partes.push('También quité ' + nombres(r.quitados) + (s.opcionDe && r.ids.indexOf(s.id) >= 0 ? ', porque no va con esta alternativa.' : ', porque no funciona sin eso.'));
    if (partes.length) nota(partes.join(' '), antes); else cerrarNota();
    var llave = document.querySelector('[data-llave="' + s.id + '"]');
    if (llave) llave.focus({ preventScroll: true });
  }
  function nota(texto, antes) {
    $('nota-texto').textContent = texto;
    $('nota').hidden = false;
    $('nota-deshacer').onclick = function () { p.datos = antes; cerrarNota(); pintar(); };
    clearTimeout(relojNota);
    relojNota = setTimeout(cerrarNota, 12000);
  }
  function cerrarNota() { clearTimeout(relojNota); $('nota').hidden = true; }

  // ---------- Pantalla ----------
  function pintar() {
    pintarPartidas();
    pintarGrupos();
    pintarPlanes();
    pintarCondiciones();
    pintarResumen();
  }

  function pintarPartidas() {
    var cont = $('partidas'), actuales = ids().sort().join();
    cont.textContent = '';
    BASE.partidas.forEach(function (x) {
      var b = boton('', 'cz-partida', function () {
        var antes = clonar(p.datos), propios = p.datos.servicios.filter(function (s) { return !buscar(servicios, s.id); });
        aplicarPartida(x);
        if (propios.length) { p.datos.servicios = p.datos.servicios.concat(propios); proponerPlan(); }
        pintar();
        nota('Partimos con “' + x.nombre + '”. Ahora agrega o quita lo que necesite el cliente.', antes);
      }, { 'aria-pressed': String(x.servicios.slice().sort().join() === actuales) });
      b.append(el('strong', { text: x.nombre }), el('span', { text: x.texto }));
      cont.appendChild(b);
    });
  }

  function precio(s) {
    var partes = [];
    if (s.inicial || !s.mensual) partes.push(s.desde ? 'desde' : '', el('strong', { text: pesos(s.inicial) }), s.unidad ? 'por ' + s.unidad : 'una vez');
    if (s.mensual) partes.push(el('strong', { text: (s.inicial ? '+ ' : '') + pesos(s.mensual) }), 'al mes');
    if (s.pendiente) partes.push(el('span', { class: 'cz-prueba', text: 'por aprobar' }));
    return el('div', { class: 'cz-precio' }, partes.filter(Boolean));
  }

  function tarjeta(s) {
    var puesto = ids().indexOf(s.id) >= 0;
    var llave = boton('', 'cz-llave', function () { alternar(s); }, { role: 'switch', 'aria-checked': String(puesto), 'aria-label': s.nombre, 'data-llave': s.id });
    llave.disabled = !!s.bloqueado && !puesto;
    var todos = visibles();
    var necesita = (s.requiere || []).map(function (r) { var x = buscar(todos, r); return x ? x.nombre : 'una alternativa de CRM'; });
    var mas = el('details', { class: 'cz-mas' }, [el('summary', { text: 'Qué incluye y de qué depende' })]);
    mas.open = !!abiertos[s.id];
    mas.addEventListener('toggle', function () { abiertos[s.id] = mas.open; });
    function bloque(titulo, contenido) { if (contenido) mas.append(el('h4', { text: titulo }), typeof contenido === 'string' ? el('p', { text: contenido }) : contenido); }
    bloque('Qué incluye', s.incluye && s.incluye.length ? el('ul', null, s.incluye.map(function (i) { return el('li', { text: i }); })) : null);
    bloque('Para qué sirve', s.sirve);
    bloque('De qué depende el precio', s.depende);
    bloque('Se paga aparte', s.aparte);
    bloque('Necesita', necesita.join(', '));
    bloque('Tiempo de trabajo', s.dias ? plural(s.dias, 'día hábil', 'días hábiles') : null);
    var interna = [];
    if (s.nota) interna.push(el('p', { text: s.nota }));
    if (s.mercado) interna.push(mercado(s.mercado));
    if (s.piso_inicial || s.piso_mensual) interna.push(el('p', { text: 'No bajar de ' + [s.piso_inicial ? pesos(s.piso_inicial) + ' inicial' : null, s.piso_mensual ? pesos(s.piso_mensual) + ' al mes' : null].filter(Boolean).join(' y ') + '.' }));
    if (interna.length) mas.append(el('div', { class: 'cz-interna' }, [el('h4', { text: 'Solo para ti' })].concat(interna)));
    mas.append(boton('Cambiar precio o texto', 'btn-link', function () { editar(s, 'servicio'); }));
    return el('article', { class: 'cz-servicio' + (puesto ? ' puesto' : '') }, [
      el('div', { class: 'cz-fila' }, [el('div', null, [el('h3', { text: s.nombre }), el('p', { class: 'cz-res', text: s.resumen })]), llave]),
      precio(s), s.bloqueado ? el('p', { class: 'cz-bloqueo', text: 'Todavía no lo ofrezcas. El motivo está en el detalle.' }) : null,
      puesto && s.unidad ? cantidad(s) : null, mas
    ]);
  }
  function cantidad(s) {
    var n = entrada('cantidad', s.cantidad || 1, { type: 'number', min: '1', max: '200', step: '1', inputmode: 'numeric' });
    n.addEventListener('change', function () {
      buscar(p.datos.servicios, s.id).cantidad = Math.min(200, Math.max(1, Math.round(Number(n.value) || 1)));
      pintar();
    });
    return el('label', { class: 'cz-cantidad' }, ['Cantidad de ' + s.unidad + 's', n]);
  }
  function mercado(m) {
    var rango = function (r) { return r[0] === r[1] ? pesos(r[0]) : pesos(r[0]) + ' a ' + pesos(r[1]); };
    var partes = [m.inicial ? rango(m.inicial) + ' inicial' : null, m.mensual ? rango(m.mensual) + ' al mes' : null].filter(Boolean);
    if (!partes.length) return el('p', { text: 'Sin precio publicado para comparar: es una estimación según las horas de trabajo.' });
    var hijos = [(m.tipo === 'directo' ? 'En el mercado: ' : 'Lo más parecido en el mercado: ') + partes.join(' y ') + '. Fuentes: '];
    m.fuentes.forEach(function (f, i) {
      if (i) hijos.push(', ');
      hijos.push(/^https:\/\//.test(f.url) ? el('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer', text: f.nombre }) : f.nombre);
    });
    return el('p', null, hijos.concat('.'));
  }

  function grillaDe(lista) { return el('div', { class: 'cz-servicios' + (lista.length === 3 ? ' tres' : '') }, lista.map(tarjeta)); }

  function pintarGrupos() {
    var cont = $('grupos'), todos = visibles();
    cont.textContent = '';
    BASE.grupos.forEach(function (g) {
      var lista = todos.filter(function (s) { return s.grupo === g.id; });
      var elegidos = p.datos.servicios.filter(function (s) { return s.grupo === g.id; });
      var suma = elegidos.reduce(function (t, s) { return t + Calculo.valor(s); }, 0);
      var icono = el('span', { class: 'cz-icono', 'aria-hidden': 'true' });
      icono.innerHTML = '<svg viewBox="0 0 24 24">' + ICONOS[g.id] + '</svg>';
      var alternativas = lista.filter(function (s) { return s.opcionDe; }), resto = lista.filter(function (s) { return !s.opcionDe; });
      var cuantas = { 2: 'dos', 3: 'tres' }[alternativas.length] || alternativas.length;
      var seccion = el('section', { 'aria-labelledby': 'g-' + g.id }, [
        el('div', { class: 'cz-grupo-cab' }, [icono, el('div', null, [el('h2', { class: 'cz-titulo', id: 'g-' + g.id, text: g.nombre }), el('p', { text: g.texto })]),
          elegidos.length ? el('span', { class: 'cz-grupo-suma', text: plural(elegidos.length, 'servicio', 'servicios') + ' · ' + pesos(suma) }) : null])
      ]);
      if (alternativas.length) seccion.append(el('p', { class: 'cz-op', text: 'Elige una de estas ' + cuantas + ' alternativas:' }), grillaDe(alternativas), el('p', { class: 'cz-op', style: 'margin-top:14px', text: 'Y suma las funciones que necesite:' }));
      var grilla = grillaDe(resto);
      if (g.id === 'medida') grilla.append(boton('+ Agregar un servicio que no está en la lista', 'cz-agregar', function () { editar(null, 'servicio'); }));
      seccion.append(grilla);
      cont.appendChild(seccion);
    });
    var porAprobar = servicios.concat(planes).filter(function (s) { return s.pendiente; }).length;
    $('aviso-pendiente').hidden = !porAprobar;
    $('texto-pendiente').textContent = plural(porAprobar, 'valor está', 'valores están') + ' por aprobar. Son una propuesta basada en precios de otras empresas y, donde no hay precio publicado, en las horas de trabajo. La comparación está en el detalle de cada servicio. Cámbialos o apruébalos antes de cotizar a un cliente.';
  }

  function pintarPlanes() {
    var cont = $('planes'), lista = planesVisibles(), mejor = recomendado().id, actual = p.datos.plan && p.datos.plan.id;
    $('planes-texto').textContent = 'Comienza ' + plural(p.datos.dias_plan, 'día', 'días') + ' después de la entrega. El valor de cada plan ya suma los servicios mensuales que elegiste y que ese plan no cubre.';
    cont.textContent = '';
    lista.forEach(function (x) {
      var c = Calculo.calcular({ servicios: p.datos.servicios, plan: x }), puesto = x.id === actual;
      var cubiertos = p.datos.servicios.filter(function (s) { return s.mensual && x.cubre.indexOf(s.id) >= 0; });
      cont.appendChild(el('article', { class: 'cz-plan' + (puesto ? ' puesto' : '') }, [
        x.id === mejor ? el('span', { class: 'cz-sello', text: 'Recomendado para esta propuesta' }) : null,
        el('h3', { text: x.nombre }), el('p', { text: x.resumen }),
        el('div', { class: 'cz-plan-precio' }, [pesos(c.mensual.neto), el('small', { text: ' al mes' })]),
        c.adicionales.length ? el('p', { text: 'Plan ' + pesos(x.mensual) + ' más ' + c.adicionales.map(function (s) { return s.nombre + ' ' + pesos(s.mensual); }).join(', ') + '.' }) : null,
        cubiertos.length ? el('p', { text: 'Ya cubre: ' + cubiertos.map(function (s) { return s.nombre; }).join(', ') + '.' }) : null,
        x.pendiente ? el('p', null, [el('span', { class: 'cz-prueba', text: 'por aprobar' })]) : null,
        el('ul', null, x.incluye.map(function (i) { return el('li', { text: i }); })),
        el('div', { class: 'cz-botones' }, [
          boton(puesto ? 'Elegido' : 'Elegir', 'cz-elegir', function () {
            p.datos.plan = clonar(x); p.datos.plan_elegido = true; p.datos.sin_plan = false; pintar();
          }, { 'aria-pressed': String(puesto), 'aria-label': (puesto ? 'Plan elegido: ' : 'Elegir plan ') + x.nombre }),
          boton('Cambiar', 'btn-link', function () { editar(x, 'plan'); }, { 'aria-label': 'Cambiar plan ' + x.nombre })
        ])
      ]));
    });
    $('aviso-sin-plan').hidden = !(p.datos.sin_plan && ids().indexOf('base-tecnica') >= 0);
    $('btn-sin-plan').textContent = p.datos.sin_plan ? 'Sin plan mensual. Volver al recomendado' : 'Cotizar sin plan mensual';
  }

  function pintarCondiciones() {
    var d = p.datos, tipo = d.descuento.tipo;
    function poner(id, v) { if (document.activeElement !== $(id)) $(id).value = v; }
    poner('lead', p.lead_id || '');
    poner('titulo', p.titulo);
    poner('objetivo', d.objetivo || '');
    poner('maqueta', d.maqueta_url || '');
    poner('desc-tipo', tipo);
    poner('desc-valor', d.descuento.valor || '');
    poner('desc-motivo', d.descuento.motivo);
    $('campo-desc-valor').hidden = $('campo-desc-motivo').hidden = tipo === 'no';
    $('desc-rotulo').textContent = tipo === 'monto' ? 'Pesos a rebajar' : 'Porcentaje a rebajar';
    if (tipo === 'porcentaje') $('desc-valor').max = 100; else $('desc-valor').removeAttribute('max');
    poner('pct', d.pct_inicio);
    $('pct-texto').textContent = d.pct_inicio + '% al inicio y ' + (100 - d.pct_inicio) + '% contra entrega';
    poner('iva', d.iva);
    poner('inicio', d.inicio);
    poner('dias', cuentas().dias);
    poner('dias-plan', d.dias_plan);
    poner('meses', d.meses);
  }

  function pintarResumen() {
    var c = cuentas(), d = p.datos, lead = buscar(leads, p.lead_id), conIva = d.iva === 'sumar';
    $('r-para').textContent = lead ? 'para ' + (lead.empresa || lead.nombre) : (p.titulo || 'sin cliente todavía');
    $('r-inicial').textContent = $('b-inicial').textContent = pesos(c.inicial.total);
    $('r-inicial-nota').textContent = (conIva ? 'Neto ' + pesos(c.inicial.neto) + ' + IVA ' + pesos(c.inicial.iva) : 'Sin IVA') + (c.descuento ? ' · antes ' + pesos(c.subtotal) : '');
    $('r-mensual').textContent = $('b-mensual').textContent = c.mensual.total ? pesos(c.mensual.total) : 'Sin plan';
    $('r-mensual-nota').textContent = [d.plan ? 'Plan ' + d.plan.nombre : null, c.adicionales.length ? plural(c.adicionales.length, 'servicio mensual aparte', 'servicios mensuales aparte') : null, conIva && c.mensual.total ? 'IVA incluido' : null].filter(Boolean).join(' · ');

    $('r-cuenta').textContent = plural(d.servicios.length, 'servicio elegido', 'servicios elegidos');
    var ul = $('r-lista');
    ul.textContent = '';
    d.servicios.forEach(function (s) {
      ul.appendChild(el('li', null, [el('span', { text: s.nombre + (s.unidad && s.cantidad > 1 ? ' × ' + s.cantidad : '') }), el('span', { text: s.inicial || !s.mensual ? pesos(Calculo.valor(s)) : pesos(s.mensual) + '/mes' })]));
    });
    if (c.descuento) ul.appendChild(el('li', { class: 'cz-rebaja' }, [el('span', { text: 'Descuento' + (d.descuento.motivo ? ': ' + d.descuento.motivo : '') }), el('span', { text: '−' + pesos(c.descuento) })]));

    var linea = $('r-linea');
    linea.textContent = '';
    function hito(monto, texto) { linea.appendChild(el('li', null, [el('strong', { text: monto }), texto])); }
    if (c.alInicio) hito(pesos(c.alInicio), 'Al partir (' + c.pctInicio + '%)' + (d.inicio ? ', ' + fecha(d.inicio) : ''));
    if (c.contraEntrega) hito(pesos(c.contraEntrega), 'Contra entrega (' + (100 - c.pctInicio) + '%)' + (c.entrega ? ', cerca del ' + fecha(c.entrega) : ''));
    if (c.mensual.total) hito(pesos(c.mensual.total) + ' al mes', 'Plan mensual' + (c.inicioPlan ? ', desde el ' + fecha(c.inicioPlan) : ''));
    $('r-contrato').textContent = c.mensual.total && d.meses ? 'Valor total del contrato con ' + plural(d.meses, 'mes', 'meses') + ' de plan: ' + pesos(c.contrato) + '.' : '';
    pintarMargen(c);
    $('btn-guardar').disabled = $('btn-presentar').disabled = $('btn-cotizar').disabled = $('btn-contrato').disabled = !d.servicios.length;
    $('btn-guardar').textContent = p.id ? 'Guardar cambios' : 'Guardar propuesta';
  }

  // Solo para Felipe: cuánto queda después de los costos y si la propuesta baja de lo aconsejable.
  function pintarMargen(c) {
    var d = p.datos, cont = $('r-margen'), avisos = [];
    function sumar(lista, campo) { return lista.reduce(function (t, s) { return t + (Number((buscar(servicios, s.id) || {})[campo]) || 0) * (s.unidad && campo.indexOf('inicial') > 0 ? s.cantidad || 1 : 1); }, 0); }
    function linea(nombre, neto, costo) {
      return el('p', { text: nombre + ': costo estimado ' + pesos(costo) + ', te quedan ' + (neto < costo ? '−' : '') + pesos(Math.abs(neto - costo)) + (neto ? ' (' + Math.round((neto - costo) / neto * 100) + '%)' : '') + '.' });
    }
    var costoInicial = sumar(d.servicios, 'costo_inicial'), pisoInicial = sumar(d.servicios, 'piso_inicial');
    var costoMensual = sumar(c.adicionales, 'costo_mensual') + (d.plan ? Number((buscar(planes, d.plan.id) || {}).costo_mensual) || 0 : 0);
    if (c.subtotal && c.descuento / c.subtotal * 100 > DESCUENTO_MAX) avisos.push('El descuento supera el ' + DESCUENTO_MAX + '% aconsejado.');
    if (c.inicial.neto < pisoInicial) avisos.push('El pago inicial quedó bajo el mínimo aconsejado de ' + pesos(pisoInicial) + '.');
    var sinCosto = d.servicios.filter(function (s) { return !(buscar(servicios, s.id) || {}).costo_inicial && s.inicial; });
    if (sinCosto.length) avisos.push('No está contado el costo de ' + sinCosto.map(function (s) { return '“' + s.nombre + '”'; }).join(', ') + '.');
    cont.textContent = '';
    cont.append(linea('Pago inicial', c.inicial.neto, costoInicial));
    if (c.mensual.neto) cont.append(linea('Cada mes', c.mensual.neto, costoMensual));
    cont.append(el('p', { class: 'muted', text: 'Cuenta tu tiempo a $30.000 la hora, un supuesto. Es antes de impuestos.' }));
    $('r-alerta').hidden = !avisos.length;
    $('r-alerta').textContent = avisos.join(' ');
  }

  // ---------- Cambiar un servicio o un plan ----------
  function dialogo(titulo, hijos, alGuardar, textoGuardar) {
    var aviso = el('p', { class: 'msg', role: 'status' });
    var dlg = el('dialog', { class: 'dialogo cz-dialogo' });
    var guardar = alGuardar ? el('button', { type: 'submit', class: 'btn btn-sm', text: textoGuardar || 'Guardar' }) : null;
    var form = el('form', { class: 'stack', 'aria-label': titulo }, [el('h2', { text: titulo })].concat(hijos, [
      el('div', { class: 'acciones' }, [guardar, boton(alGuardar ? 'Cancelar' : 'Cerrar', 'btn-link', function () { dlg.close(); })]), aviso]));
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!alGuardar) return;
      guardar.disabled = true;
      aviso.className = 'msg';
      aviso.textContent = 'Guardando…';
      try { await alGuardar(form); dlg.close(); }
      catch (err) { aviso.textContent = err.message; aviso.className = 'msg error'; guardar.disabled = false; }
    });
    dlg.appendChild(form);
    dlg.addEventListener('close', function () { dlg.remove(); });
    document.body.appendChild(dlg);
    dlg.showModal();
    return dlg;
  }
  function campo(texto, control) { return el('label', null, [texto, control]); }
  function entrada(nombre, valor, attrs) { var n = el('input', Object.assign({ name: nombre }, attrs)); n.value = valor == null ? '' : valor; return n; }
  function parrafo(nombre, valor, filas) { var n = el('textarea', { name: nombre, rows: filas, maxlength: 1500 }); n.value = valor || ''; return n; }
  var ENTERO = { type: 'number', min: '0', step: '1', inputmode: 'numeric' };

  function editar(x, tipo) {
    var esPlan = tipo === 'plan', nuevo = !x;
    x = x || { grupo: 'medida', inicial: '', mensual: '', dias: 5, incluye: [] };
    var grupo = nuevo ? el('select', { name: 'grupo' }, BASE.grupos.map(function (g) { return el('option', { value: g.id, text: g.nombre }); })) : null;
    if (grupo) grupo.value = x.grupo;
    var catalogo = el('input', { type: 'radio', name: 'donde', value: 'catalogo' });
    var aqui = el('input', { type: 'radio', name: 'donde', value: 'aqui' });
    (x.bloqueado ? catalogo : aqui).checked = true;
    var ofrecer = x.bloqueado ? el('input', { type: 'checkbox', name: 'ofrecer' }) : null;
    dialogo(nuevo ? 'Agregar un servicio' : esPlan ? 'Cambiar plan mensual' : 'Cambiar servicio', [
      campo('Nombre', entrada('nombre', x.nombre, { required: '', maxlength: 120 })),
      grupo ? campo('Grupo', grupo) : null,
      el('div', { class: 'cz-form' }, esPlan ? [campo('Valor mensual ($ neto)', entrada('mensual', x.mensual, ENTERO))] : [
        campo('Pago inicial ($ neto)', entrada('inicial', x.inicial, ENTERO)),
        campo('Mensual ($ neto)', entrada('mensual', x.mensual || '', ENTERO)),
        campo('Días hábiles', entrada('dias', x.dias, ENTERO))]),
      campo('Qué es, en una frase', parrafo('resumen', x.resumen, 2)),
      campo('Qué incluye (una línea por cada cosa)', parrafo('incluye', (x.incluye || []).join('\n'), 5)),
      esPlan ? null : campo('Se paga aparte (opcional)', parrafo('aparte', x.aparte, 2)),
      ofrecer ? el('label', { class: 'cz-ofrecer' }, [ofrecer, 'Ya puedo ofrecer este servicio']) : null,
      el('fieldset', { class: 'cz-donde' }, [
        x.bloqueado ? null : el('label', null, [aqui, 'Solo en esta propuesta']),
        el('label', null, [catalogo, 'En mi catálogo, para las próximas también'])])
    ], async function (form) {
      var f = function (n) { return form.elements[n].value.trim(); }, monto = function (n) { return Math.max(0, Math.round(Number(f(n)) || 0)); };
      if (!f('nombre')) throw new Error('Escribe el nombre.');
      var datos = { nombre: f('nombre'), resumen: f('resumen'), incluye: f('incluye').split('\n').map(function (t) { return t.trim(); }).filter(Boolean), mensual: monto('mensual') };
      if (!esPlan) Object.assign(datos, { inicial: monto('inicial'), dias: monto('dias'), aparte: f('aparte') });
      if (nuevo) Object.assign(datos, { grupo: f('grupo'), requiere: [] });
      var id = nuevo ? 'propio-' + Date.now().toString(36) : x.id;

      if (form.elements.donde.value === 'catalogo') {
        // Parte del catálogo y no de esta propuesta, para no arrastrar otros cambios hechos solo aquí.
        var lista = esPlan ? planes : servicios, item = buscar(lista, id);
        var completo = Object.assign(clonar(item || x), datos);
        ['id', 'pendiente', 'cantidad'].forEach(function (k) { delete completo[k]; });
        if (ofrecer && ofrecer.checked) delete completo.bloqueado;
        var r = await db.from('cotizador_items').upsert({ id: id, tipo: tipo, datos: completo, aprobado: true });
        if (r.error) throw new Error('No se pudo guardar: ' + r.error.message);
        completo.id = id;
        completo.pendiente = false;
        if (item) lista[lista.indexOf(item)] = completo; else lista.push(completo);
      }
      var final = Object.assign(clonar(x), datos, { id: id, pendiente: false });
      if (esPlan) {
        if (form.elements.donde.value === 'aqui' || (p.datos.plan && p.datos.plan.id === id)) { p.datos.plan = final; p.datos.sin_plan = false; }
        if (form.elements.donde.value === 'aqui') p.datos.plan_elegido = true;
      } else {
        var i = ids().indexOf(id);
        if (i >= 0) p.datos.servicios[i] = copiar(final);
        else if (nuevo || form.elements.donde.value === 'aqui') {
          var r2 = Calculo.agregar(id, ids(), visibles().concat(buscar(visibles(), id) ? [] : final));
          p.datos.servicios = visibles().concat(buscar(visibles(), id) ? [] : final)
            .filter(function (s) { return r2.ids.indexOf(s.id) >= 0; }).map(function (s) { return copiar(s.id === id ? final : s); });
        }
        proponerPlan();
      }
      pintar();
    }, nuevo ? 'Agregar' : 'Guardar');
  }

  // Aprueba todo el catálogo tal como está. En la propuesta abierta también se quita la marca.
  function aprobarTodo() {
    dialogo('¿Aprobar todos los valores?', [el('p', { text: 'Se quitará la marca “por aprobar” de todos los servicios y planes. Después puedes cambiar cualquiera cuando quieras.' })], async function () {
      var r = await db.from('cotizador_items').update({ aprobado: true }).eq('aprobado', false);
      if (r.error) throw new Error('No se pudo guardar: ' + r.error.message);
      servicios.concat(planes, p.datos.servicios, p.datos.plan || []).forEach(function (s) { s.pendiente = false; });
      pintar();
    }, 'Aprobar todos');
  }

  // ---------- Guardar y abrir ----------
  // Devuelve true si quedó guardada.
  async function guardar() {
    var b = $('btn-guardar'), c = cuentas(), lead = buscar(leads, p.lead_id);
    if (!p.titulo.trim()) p.titulo = 'Propuesta' + (lead ? ' para ' + (lead.empresa || lead.nombre) : '') + ' · ' + fecha(hoy());
    var enviada = huella(), actual = p;
    var fila = { lead_id: p.lead_id, titulo: p.titulo.trim(), datos: p.datos, total_inicial: c.inicial.total, total_mensual: c.mensual.total };
    b.disabled = true;
    mensaje('Guardando…');
    var r = p.id ? await db.from('propuestas').update(fila).eq('id', p.id).select('id').single() : await db.from('propuestas').insert(fila).select('id').single();
    b.disabled = false;
    if (r.error) { mensaje('No se pudo guardar: ' + r.error.message, 'error'); return false; }
    actual.id = r.data.id;
    if (p !== actual) return false;
    guardada = enviada;
    history.replaceState(null, '', '?propuesta=' + p.id);
    pintarCondiciones();
    pintarResumen();
    mensaje('Propuesta guardada.', 'ok');
    return true;
  }
  // La presentación y la cotización leen la propuesta guardada: primero se guardan los cambios.
  async function salirA(url) {
    if ((!p.id || hayCambios()) && !await guardar()) return;
    location.href = url();
  }
  function presentar() {
    if (p.datos.maqueta_url && !/^https:\/\/\S+$/.test(p.datos.maqueta_url)) { mensaje('El enlace de la maqueta debe comenzar con https://', 'error'); return; }
    salirA(function () { return '/panel/presentacion.html?propuesta=' + p.id; });
  }
  // plantilla: 'cotizacion' o 'contrato'. Los dos se revisan y envían desde Plantillas.
  function documento(plantilla) {
    if (!p.lead_id) { mensaje('Elige el cliente al comienzo de la página para preparar el documento.', 'error'); return; }
    if (!cuentas().inicial.total) { mensaje('La propuesta necesita un pago inicial.', 'error'); return; }
    salirA(function () { return '/panel/documentos.html?plantilla=' + plantilla + '&lead=' + p.lead_id + '&propuesta=' + p.id; });
  }
  function puedeDejar() { return !hayCambios() || window.confirm('Hay cambios sin guardar en esta propuesta. ¿Quieres dejarlos?'); }

  async function abrir(id) {
    var r = await db.from('propuestas').select('id,lead_id,titulo,datos').eq('id', id).maybeSingle();
    if (r.error || !r.data) { mensaje(r.error ? 'No se pudo abrir: ' + r.error.message : 'Esa propuesta ya no existe.', 'error'); return false; }
    p = r.data;
    marcarGuardada();
    history.replaceState(null, '', '?propuesta=' + p.id);
    cerrarNota();
    mensaje('');
    pintar();
    window.scrollTo(0, 0);
    return true;
  }

  async function listado() {
    var r = await db.from('propuestas').select('id,titulo,updated_at,total_inicial,total_mensual,leads(nombre,empresa)').order('updated_at', { ascending: false }).limit(100);
    if (r.error) { mensaje('No se pudo cargar: ' + r.error.message, 'error'); return; }
    var ul = el('ul', { class: 'cz-lista' }), dlg;
    r.data.forEach(function (x) {
      var li = el('li', null, [
        el('div', null, [el('strong', { text: x.titulo }), el('p', { text: [x.leads ? x.leads.empresa || x.leads.nombre : 'Sin cliente', pesos(x.total_inicial) + (Number(x.total_mensual) ? ' y ' + pesos(x.total_mensual) + ' al mes' : ''), fmtCambio.format(new Date(x.updated_at))].join(' · ') })]),
        el('div', { class: 'cz-acciones', style: 'margin:0' }, [
          boton('Abrir', 'btn-link', async function () { if (puedeDejar() && await abrir(x.id)) dlg.close(); }, { 'aria-label': 'Abrir ' + x.titulo }),
          boton('Duplicar', 'btn-link', async function () {
            if (!puedeDejar() || !await abrir(x.id)) return;
            p.id = null; p.titulo = (p.titulo + ' (copia)').slice(0, 160); p.lead_id = null; p.datos.inicio = hoy();
            guardada = '';
            history.replaceState(null, '', location.pathname);
            pintar();
            dlg.close();
            mensaje('Es una copia: elige el cliente y guárdala.');
          }, { 'aria-label': 'Duplicar ' + x.titulo }),
          boton('Eliminar', 'btn-link', async function (e) {
            var b = e.currentTarget;
            // Segundo clic en el mismo botón: evita borrar por error.
            if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = '¿Eliminar?'; return; }
            var d = await db.from('propuestas').delete().eq('id', x.id);
            if (d.error) { b.textContent = 'No se pudo'; return; }
            li.remove();
            if (p.id === x.id) { p.id = null; guardada = ''; history.replaceState(null, '', location.pathname); pintarResumen(); }
          }, { 'aria-label': 'Eliminar ' + x.titulo })])
      ]);
      ul.appendChild(li);
    });
    dlg = dialogo('Mis propuestas', [r.data.length ? ul : el('p', { text: 'Todavía no guardas ninguna.' })]);
  }

  // ---------- Controles ----------
  function alCambiar(id, hacer, evento) { $(id).addEventListener(evento || 'input', function () { hacer($(id).value); pintarPlanes(); pintarCondiciones(); pintarResumen(); }); }
  alCambiar('lead', function (v) { p.lead_id = v || null; }, 'change');
  alCambiar('titulo', function (v) { p.titulo = v; });
  alCambiar('objetivo', function (v) { p.datos.objetivo = v.trim(); });
  alCambiar('maqueta', function (v) { p.datos.maqueta_url = v.trim(); });
  alCambiar('desc-tipo', function (v) { p.datos.descuento.tipo = v; p.datos.descuento.valor = 0; $('desc-valor').value = ''; }, 'change');
  alCambiar('desc-valor', function () { var n = numero('desc-valor'); p.datos.descuento.valor = p.datos.descuento.tipo === 'porcentaje' ? Math.min(100, n) : n; });
  alCambiar('desc-motivo', function (v) { p.datos.descuento.motivo = v; });
  alCambiar('pct', function (v) { p.datos.pct_inicio = Number(v); });
  alCambiar('iva', function (v) { p.datos.iva = v; }, 'change');
  alCambiar('inicio', function (v) { p.datos.inicio = v || null; }, 'change');
  // Vacío: vuelve al plazo calculado.
  alCambiar('dias', function () { p.datos.dias = numero('dias') || null; });
  alCambiar('dias-plan', function () { p.datos.dias_plan = numero('dias-plan'); });
  alCambiar('meses', function () { p.datos.meses = numero('meses'); });
  ['desc-valor', 'dias', 'dias-plan', 'meses', 'inicio'].forEach(function (id) { $(id).addEventListener('blur', function () { setTimeout(pintarCondiciones); }); });
  $('btn-sin-plan').addEventListener('click', function () {
    p.datos.sin_plan = !p.datos.sin_plan;
    p.datos.plan_elegido = false;
    p.datos.plan = null;
    proponerPlan();
    pintar();
  });
  $('btn-guardar').addEventListener('click', guardar);
  $('btn-aprobar').addEventListener('click', aprobarTodo);
  $('btn-abrir').addEventListener('click', listado);
  $('btn-presentar').addEventListener('click', presentar);
  $('btn-cotizar').addEventListener('click', function () { documento('cotizacion'); });
  $('btn-contrato').addEventListener('click', function () { documento('contrato'); });
  $('btn-nueva').addEventListener('click', function () {
    if (!puedeDejar()) return;
    nueva();
    history.replaceState(null, '', location.pathname);
    cerrarNota();
    mensaje('');
    pintar();
  });
  $('barra').addEventListener('click', function (e) { e.preventDefault(); $('resumen').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); });
  new IntersectionObserver(function (e) { $('barra').classList.toggle('oculta', e[0].isIntersecting); }).observe($('resumen'));
  window.addEventListener('beforeunload', function (e) { if (hayCambios()) e.preventDefault(); });
  $('btn-salir').addEventListener('click', async function () { await db.auth.signOut(); location.replace('/panel/'); });
  db.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') location.replace('/panel/'); });

  // ---------- Inicio ----------
  async function iniciar() {
    var s = await db.auth.getSession(), session = s.data && s.data.session;
    if (!session) { location.replace('/panel/'); return; }
    var admin = await db.from('administradores').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (admin.error || !admin.data) { location.replace('/panel/'); return; }
    $('usuario').textContent = session.user.email;

    var r = await Promise.all([
      db.from('leads').select('id,nombre,empresa,estado').neq('estado', 'perdido').order('updated_at', { ascending: false }),
      db.from('cotizador_items').select('id,tipo,datos,aprobado').order('orden').order('id')
    ]);
    leads = r[0].data || [];
    if (r[1].error && r[1].error.code === 'PGRST205') throw new Error('falta activar el catálogo en la base de datos (migración 0028).');
    if (r[1].error) throw new Error(r[1].error.message);
    armarCatalogo(r[1].data);
    if (!planes.length) throw new Error('el catálogo no tiene planes.');
    leads.forEach(function (l) { $('lead').appendChild(el('option', { value: l.id, text: l.nombre + (l.empresa ? ' · ' + l.empresa : '') })); });

    var q = new URLSearchParams(location.search), lead = buscar(leads, q.get('lead'));
    nueva(lead && lead.id);
    $('cargando').hidden = true;
    $('vista').hidden = false;
    pintar();
    if (q.get('propuesta')) await abrir(q.get('propuesta'));
  }
  iniciar().catch(function (e) { $('cargando').textContent = 'No se pudo cargar el cotizador: ' + e.message; });
})();
