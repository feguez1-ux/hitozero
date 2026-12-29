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
  var COPIA = ['id', 'grupo', 'nombre', 'resumen', 'incluye', 'sirve', 'depende', 'aparte', 'inicial', 'desde', 'unidad', 'cantidad', 'mensual', 'dias', 'horas', 'requiere', 'opcionDe', 'tareas', 'pendiente'];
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
  var fmtDia = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  var fmtMes = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', month: 'long' });
  var fmtHoras = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });
  var fmtCambio = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium' });

  var DESCUENTO_MAX = 15;  // porcentaje sobre el inicial desde el que se avisa

  var leads = [], servicios = [], planes = [];
  var p = null;         // propuesta en pantalla
  var guardada = '';    // la última versión guardada, para saber si hay cambios
  var abiertos = {};    // servicios con el detalle desplegado
  var relojNota = null;
  var paso = 0;         // 0 a 4, o 'detalle'
  var antesDelDetalle = 0;
  var fasesCerradas = {};
  var FASES = Calculo.fases.map(function (f) { return f[0]; });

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
  function fechaCorta(ymd) { return fmtDia.format(new Date(ymd + 'T12:00:00Z')); }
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
    servicios = de('servicio').map(Calculo.cuadrar);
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
        pct_inicio: 50, inicio: hoy(), horas_dia: 6, dias: null, dias_plan: 30, meses: 6
      }
    };
    proponerPlan();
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
    p.datos.plan = clonar(buscar(planes, recomendado(p.datos.servicios).id));
  }
  // El plan más completo que no encarece la mensualidad más de un 20% respecto del más barato.
  function recomendado(elegidos) {
    var totales = planesVisibles().map(function (x) { return { id: x.id, total: Calculo.calcular({ servicios: elegidos, plan: x }).mensual.neto }; });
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

  // ---------- Pasos ----------
  var PASOS = ['Cliente', 'Qué incluye', 'Acompañamiento', 'Pago y fechas', 'Presentar'];
  function ir(n, sinFoco) {
    if (n === 'detalle' && paso !== 'detalle') antesDelDetalle = paso;
    paso = n;
    document.querySelectorAll('.cz-paso').forEach(function (s) { s.hidden = s.getAttribute('data-paso') !== String(n); });
    $('pasos').hidden = n === 'detalle';
    $('btn-detalle').hidden = n === 'detalle';
    pintarPasos();
    mensaje('');
    if (sinFoco) return;
    window.scrollTo(0, 0);
    $('q-' + n).focus({ preventScroll: true });
  }
  function verDetalle(id) {
    ir('detalle');
    var caja = $(id);
    caja.open = true;
    caja.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  function pintarPasos() {
    var cont = $('pasos'), vacia = !p.datos.servicios.length;
    cont.textContent = '';
    PASOS.forEach(function (nombre, i) {
      var b = boton(nombre, i < paso ? 'hecho' : '', function () { ir(i); }, { 'aria-label': 'Paso ' + (i + 1) + ': ' + nombre, 'aria-current': i === paso ? 'step' : null });
      b.disabled = i > 1 && vacia;
      cont.append(el('li', null, [b]));
    });
    $('btn-atras').hidden = !paso || paso === 'detalle';
    $('btn-siguiente').hidden = paso === 4;
    $('btn-siguiente').textContent = paso === 'detalle' ? 'Volver a la propuesta' : 'Siguiente';
    $('btn-siguiente').disabled = paso === 1 && vacia;
  }

  // Lo que se activa por tema. La puesta en marcha entra y sale junto con lo que la requiere.
  function cambiarServicios(lista, poner, foco) {
    var antes = clonar(p.datos), actuales = ids(), todos = visibles(), marcha = BASE.puestaEnMarcha, nuevos = actuales;
    lista.forEach(function (id) {
      nuevos = (poner ? Calculo.agregar(id, nuevos, todos) : Calculo.quitar(id, nuevos, todos)).ids;
    });
    var usaBase = function (l) { return l.some(function (id) { return marcha.indexOf(id) < 0 && (buscar(todos, id).requiere || []).length; }); };
    if (poner && usaBase(nuevos) && !usaBase(actuales)) marcha.forEach(function (id) { if (buscar(todos, id) && nuevos.indexOf(id) < 0) nuevos.push(id); });
    if (!poner && usaBase(actuales) && !usaBase(nuevos)) nuevos = nuevos.filter(function (id) { return marcha.indexOf(id) < 0; });
    ponerIds(nuevos);
    pintar();
    var ajenos = function (l) { return l.filter(function (id) { return lista.indexOf(id) < 0 && marcha.indexOf(id) < 0; }).map(function (id) { return '“' + buscar(todos, id).nombre + '”'; }); };
    var mas = ajenos(nuevos.filter(function (id) { return actuales.indexOf(id) < 0; })), menos = ajenos(actuales.filter(function (id) { return nuevos.indexOf(id) < 0; }));
    var partes = [];
    if (mas.length) partes.push('También agregué ' + mas.join(', ') + ', porque lo necesita para funcionar.');
    if (menos.length) partes.push('También quité ' + menos.join(', ') + (poner ? ', porque se elige una sola alternativa.' : ', porque no funciona sin eso.'));
    if (partes.length) nota(partes.join(' '), antes); else cerrarNota();
    var n = document.querySelector('[data-foco="' + foco + '"],[data-sub^="' + foco + '"]');
    if (n) n.focus({ preventScroll: true });
  }
  function valores(lista) {
    var i = lista.reduce(function (t, s) { return t + Calculo.valor(s); }, 0), m = lista.reduce(function (t, s) { return t + (s.mensual || 0); }, 0);
    return el('div', { class: 'cz-precio' }, [i || !m ? el('strong', { text: pesos(i) }) : null, m ? el('strong', { text: (i ? '+ ' : '') + pesos(m) }) : null, m ? 'al mes' : null]);
  }
  // Temas y subtemas. El monto del tema es la suma exacta de lo que se ve marcado dentro.
  var temasAbiertos = {};
  function lectura() { return p.datos.lectura || { visto: [], servicios: [], otras: [], preguntas: [] }; }
  function alternarSubtema(s, t) {
    if (t.fija) { // sin lo indispensable no funciona: sale el servicio completo
      var antes = clonar(p.datos);
      cambiarServicios([s.id], false, s.id);
      nota('Quité “' + s.nombre + '” completo, porque “' + t.nombre + '” es indispensable para que funcione.', antes);
      return;
    }
    t.puesta = !Calculo.activa(t);
    pintar();
    var n = document.querySelector('[data-sub="' + s.id + '/' + t.id + '"]');
    if (n) n.focus({ preventScroll: true });
  }
  function fila(casilla, nombre, detalle, sello, valor) {
    var texto = el('span', null, [el('strong', { text: nombre }), sello ? el('span', { class: 'cz-visto', text: sello }) : null, detalle ? el('small', { text: detalle }) : null]);
    return el('li', null, [casilla ? el('label', null, [casilla, texto]) : el('div', { class: 'cz-fija' }, [texto]), typeof valor === 'string' ? el('div', { class: 'cz-precio' }, [el('strong', { text: valor })]) : valor]);
  }
  function casillaDe(puesta, clave, hacer) {
    var c = el('input', { type: 'checkbox', 'data-sub': clave });
    c.checked = puesta;
    c.addEventListener('change', hacer);
    return c;
  }
  // La preparación y las pruebas de un tema: se abre para ver cada tarea, editarla o sacarla de esta propuesta.
  var trabajoAbierto = {};
  var RIESGO = {
    planificacion: 'Ese trámite tendría que hacerlo el cliente antes de partir.',
    requerimientos: 'Se construye sin acordarlo antes: es más probable tener que rehacer trabajo.',
    diseno: 'Se construye sin acordar antes cómo se verá: el cliente puede pedir cambios al final.',
    pruebas: 'Se entrega sin probarlo: los errores los encontraría el cliente.',
    entrega: 'Alguien tendrá que hacerlo aparte para que quede funcionando.'
  };
  function conEditar(s, caja) {
    caja.classList.add('cz-editable');
    caja.append(boton('Editar', 'btn-link', function () { editar(buscar(visibles(), s.id), 'servicio'); }, { 'aria-label': 'Editar ' + s.nombre }));
    return caja;
  }
  function filaTrabajo(tema, lista) {
    var suma = lista.reduce(function (t, x) { return t + (x.va ? x.t.valor * x.u : 0); }, 0), fuera = lista.filter(function (x) { return !x.va; }).length;
    var caja = el('details', { class: 'cz-trabajo', 'data-trabajo': tema }), grupos = [];
    lista.forEach(function (x) {
      var g = grupos.find(function (y) { return y.s === x.s; });
      if (!g) grupos.push(g = { s: x.s, tareas: [] });
      g.tareas.push(x);
    });
    caja.open = !!trabajoAbierto[tema];
    caja.addEventListener('toggle', function (e) { e.stopPropagation(); trabajoAbierto[tema] = caja.open; });
    caja.append(el('summary', null, [
      el('span', null, [el('strong', { text: 'Diseño, configuración y pruebas' }), el('small', { text: plural(lista.length - fuera, 'tarea', 'tareas') + (fuera ? ', ' + plural(fuera, 'sacada', 'sacadas') : '') + '. Toca para ver o cambiar.' })]),
      el('span', { class: 'cz-precio' }, [el('strong', { text: pesos(suma) })])]));
    grupos.forEach(function (g) {
      var total = g.tareas.reduce(function (t, x) { return t + (x.va ? x.t.valor * x.u : 0); }, 0);
      caja.append(el('div', { class: 'cz-trabajo-de' }, [el('span', { text: 'Para “' + g.s.nombre + '”' }), el('span', { text: pesos(total) })]),
        el('ul', { class: 'cz-adicionales' }, g.tareas.map(function (x) { return filaTarea(x); })));
    });
    caja.append(el('p', { class: 'muted', text: 'Los cambios valen solo para esta propuesta. Lo que saques aparece como “No incluye” en la cotización formal. Para quitar un servicio completo, desmarca su función principal: también se va su parte de aquí.' }));
    var quedan = fuera < lista.length;
    caja.append(boton(quedan ? 'Sacar todo de esta propuesta' : 'Volver a incluir todo', 'btn-link', function () {
      var antes = clonar(p.datos);
      lista.forEach(function (x) { if (x.va === quedan) incluirTarea(x.t, !quedan); });
      pintar();
      if (quedan) nota('Saqué ' + pesos(suma) + ' de preparación y pruebas. Se construiría sin acordar antes los detalles y se entregaría sin probar.', antes); else cerrarNota();
      enfocar('[data-trabajo="' + tema + '"] summary');
    }));
    return el('li', { class: 'cz-con-trabajo' }, [caja]);
  }
  function incluirTarea(t, va) {
    if (va) { delete t.sacada; if (!t.fija) t.puesta = true; } else if (t.fija) t.sacada = true; else t.puesta = false;
  }
  // Una línea con precio: horas × valor por hora = monto. Las horas y el valor por hora son solo para Felipe.
  function porHora(t) { return Number(t.horas) > 0 ? Math.round(t.valor / t.horas) : 0; }
  function cambiada(t) { return !!t.original && (t.original.valor !== t.valor || t.original.horas !== t.horas); }
  function cuentaDe(t, u) { return (Number(t.horas) > 0 ? fmtHoras.format(t.horas) + ' h × ' + pesos(porHora(t)) + ' la hora' : 'Sin horas estimadas') + (u > 1 ? ' × ' + u : ''); }
  // Deja igual el total del servicio con la suma de sus tareas, y recuerda el valor con que venía.
  function ponerValor(s, t, horas, valor) {
    var o = t.original || { horas: t.horas || 0, valor: t.valor || 0 };
    t.horas = Math.max(0, Math.round((Number(horas) || 0) * 100) / 100);
    t.valor = Math.max(0, Math.round(Number(valor) || 0));
    if (o.horas === t.horas && o.valor === t.valor) delete t.original; else t.original = o;
    var base = s.tareas.filter(function (x) { return !x.extra; });
    s.inicial = base.reduce(function (n, x) { return n + (x.valor || 0); }, 0);
    s.horas = base.reduce(function (n, x) { return n + (Number(x.horas) || 0); }, 0);
  }
  function avisarCambio(texto, antes) {
    var a = Calculo.calcular(antes), b = cuentas(), t = [texto];
    if (a.inicial.total !== b.inicial.total) t.push('Pago inicial: de ' + pesos(a.inicial.total) + ' a ' + pesos(b.inicial.total) + '.');
    if (a.entrega !== b.entrega) t.push('Entrega: del ' + fechaCorta(a.entrega) + ' al ' + fechaCorta(b.entrega) + '.');
    nota(t.join(' '), antes);
  }
  function filaTarea(x) {
    var s = x.s, t = x.t, clave = s.id + '/' + t.id;
    var c = casillaDe(x.va, clave, x.alternar || function () {
      var antes = clonar(p.datos);
      incluirTarea(t, !x.va);
      pintar();
      if (x.va) nota('Saqué “' + t.nombre + '”. ' + (x.riesgo || RIESGO[t.fase] || ''), antes); else cerrarNota();
      enfocar('[data-sub="' + clave + '"]');
    });
    var valor = el('div', { class: 'cz-precio cz-editable' }, [x.va && cambiada(t) && t.original.valor !== t.valor ? el('s', { text: pesos(t.original.valor * x.u) }) : null, el('strong', { text: (x.va ? '' : '+ ') + pesos(t.valor * x.u) }),
      boton('Editar', 'btn-link', function () { editarLinea(li, s, t, x.u, clave); }, { 'aria-label': 'Editar horas y valor de ' + t.nombre, 'data-valor': clave })]);
    var li = fila(c, t.nombre, cuentaDe(t, x.u) + (x.va || x.alternar ? '' : '. ' + (x.riesgo || RIESGO[t.fase] || '')), x.sello || '', valor);
    return li;
  }
  function editarLinea(li, s, t, u, clave) {
    var o = t.original || { horas: t.horas || 0, valor: t.valor || 0 };
    var h = el('input', { type: 'number', min: '0', step: '0.25', inputmode: 'decimal' }), v = el('input', { type: 'number', min: '0', step: '1000', inputmode: 'numeric' }), m = el('input', { type: 'number', min: '0', step: '1000', inputmode: 'numeric' });
    var poner = function (horas, valor) { h.value = horas; m.value = valor; v.value = horas > 0 ? Math.round(valor / horas) : ''; v.disabled = !(horas > 0); };
    poner(t.horas || 0, t.valor || 0);
    // La hora no viene siempre exacta: se parte del monto y solo se recalcula lo que él cambia.
    var tarifa = t.horas > 0 ? t.valor / t.horas : 0;
    h.addEventListener('input', function () { var n = Number(h.value) || 0; v.disabled = !(n > 0); if (n > 0) { if (!tarifa) tarifa = (Number(m.value) || 0) / n; m.value = Math.round(n * tarifa); v.value = Math.round(tarifa); } });
    v.addEventListener('input', function () { tarifa = Number(v.value) || 0; m.value = Math.round((Number(h.value) || 0) * tarifa); });
    m.addEventListener('input', function () { var n = Number(h.value) || 0; if (n > 0) { tarifa = (Number(m.value) || 0) / n; v.value = Math.round(tarifa); } });
    function listo() {
      var antes = clonar(p.datos), era = [t.horas || 0, t.valor || 0];
      ponerValor(s, t, h.value, m.value);
      pintar();
      if (era[0] !== t.horas || era[1] !== t.valor) avisarCambio('“' + t.nombre + '” quedó en ' + pesos(t.valor) + ', solo en esta propuesta.', antes);
      enfocar('[data-valor="' + clave + '"]');
    }
    function salir() { pintar(); enfocar('[data-valor="' + clave + '"]'); }
    li.className = 'cz-editando';
    li.textContent = '';
    li.append(el('strong', { text: t.nombre + (u > 1 ? ' (por unidad)' : '') }),
      el('div', { class: 'cz-cuenta' }, [campo('Horas', h), el('span', { 'aria-hidden': 'true', text: '×' }), campo('Valor por hora', v), el('span', { 'aria-hidden': 'true', text: '=' }), campo('Monto', m)]),
      el('small', { text: 'Si cambias las horas o el valor por hora, se calcula el monto. Si cambias el monto, se mantienen las horas y se ajusta el valor por hora.' }),
      el('div', { class: 'lm-botones' }, [boton('Listo', 'btn', listo), boton('Cancelar', 'btn-link', salir),
        cambiada(t) ? boton('Volver al original: ' + pesos(o.valor), 'btn-link', function () { poner(o.horas, o.valor); listo(); }) : null,
        enCatalogo(s, t) ? botonCatalogo('Guardar en mi catálogo', function () { ponerValor(s, t, h.value, m.value); return [{ s: s, t: t }]; }) : null]));
    li.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); listo(); } if (e.key === 'Escape') salir(); });
    h.focus(); h.select();
  }
  // ---------- Valor por hora de un tema o de toda la propuesta ----------
  function conHoras(lista) { return lista.reduce(function (l, s) { return l.concat((s.tareas || []).filter(function (t) { return Number(t.horas) > 0; }).map(function (t) { return { s: s, t: t }; })); }, []); }
  function promedio(lista) {
    var h = 0, v = 0;
    lista.forEach(function (s) { (s.tareas || []).forEach(function (t) { var u = s.unidad ? Math.max(1, s.cantidad || 1) : 1; if (Calculo.activa(t) && t.horas > 0) { h += t.horas * u; v += t.valor * u; } }); });
    return { horas: h, hora: h ? Math.round(v / h) : 0 };
  }
  function aplicarHora(lista, hora, donde, foco) {
    var antes = clonar(p.datos);
    conHoras(lista).forEach(function (x) { ponerValor(x.s, x.t, x.t.horas, x.t.horas * hora); });
    pintar();
    avisarCambio('Puse ' + pesos(hora) + ' la hora en ' + donde + '.', antes);
    enfocar(foco);
  }
  function formHora(lista, donde, foco) {
    var n = el('input', { type: 'number', min: '0', step: '1000', inputmode: 'numeric', 'data-hora': foco, 'aria-label': 'Nuevo valor por hora para ' + donde });
    n.value = promedio(lista).hora;
    var usar = function () { var v = Math.round(Number(n.value) || 0); if (v > 0) aplicarHora(lista, v, donde, '[data-hora="' + foco + '"]'); };
    n.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); usar(); } });
    return el('div', { class: 'cz-hora' }, [n, boton('Aplicar a ' + donde, 'btn-link', usar)]);
  }
  function filaHoras(tema, lista) {
    var m = promedio(lista);
    if (!m.horas) return null;
    return el('li', { class: 'cz-horas-tema' }, [el('div', null, [el('strong', { text: fmtHoras.format(m.horas) + ' horas en este tema' }), el('small', { text: 'Promedio de ' + pesos(m.hora) + ' la hora. Puedes poner uno solo para todas sus líneas.' })]), formHora(lista, 'este tema', tema)]);
  }
  function pintarHoras() {
    var cont = $('horas'), l = p.datos.servicios, m = promedio(l), cambios = conCambios(), abierto = !!cont.querySelector('details[open]');
    cont.textContent = '';
    cont.hidden = !m.horas;
    if (!m.horas) return;
    var caja = el('details', { class: 'card cz-avanzado' }, [
      el('summary', null, [el('h3', { text: 'Valor por hora: ' + pesos(m.hora) + ' en promedio' }), el('span', { text: fmtHoras.format(m.horas) + ' horas' + (cambios.length ? ' · ' + plural(cambios.length, 'línea cambiada', 'líneas cambiadas') : '') })]),
      el('p', { text: 'Es lo que cobras. Cada línea tiene el suyo, según lo difícil que es: abre un tema y toca Editar. También puedes poner uno solo para toda la propuesta.' }),
      formHora(l, 'toda la propuesta', 'todo'),
      el('p', { class: 'muted', text: 'Solo lo ves tú: las horas y el valor por hora no aparecen en la presentación, la cotización ni el contrato. Tu costo interno es otro dato' + (horaCosto() ? ' (' + pesos(horaCosto()) + ' la hora, un supuesto)' : '') + ' y solo se usa para calcular tu margen.' })]);
    if (cambios.length) caja.append(el('div', { class: 'lm-botones' }, [
      boton('Volver todo al original', 'btn-link', function () {
        var antes = clonar(p.datos);
        cambios.forEach(function (x) { ponerValor(x.s, x.t, x.t.original.horas, x.t.original.valor); });
        pintar();
        avisarCambio('Volví al valor original en ' + plural(cambios.length, 'línea', 'líneas') + '.', antes);
      }),
      cambios.some(function (x) { return enCatalogo(x.s, x.t); }) ? botonCatalogo('Guardar los cambios en mi catálogo', function () { return cambios.filter(function (x) { return enCatalogo(x.s, x.t); }); }) : null]));
    caja.open = abierto;
    cont.append(caja);
  }
  function conCambios() { return p.datos.servicios.reduce(function (l, s) { return l.concat((s.tareas || []).filter(cambiada).map(function (t) { return { s: s, t: t }; })); }, []); }
  function enCatalogo(s, t) { var c = buscar(servicios, s.id); return !!c && !!buscar(c.tareas || [], t.id); }
  // Pide un segundo toque, porque cambia el precio de las próximas propuestas.
  function botonCatalogo(texto, cuales) {
    var b = boton(texto, 'btn-link', async function () {
      if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = '¿Usarlo en las próximas propuestas? Toca otra vez'; return; }
      b.disabled = true;
      cerrarNota();
      var lista = cuales(), error = await guardarEnCatalogo(lista);
      pintar();
      if (error) mensaje('No se pudo guardar en el catálogo: ' + error + '. En esta propuesta sí quedó.', 'error');
      else mensaje('Guardado en tu catálogo. Las propuestas que ya tenías guardadas no cambian.', 'ok');
    });
    return b;
  }
  async function guardarEnCatalogo(lista) {
    var porServicio = [];
    lista.forEach(function (x) { if (porServicio.indexOf(x.s) < 0) porServicio.push(x.s); });
    for (var i = 0; i < porServicio.length; i++) {
      var s = porServicio[i], suyas = lista.filter(function (x) { return x.s === s; }), actual = buscar(servicios, s.id), nuevo = clonar(actual), horas = Number(nuevo.horas) || 0;
      suyas.forEach(function (x) { var t = buscar(nuevo.tareas, x.t.id); ponerValor(nuevo, t, x.t.horas, x.t.valor); delete t.original; });
      // El costo interno sigue a las horas.
      if (nuevo.costo_inicial) nuevo.costo_inicial = Math.max(0, Math.round(nuevo.costo_inicial + (nuevo.horas - horas) * horaCosto()));
      var datos = clonar(nuevo);
      ['id', 'pendiente'].forEach(function (k) { delete datos[k]; });
      var r = await db.from('cotizador_items').upsert({ id: s.id, tipo: 'servicio', datos: datos, aprobado: true });
      if (r.error) return r.error.message;
      nuevo.pendiente = false;
      servicios[servicios.indexOf(actual)] = nuevo;
      suyas.forEach(function (x) { delete x.t.original; });
    }
    return null;
  }
  function enfocar(q) { var n = document.querySelector(q); if (n) n.focus({ preventScroll: true }); }
  function pintarTemas() {
    var cont = $('temas'), otros = $('temas-otros'), x = lectura(), leida = !!p.datos.lectura, abiertos = 0;
    cont.textContent = otros.textContent = '';
    BASE.porTema(visibles()).forEach(function (g) {
      var n = g.tema, puestos = g.servicios.map(function (s) { return buscar(p.datos.servicios, s.id); }).filter(Boolean);
      var enMaqueta = g.servicios.some(function (s) { return x.servicios.indexOf(s.id) >= 0; }), marcha = BASE.puestaEnMarcha;
      var alActivar = g.servicios.filter(function (s) { return !s.bloqueado && (enMaqueta ? x.servicios.indexOf(s.id) >= 0 : n.parte.indexOf(s.id) >= 0); });
      var dentro = el('ul', { class: 'cz-adicionales' }), sumar = el('ul', { class: 'cz-adicionales' }), nombres = [], mensuales = [], trabajo = [], u;
      puestos.forEach(function (s) {
        u = s.unidad ? Math.max(1, s.cantidad || 1) : 1;
        var esBase = marcha.indexOf(s.id) >= 0;
        if (!(s.tareas || []).length) {
          nombres.push(s.nombre);
          dentro.append(fila(casillaDe(true, s.id, function () { cambiarServicios([s.id], false, s.id); }), s.nombre, s.resumen, '', conEditar(s, valores([s]))));
          return;
        }
        s.tareas.forEach(function (t) {
          var va = Calculo.activa(t), clave = s.id + '/' + t.id, visto = x.visto.indexOf(clave) >= 0;
          if (!BASE.esSubtema(s, t)) { trabajo.push({ s: s, t: t, va: va, u: u }); return; }
          if (va) nombres.push(t.nombre);
          var li = filaTarea({ s: s, t: t, va: va, u: u, sello: visto ? 'en la maqueta' : '', alternar: esBase && t.fija ? null : function () { alternarSubtema(s, t); }, riesgo: 'Es parte de la base: sin esto el sistema puede no funcionar o quedar sin respaldo.' });
          (va || !t.extra ? dentro : sumar).append(li);
        });
        if (s.mensual) mensuales.push(fila(null, 'Uso mensual: ' + s.nombre, p.datos.plan && (p.datos.plan.cubre || []).indexOf(s.id) >= 0 ? 'Ya viene en el plan ' + p.datos.plan.nombre + '.' : '', '', conEditar(s, el('div', { class: 'cz-precio' }, [el('strong', { text: pesos(s.mensual) + ' al mes' })]))));
      });
      if (trabajo.length) dentro.append(filaTrabajo(n.id, trabajo));
      mensuales.forEach(function (f) { dentro.append(f); });
      var hs = filaHoras(n.id, puestos);
      if (hs) dentro.append(hs);
      g.servicios.forEach(function (s) {
        if (puestos.some(function (y) { return y.id === s.id; })) return;
        var c = casillaDe(false, s.id, function () { cambiarServicios([s.id], true, s.id); });
        c.disabled = !!s.bloqueado;
        sumar.append(fila(c, s.nombre, s.bloqueado ? 'Todavía no lo ofrezcas: Hito Zero aún no lo tiene listo.' : s.resumen, x.servicios.indexOf(s.id) >= 0 ? 'en la maqueta' : '', valores([s])));
      });
      var activo = puestos.length > 0, llave = n.id === 'base' || !(activo || alActivar.length) ? null : boton('', 'cz-llave', function () {
        temasAbiertos[n.id] = !activo;
        cambiarServicios((activo ? puestos : alActivar).map(function (s) { return s.id; }), !activo, n.id);
      }, { role: 'switch', 'aria-checked': String(activo), 'aria-label': n.nombre, 'data-foco': n.id });
      var i = puestos.reduce(function (t, s) { return t + Calculo.valor(s); }, 0);
      var ver = el('details', { class: 'cz-mas' }, [el('summary', { text: activo ? plural(nombres.length, 'subtema', 'subtemas') : 'Ver qué trae' }), dentro.children.length ? dentro : null, sumar.children.length ? el('h4', { text: activo ? 'También puedes sumar' : 'Puedes elegir' }) : null, sumar.children.length ? sumar : null]);
      ver.open = !!temasAbiertos[n.id];
      if (ver.open) abiertos++;
      ver.addEventListener('toggle', function () { temasAbiertos[n.id] = ver.open; caja.classList.toggle('abierto', ver.open); botonTemas(); });
      var caja = el('article', { class: 'cz-servicio cz-tema' + (activo ? ' puesto' : '') + (ver.open ? ' abierto' : ''), 'data-tema': n.id }, [
        el('div', { class: 'cz-fila' }, [el('h3', { text: n.nombre }), activo ? el('strong', { class: 'cz-monto', text: pesos(i) }) : null, llave || el('span', { class: 'cz-hueco' })]),
        el('p', { class: 'cz-res', text: activo ? nombres.join(' · ') : n.texto }),
        !activo && enMaqueta ? el('p', { class: 'cz-falta', text: 'Aparece en la maqueta y no está en este precio.' }) : null,
        !activo && alActivar.length ? valores(alActivar) : null, ver]);
      (activo || enMaqueta ? cont : otros).append(caja);
    });
    $('temas-nota').hidden = !leida;
    $('temas-vacio').hidden = cont.children.length > 0;
    $('temas-mas').hidden = !otros.children.length;
    if (!cont.children.length) $('temas-mas').open = true;
    pintarLectura(x, leida);
    botonTemas();
  }
  function botonTemas() {
    var l = Array.from(document.querySelectorAll('#temas .cz-tema > details')), b = $('btn-temas');
    b.hidden = !l.length;
    b.textContent = l.some(function (d) { return !d.open; }) ? 'Ver todos los subtemas' : 'Cerrar todos';
  }
  // Lo que se vio en la maqueta y no tiene precio, y lo que conviene preguntar. Es solo para Felipe.
  function pintarLectura(x, leida) {
    var cont = $('leido');
    cont.textContent = '';
    var ejemplos = x.ejemplos || [], pantallas = x.pantallas || [], sueltas = {};
    // Pistas de una función que por sí solas no bastaron para sumar el servicio.
    if (leida) x.visto.forEach(function (k) {
      var s = buscar(servicios, k.split('/')[0]), t = s && buscar(s.tareas || [], k.split('/')[1]);
      if (t && !s.bloqueado && x.servicios.indexOf(s.id) < 0 && ids().indexOf(s.id) < 0) (sueltas[s.id] = sueltas[s.id] || []).push(t.nombre);
    });
    cont.hidden = !leida || !(x.otras.length || x.preguntas.length || ejemplos.length || pantallas.length || Object.keys(sueltas).length);
    if (cont.hidden) return;
    if (Object.keys(sueltas).length) cont.append(el('details', { class: 'card cz-avanzado', id: 'por-confirmar', open: '' }, [
      el('summary', null, [el('h3', { text: 'Por confirmar: ' + plural(Object.keys(sueltas).length, 'función', 'funciones') }), el('span', { text: 'La maqueta da alguna señal. No las sumé al precio' })]),
      el('ul', { class: 'cz-adicionales' }, Object.keys(sueltas).map(function (id) {
        var s = buscar(servicios, id);
        return el('li', null, [el('span', null, [el('strong', { text: s.nombre }), el('small', { text: 'Señal: ' + sueltas[id].join(', ') })]), el('div', { class: 'cz-acciones' }, [valores([s]), boton('Sumar', 'btn-link', function () { alternar(s); }, { 'aria-label': 'Sumar ' + s.nombre })])]);
      }))]));
    if (x.otras.length) cont.append(el('details', { class: 'card cz-avanzado', id: 'sin-precio' }, [
      el('summary', null, [el('h3', { text: 'Sin precio: ' + plural(x.otras.length, 'texto de la maqueta', 'textos de la maqueta') }), el('span', { text: 'No supe a qué subtema corresponden' })]),
      el('ul', { class: 'cz-adicionales' }, x.otras.map(function (t) {
        return el('li', null, [el('span', { text: '“' + t + '”' }), el('div', { class: 'cz-acciones' }, [
          boton('Ponerle precio', 'btn-link', function () { editar(null, 'servicio', t); }, { 'aria-label': 'Ponerle precio a ' + t }),
          boton('No es una función', 'btn-link', function () { quitarSinPrecio(t); $('sin-precio') && ($('sin-precio').open = true); }, { 'aria-label': 'Descartar ' + t })])]);
      }))]));
    if (pantallas.length) {
      var con = pantallas.filter(function (s) { return s.visto.length; }), sin = pantallas.filter(function (s) { return !s.visto.length; });
      cont.append(el('details', { class: 'card cz-avanzado' }, [
        el('summary', null, [el('h3', { text: 'Qué leí en cada pantalla' }), el('span', { text: 'Cada función aparece en la primera pantalla donde la vi' })]),
        el('ul', null, con.map(function (s) {
          return el('li', null, [el('strong', { text: s.nombre || 'Sin título' }), ': ' + s.visto.map(function (k) { var v = buscar(visibles(), k.split('/')[0]), t = v && buscar(v.tareas || [], k.split('/')[1]); return t && t.nombre; }).filter(Boolean).join(', ') + '.']);
        }).concat(sin.length ? [el('li', null, [el('strong', { text: 'Sin funciones reconocidas' }), ': ' + sin.map(function (s) { return s.nombre; }).join(', ') + '.'])] : []))]));
    }
    if (ejemplos.length) cont.append(el('details', { class: 'card cz-avanzado' }, [
      el('summary', null, [el('h3', { text: 'Campos y datos de ejemplo: ' + ejemplos.length }), el('span', { text: 'Nombres, productos y fechas que no tomé como funciones' })]),
      el('p', { text: ejemplos.join(' · ') })]));
    if (x.preguntas.length) cont.append(el('details', { class: 'card cz-avanzado' }, [
      el('summary', null, [el('h3', { text: 'Pregúntaselo al cliente' }), el('span', { text: 'La maqueta no lo muestra y puede cambiar el precio' })]),
      el('ul', null, x.preguntas.map(function (t) { return el('li', { text: t }); }))]));
  }
  function quitarSinPrecio(t) {
    p.datos.lectura.otras = p.datos.lectura.otras.filter(function (o) { return o !== t; });
    pintar();
  }
  function pintarRevisa() {
    var d = p.datos, c = cuentas(), lead = buscar(leads, p.lead_id), cont = $('revisa');
var temas = BASE.porTema(d.servicios).map(function (g) { return g.tema.nombre; }), sinPrecio = lectura().otras.length;
    cont.textContent = '';
    [[0, 'Cliente', lead ? (lead.empresa || lead.nombre) : 'Falta elegirlo'],
      [1, 'Qué incluye', temas.join(', ')],
      [2, 'Acompañamiento', d.plan ? 'Plan ' + d.plan.nombre + ', ' + pesos(c.mensual.total) + ' al mes' : 'Sin plan mensual'],
      [3, 'Pago', pesos(c.inicial.total) + (c.descuento ? ' con descuento' : '') + ', ' + (c.pctInicio === 100 ? 'todo al comenzar' : c.pctInicio + '% al comenzar')]
    ].concat(sinPrecio ? [[1, 'Por revisar', plural(sinPrecio, 'texto', 'textos') + ' de la maqueta sin precio']] : []).forEach(function (x) {
      cont.append(el('li', null, [el('div', null, [el('small', { text: x[1] }), el('span', { text: x[2] })]), boton('Cambiar', 'btn-link', function () { ir(x[0]); }, { 'aria-label': 'Cambiar ' + x[1].toLowerCase() })]));
    });
    $('r-pendiente').hidden = !d.servicios.concat(d.plan || []).some(function (s) { return s.pendiente; });
  }

  // ---------- Pantalla ----------
  $('btn-temas').addEventListener('click', function () {
    var l = Array.from(document.querySelectorAll('#temas .cz-tema > details')), abrir = l.some(function (d) { return !d.open; });
    l.forEach(function (d) { d.open = abrir; });
  });
  function pintar() {
    pintarPasos();
    pintarCambio();
    pintarHoras();
    pintarTemas();
    pintarPartidas();
    pintarGrupos();
    pintarGantt();
    pintarPlanes();
    pintarAdicionales();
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
    var partes = [], inicial = Calculo.valor(Object.assign({}, s, { cantidad: 1 }));
    if (s.inicial || !s.mensual) partes.push(s.desde ? 'desde' : '', el('strong', { text: pesos(inicial) }), s.unidad ? 'por ' + s.unidad : 'una vez');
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
    bloque('Qué incluye', s.incluye && s.incluye.length ? el('ul', null, Calculo.alcance(s).incluye.map(function (i) { return el('li', { text: i }); })) : null);
    bloque('No incluye', Calculo.alcance(s).fuera.join(', '));
    bloque('Para qué sirve', s.sirve);
    bloque('De qué depende el precio', s.depende);
    bloque('Se paga aparte', s.aparte);
    bloque('Necesita', necesita.join(', '));
    bloque('Tiempo de trabajo', s.dias ? plural(s.dias, 'día hábil', 'días hábiles') : null);
    var interna = [];
    if (s.nota) interna.push(el('p', { text: s.nota }));
    if (s.mercado) interna.push(mercado(s.mercado));
    if (s.desde_cero) interna.push(el('p', { text: 'Construirlo desde cero costaría cerca de ' + pesos(s.desde_cero) + '. ' + (s.por_que || '') }));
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

  // ---------- Detalle del proyecto y carta Gantt ----------
  function alternarTarea(x) {
    if (x.tarea.sacada) delete x.tarea.sacada; else x.tarea.puesta = !x.activa;
    pintar();
    var n = document.querySelector('[data-tarea="' + x.servicio.id + '/' + x.tarea.id + '"]');
    if (n) n.focus({ preventScroll: true });
  }
  function rango(x, inicio) { return fechaCorta(Calculo.diaHabil(inicio, x.desde)) + ' al ' + fechaCorta(Calculo.diaHabil(inicio, x.hasta - 1)); }
  function pintarGantt() {
    var cont = $('gantt'), d = p.datos, g = Calculo.cronograma(d), inicio = d.inicio || hoy(), ancho = g.semanas * 5;
    var opcionales = 0;
    cont.textContent = '';
    $('seccion-gantt').hidden = !g.fases.length;
    if (!g.fases.length) return;
    cont.style.setProperty('--semanas', g.semanas);
    function pista(x) {
      var caja = el('div', { class: 'gt-pista' });
      if (x.hasta == null) return caja;
      caja.append(el('span', { class: 'gt-barra', title: rango(x, inicio), style: 'left:' + x.desde / ancho * 100 + '%;width:' + (x.hasta - x.desde) / ancho * 100 + '%' }));
      return caja;
    }
    // Encabezado: meses y, debajo, el día en que parte cada semana del proyecto.
    var meses = [], dias = el('div', { class: 'gt-dias' });
    for (var i = 0; i < g.semanas; i++) {
      var f = Calculo.diaHabil(inicio, i * 5), mes = f.slice(0, 7);
      if (meses.length && meses[meses.length - 1].mes === mes) meses[meses.length - 1].n++; else meses.push({ mes: mes, n: 1, nombre: fmtMes.format(new Date(f + 'T12:00:00Z')) });
      dias.append(el('span', { text: String(Number(f.slice(8))) }));
    }
    cont.append(el('div', { class: 'gt-fila gt-enc' }, [el('span', { text: 'Tarea' }), el('span', { class: 'gt-valor', text: 'Valor' }),
      el('div', { 'aria-hidden': 'true' }, [el('div', { class: 'gt-meses' }, meses.map(function (m) { return el('span', { style: 'flex:' + m.n, text: m.nombre }); })), dias])]));

    g.fases.forEach(function (f) {
      var caja = el('details', { class: 'gt-fase' });
      caja.open = !fasesCerradas[f.id];
      caja.addEventListener('toggle', function () { fasesCerradas[f.id] = !caja.open; botonGantt(); });
      var cuantas = f.tareas.filter(function (x) { return x.activa; }).length;
      caja.append(el('summary', { class: 'gt-fila gt-cabeza' }, [
        el('span', { class: 'gt-nombre' }, [el('strong', { text: f.nombre }), el('small', { text: plural(cuantas, 'tarea', 'tareas') + (cuantas ? ' · ' + rango(f, inicio) : '') })]),
        el('span', { class: 'gt-valor', text: pesos(f.valor) }), pista(f)]));
      f.tareas.forEach(function (x) {
        var t = x.tarea, casilla = el('input', { type: 'checkbox', 'data-tarea': x.servicio.id + '/' + (t.id || '') });
        casilla.checked = x.activa;
        casilla.disabled = !!t.fija && !t.sacada;
        casilla.addEventListener('change', function () { alternarTarea(x); });
        if (t.extra && !x.activa) opcionales++;
        var servicio = boton(x.servicio.nombre, 'gt-servicio', function () { editar(buscar(visibles(), x.servicio.id), 'servicio'); }, { title: 'Cambiar horas, valores o tareas de este servicio' });
        caja.append(el('div', { class: 'gt-fila gt-tarea' + (x.activa ? '' : ' fuera') + (t.extra ? ' extra' : '') }, [
          el('div', { class: 'gt-nombre' }, [
            el('label', null, [casilla, el('span', null, [x.nombre, t.fija ? el('span', { class: 'gt-marca', text: 'indispensable' }) : t.extra ? el('span', { class: 'gt-marca opcional', text: 'opcional' }) : null])]),
            t.sola ? null : servicio]),
          el('span', { class: 'gt-valor', text: (x.activa ? '' : t.extra ? '+ ' : '− ') + pesos(x.valor) }), pista(x)]));
      });
      cont.append(caja);
    });
    $('gantt-pie').textContent = plural(g.dias, 'día hábil', 'días hábiles') + ' en ' + plural(g.semanas, 'semana', 'semanas') + ', desde el ' + fecha(Calculo.diaHabil(inicio, 0)) + '. No descuenta feriados.' +
      (opcionales ? ' ' + plural(opcionales, 'tarea opcional disponible', 'tareas opcionales disponibles') + '.' : '') +
      (d.servicios.some(function (s) { return s.pendiente; }) ? ' Las horas y los valores por tarea son estimaciones por aprobar: toca el nombre del servicio para cambiarlos.' : '');
    botonGantt();
  }
  function botonGantt() {
    var fases = document.querySelectorAll('.gt-fase'), abiertas = document.querySelectorAll('.gt-fase[open]').length;
    $('btn-gantt').textContent = abiertas === fases.length ? 'Cerrar todas las fases' : 'Abrir todas las fases';
  }

  // ---------- Control del presupuesto (solo para Felipe) ----------
  function horaCosto() { return Number((buscar(servicios, 'funcion-hora') || {}).costo_inicial) || 0; }
  // Costo de un servicio según sus tareas marcadas: el del catálogo, más o menos las horas que cambian.
  function costoDe(s) {
    var base = buscar(servicios, s.id);
    if (!base || !base.costo_inicial) return 0;
    return Math.max(0, base.costo_inicial * Calculo.valor(Object.assign({}, s, { inicial: 1, tareas: null })) + (Calculo.horas(s) - Calculo.horas(Object.assign({}, base, { tareas: null, cantidad: s.cantidad }))) * horaCosto());
  }
  function pintarControl() {
    var d = p.datos, hora = horaCosto(), real = d.control || {}, cuerpo = $('ct-filas'), pie = $('ct-total');
    var filas = Calculo.cronograma(d).fases.map(function (f) { return { id: f.id, nombre: f.nombre, horas: f.horas, estimado: Math.round(f.horas * hora) }; });
    var costo = Math.round(d.servicios.reduce(function (t, s) { return t + costoDe(s); }, 0));
    var enHoras = filas.reduce(function (t, f) { return t + f.estimado; }, 0);
    filas.push({ id: 'gastos', nombre: 'Plataforma y otros gastos', horas: null, estimado: Math.max(0, costo - enHoras) });
    cuerpo.textContent = pie.textContent = '';
    var suma = { estimado: 0, comparado: 0, real: 0, llenas: 0 }, peor = null;
    function celda(t, clase) { return el('td', { text: t, class: clase }); }
    function diferencia(n) { return celda((n < 0 ? '−' : '') + pesos(Math.abs(n)), n < 0 ? 'mal' : n > 0 ? 'bien' : null); }
    filas.forEach(function (f) {
      var v = real[f.id], lleno = v != null, gasto = lleno ? Math.round(f.horas == null ? v : v * hora) : 0;
      suma.estimado += f.estimado;
      if (lleno) { suma.comparado += f.estimado; suma.real += gasto; suma.llenas++; if (gasto > f.estimado && (!peor || gasto - f.estimado > peor.exceso)) peor = { nombre: f.nombre, exceso: gasto - f.estimado }; }
      var n = el('input', { type: 'number', min: '0', step: f.horas == null ? '1000' : '0.25', inputmode: 'decimal', 'aria-label': (f.horas == null ? 'Gasto real en pesos: ' : 'Horas reales: ') + f.nombre, placeholder: f.horas == null ? '$' : 'h', 'data-control': f.id });
      n.value = lleno ? v : '';
      n.addEventListener('change', function () {
        var c = Object.assign({}, d.control);
        if (n.value === '') delete c[f.id]; else c[f.id] = Math.max(0, Number(n.value) || 0);
        if (Object.keys(c).length) d.control = c; else delete d.control;
        // Espera a que el foco pase a la celda siguiente antes de volver a dibujar.
        setTimeout(function () {
          var foco = document.activeElement && document.activeElement.getAttribute('data-control');
          pintarControl();
          if (foco) document.querySelector('[data-control="' + foco + '"]').focus({ preventScroll: true });
        });
      });
      cuerpo.append(el('tr', null, [el('th', { scope: 'row', text: f.nombre }), celda(f.horas == null ? '' : fmtHoras.format(f.horas)), celda(pesos(f.estimado)), el('td', null, [n]), celda(lleno ? pesos(gasto) : 'Sin datos', lleno ? null : 'vacio'), lleno ? diferencia(f.estimado - gasto) : celda('')]));
    });
    pie.append(el('tr', null, [el('th', { scope: 'row', text: 'Total' }), celda(fmtHoras.format(filas.reduce(function (t, f) { return t + (f.horas || 0); }, 0))), celda(pesos(suma.estimado)), celda(''), celda(suma.llenas ? pesos(suma.real) : ''), suma.llenas ? diferencia(suma.comparado - suma.real) : celda('')]));
    $('ct-lectura').textContent = !suma.llenas ? 'Tu hora está valorizada en ' + pesos(hora) + ', un supuesto.' :
      (suma.real > suma.comparado ? 'Vas ' + pesos(suma.real - suma.comparado) + ' sobre lo estimado' : 'Vas ' + pesos(suma.comparado - suma.real) + ' bajo lo estimado') + (suma.llenas < filas.length ? ' en las actividades con datos' : '') + '.' +
      (peor ? ' La que más se pasó es ' + peor.nombre + ', por ' + pesos(peor.exceso) + '.' : '') + ' Recuerda guardar la propuesta.';
  }

  function pintarPlanes() {
    var cont = $('planes'), lista = planesVisibles(), mejor = recomendado(p.datos.servicios).id, actual = p.datos.plan && p.datos.plan.id;
    $('b-2').textContent = 'Es un pago mensual que comienza ' + plural(p.datos.dias_plan, 'día', 'días') + ' después de la entrega. Ya marqué el que conviene para lo que elegiste.';
    cont.textContent = '';
    lista.forEach(function (x) {
      var c = Calculo.calcular({ servicios: p.datos.servicios, plan: x }), puesto = x.id === actual;
      cont.appendChild(el('article', { class: 'cz-plan' + (puesto ? ' puesto' : '') }, [
        x.id === mejor ? el('span', { class: 'cz-sello', text: 'Te recomiendo este' }) : null,
        el('h3', { text: x.nombre }), el('p', { text: x.resumen }),
        el('div', { class: 'cz-plan-precio' }, [pesos(c.mensual.neto), el('small', { text: ' al mes' })]),
        c.adicionales.length ? el('p', { text: 'Plan ' + pesos(x.mensual) + ' más ' + c.adicionales.map(function (s) { return s.nombre + ' ' + pesos(s.mensual); }).join(', ') + '.' }) : null,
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

  // ---------- Maqueta del cliente ----------
  var MARKETING = ['conexion-redes', 'agente-marketing', 'estrategia-grafica', 'contenido-12']; // lo que se ofrece para seguir creciendo
  function adicional(s) { return { id: s.id, nombre: s.nombre, resumen: s.resumen, inicial: s.inicial || 0, mensual: s.mensual || 0, desde: s.desde, unidad: s.unidad }; }
  function ponerAdicionales(lista) {
    p.datos.adicionales = servicios.filter(function (s) { return lista.indexOf(s.id) >= 0 && !s.bloqueado; }).map(adicional);
  }
  function pintarAdicionales() {
    var puestos = ids(), marcados = (p.datos.adicionales || []).map(function (x) { return x.id; }), cerca = $('adicionales'), otros = $('adicionales-otros');
    cerca.textContent = otros.textContent = '';
    servicios.forEach(function (s) {
      if (s.bloqueado || s.grupo === 'base' || puestos.indexOf(s.id) >= 0) return;
      var va = marcados.indexOf(s.id) >= 0, casilla = el('input', { type: 'checkbox', 'data-adicional': s.id });
      casilla.checked = va;
      casilla.addEventListener('change', function () {
        ponerAdicionales(casilla.checked ? marcados.concat(s.id) : marcados.filter(function (x) { return x !== s.id; }));
        pintarAdicionales();
        document.querySelector('[data-adicional="' + s.id + '"]').focus({ preventScroll: true });
      });
      (va || MARKETING.indexOf(s.id) >= 0 ? cerca : otros).append(el('li', null, [el('label', null, [casilla, el('span', null, [el('strong', { text: s.nombre }), el('small', { text: s.resumen })])]), precio(s)]));
    });
    otros.parentNode.hidden = !otros.children.length;
  }
  // Arma los servicios con lo que muestra la maqueta. Devuelve lo que decidió, para contárselo a Felipe.
  // modo: "sumar" conserva lo que él ya cambió; "rehacer" parte de los valores actuales; "sola" no toca los servicios.
  function armarDesdeMaqueta(x, modo, antes) {
    var ahora = [], despues = [], vistos = [], previa = antes.lectura || null, habia = ids(), r = { fuera: [], sinMarcar: [], aparte: [], viejos: [] };
    x.partes.forEach(function (y) {
      y.servicios.forEach(function (id) {
        var s = buscar(servicios, id);
        if (!s) return;
        vistos.push(id);
        if (!s.bloqueado) (y.despues ? despues : ahora).push(id);
      });
    });
    if (!x.partes.length) modo = 'sola';
    if (modo !== 'sola') {
      var todos = visibles(), propios = p.datos.servicios.filter(function (s) { return !buscar(servicios, s.id); }).map(function (s) { return s.id; });
      var lista = modo === 'rehacer' ? propios : habia, vistoAntes = previa ? previa.visto : [];
      if (ahora.some(function (id) { return (buscar(todos, id).requiere || []).length; })) ahora = BASE.puestaEnMarcha.concat(ahora);
      if (modo === 'rehacer') {
        p.datos.servicios = p.datos.servicios.filter(function (s) { return !buscar(servicios, s.id); }); // el resto parte con los valores del catálogo
        p.datos.plan_elegido = p.datos.sin_plan = false;
        todos = visibles();
      } else {
        var puestosAntes = previa ? previa.puestos || (previa.servicios.some(function (id) { return habia.indexOf(id) >= 0; }) ? previa.servicios : []) : [];
        // Lo que Felipe había quitado, y la alternativa que ya eligió, se respetan.
        ahora = ahora.filter(function (id) {
          var s = buscar(todos, id), otra = s.opcionDe && habia.some(function (h) { return h !== id && (buscar(todos, h) || {}).opcionDe === s.opcionDe; });
          if (habia.indexOf(id) >= 0 || !(otra || puestosAntes.indexOf(id) >= 0)) return true;
          r.fuera.push(s.nombre);
          return false;
        });
        // Lo que puso la maqueta anterior y no está en esta sale, salvo que él lo haya cambiado.
        var necesarios = ahora.reduce(function (l, id) { return Calculo.agregar(id, l, todos).ids; }, []);
        puestosAntes.forEach(function (id) {
          var s = buscar(p.datos.servicios, id);
          if (!s || necesarios.indexOf(id) >= 0 || !igualAlCatalogo(s, vistoAntes)) return;
          var q = Calculo.quitar(id, lista, todos);
          if (!q.quitados.some(function (o) { return necesarios.indexOf(o) >= 0; })) lista = q.ids;
        });
        r.aparte = lista.filter(function (id) { return necesarios.indexOf(id) < 0; }).map(function (id) { return buscar(todos, id).nombre; });
      }
      ahora.forEach(function (id) { if (buscar(todos, id)) lista = Calculo.agregar(id, lista, todos).ids; });
      ponerIds(lista);
      p.datos.servicios.forEach(function (s) {
        var es = habia.indexOf(s.id) >= 0 && modo === 'sumar';
        (s.tareas || []).forEach(function (t) {
          var k = s.id + '/' + t.id;
          if (x.subtemas.indexOf(k) < 0 || Calculo.activa(t)) return;
          // Una función opcional que la maqueta ya muestra se cobra desde el comienzo, salvo que él la hubiera desmarcado.
          if (t.extra && !(es && vistoAntes.indexOf(k) >= 0)) t.puesta = true; else if (es) r.sinMarcar.push(t.nombre);
        });
        if (es && !igualAlCatalogo(s, x.subtemas, true)) r.viejos.push(s.nombre);
      });
      proponerPlan();
    }
    if (modo !== 'sola' || !p.datos.adicionales) {
      var ofrecidos = (modo === 'sumar' && antes.adicionales || []).map(function (a) { return a.id; });
      ponerAdicionales(despues.concat(antes.adicionales && modo === 'sumar' ? ofrecidos : MARKETING).filter(function (id) { return ids().indexOf(id) < 0; }));
    }
    var de = function (cara) { return x.partes.filter(function (y) { return y.cara === cara; }).map(function (y) { return { nombre: y.nombre, texto: y.texto, servicios: y.servicios }; }); };
    // sistema: lo que verá el cliente en la presentación. lectura: solo para Felipe.
    p.datos.sistema = { publico: de('publico'), equipo: de('equipo'), integra: x.integra };
    p.datos.lectura = { archivo: x.archivo, visto: x.subtemas, servicios: vistos, puestos: modo === 'sola' ? [] : ids().filter(function (id) { return modo === 'rehacer' || habia.indexOf(id) < 0 || (previa && (previa.puestos || previa.servicios).indexOf(id) >= 0); }).concat(ahoraFuera(r, previa)),
      otras: x.otras, ejemplos: x.ejemplos, preguntas: x.preguntas, pantallas: x.pantallas, recorrido: x.recorrido };
    return r;
  }
  // Recuerda lo que él quitó, para no volver a sumarlo con la próxima versión de la maqueta.
  function ahoraFuera(r, previa) {
    return previa ? (previa.puestos || previa.servicios).filter(function (id) { var s = buscar(servicios, id); return s && r.fuera.indexOf(s.nombre) >= 0; }) : [];
  }
  // soloPrecio: compara los valores y no las casillas marcadas.
  function igualAlCatalogo(s, visto, soloPrecio) {
    var c = buscar(servicios, s.id);
    if (!c || (c.mensual || 0) !== (s.mensual || 0)) return false;
    if (!(c.tareas || []).length) return (c.inicial || 0) === (s.inicial || 0);
    return (s.tareas || []).length === c.tareas.length && s.tareas.every(function (t) {
      var o = buscar(c.tareas, t.id);
      return o && o.valor === t.valor && (soloPrecio || (o.horas || 0) === (t.horas || 0)) && (soloPrecio || Calculo.activa(t) === (Calculo.activa(o) || (!!o.extra && visto.indexOf(s.id + '/' + t.id) >= 0)));
    });
  }
  function resumenDe(datos) {
    var c = Calculo.calcular(datos), temas = {}, subtemas = {};
    BASE.porTema(datos.servicios).forEach(function (g) {
      temas[g.tema.nombre] = true;
      g.servicios.forEach(function (s) {
        if (!(s.tareas || []).length) subtemas[s.id] = [s.nombre, g.tema.nombre];
        (s.tareas || []).forEach(function (t) { if (Calculo.activa(t) && BASE.esSubtema(s, t)) subtemas[s.id + '/' + t.id] = [t.nombre, g.tema.nombre]; });
      });
    });
    return { inicial: c.inicial.total, mensual: c.mensual.total, entrega: c.entrega, temas: temas, subtemas: subtemas };
  }
  // La propuesta se actualiza sola al subir la maqueta. Queda a la vista qué cambió y se puede deshacer.
  async function aplicarMaqueta(x, archivo) {
    var antes = clonar(p.datos), actual = p, clave = null;
    // Solo un HTML suelto se puede mostrar después en la presentación.
    if (archivo.html) clave = await window.MaquetaLocal.guardar(archivo.nombre, archivo.html).catch(function () { return null; });
    if (p !== actual) return;
    x.archivo = archivo.nombre;
    lecturaMaqueta.limpiar();
    usarMaqueta(x, clave, antes, 'sumar');
  }
  function usarMaqueta(x, clave, antes, modo) {
    p.datos = clonar(antes);
    var r = armarDesdeMaqueta(x, modo, antes);
    if (clave) p.datos.maqueta_local = clave; else delete p.datos.maqueta_local;
    temasAbiertos = {};
    $('temas-mas').open = false;
    cambio = { de: p, x: x, clave: clave, antes: antes, modo: modo, r: r, huella: null };
    cerrarNota();
    pintar();
    cambio.huella = JSON.stringify(p.datos);
    pintarCambio();
    ir(1);
  }
  var cambio = null; // lo que hizo la última maqueta que subió
  function pintarCambio() {
    var cont = $('cambio');
    cont.textContent = '';
    cont.hidden = !cambio || cambio.de !== p;
    if (cont.hidden) { cambio = null; return; }
    var a = resumenDe(cambio.antes), b = cambio.despues = cambio.despues || resumenDe(p.datos), r = cambio.r, x = cambio.x, nuevo = !cambio.antes.servicios.length;
    var intacta = !cambio.huella || cambio.huella === JSON.stringify(p.datos);
    var porTema = function (de, en) {
      var g = {};
      Object.keys(de).forEach(function (k) { if (!en[k]) (g[de[k][1]] = g[de[k][1]] || []).push(de[k][0]); });
      return Object.keys(g).map(function (t) { return el('li', null, [el('strong', { text: t }), ': ' + g[t].join(', ') + '.']); });
    };
    var mas = porTema(b.subtemas, a.subtemas), menos = porTema(a.subtemas, b.subtemas), d = cambio.antes, mantuve = [];
    var fila2 = function (n, va, vb) { return el('div', null, [el('dt', { text: n }), el('dd', null, nuevo || va === vb ? [vb] : [el('s', { text: va }), ' ', vb])]); };
    var rec = x.recorrido;
    cont.append(el('h3', { text: cambio.modo === 'sola' ? 'Guardé la maqueta sin cambiar los precios' : nuevo ? 'Armé la propuesta con “' + x.archivo + '”' : mas.length || menos.length || a.inicial !== b.inicial ? 'Actualicé la propuesta con “' + x.archivo + '”' : 'Leí “' + x.archivo + '” y no cambia nada' }),
      el('p', { class: 'muted', text: (rec ? 'Recorrí ' + plural(rec.pantallas, 'pantalla', 'pantallas') + ' y toqué ' + plural(rec.pasos, 'botón o menú', 'botones y menús') + (rec.completo ? '.' : ' y se acabó el tiempo antes de terminar: puede faltar algo.') : 'No pude abrir sus pantallas: leí solo los textos del código, así que puede faltar algo.') +
        ' Reconocí ' + plural(x.subtemas.length, 'función', 'funciones') + (x.otras.length ? ' y dejé ' + plural(x.otras.length, 'texto', 'textos') + ' más abajo para que tú decidas.' : '.') }),
      el('dl', { class: 'cz-valores' }, [fila2('Pago inicial', pesos(a.inicial), pesos(b.inicial)), fila2('Cada mes', a.mensual ? pesos(a.mensual) : 'Sin plan', b.mensual ? pesos(b.mensual) : 'Sin plan'), fila2('Entrega', a.entrega ? fechaCorta(a.entrega) : '', b.entrega ? fechaCorta(b.entrega) : 'Por definir')]));
    if (!nuevo && cambio.modo !== 'sola') {
      if (mas.length) cont.append(el('details', { class: 'cz-mas', open: mas.length < 4 ? '' : null }, [el('summary', { text: 'Lo que sumé, en ' + plural(mas.length, 'tema', 'temas') }), el('ul', null, mas)]));
      if (menos.length) cont.append(el('details', { class: 'cz-mas', open: menos.length < 4 ? '' : null }, [el('summary', { text: 'Lo que saqué, en ' + plural(menos.length, 'tema', 'temas') }), el('ul', null, menos)]));
      if (cambio.modo === 'sumar') {
        if (d.descuento.tipo !== 'no') mantuve.push('Tu descuento de ' + (d.descuento.tipo === 'monto' ? pesos(d.descuento.valor) : d.descuento.valor + '%') + '.');
        if (d.plan_elegido && d.plan) mantuve.push('El plan ' + d.plan.nombre + ', que elegiste tú.');
        if (d.sin_plan) mantuve.push('Sin plan mensual, como lo dejaste.');
        if (d.dias) mantuve.push('El plazo de ' + plural(d.dias, 'día', 'días') + ' que escribiste. Revísalo: el trabajo pudo cambiar.');
        if (r.fuera.length) mantuve.push('Fuera del precio, porque tú lo habías quitado o elegiste otra alternativa: ' + r.fuera.join(', ') + '.');
        if (r.sinMarcar.length) mantuve.push('Sin marcar, como estaba: ' + r.sinMarcar.join(', ') + '.');
        if (r.aparte.length) mantuve.push('Aunque no lo vi en la maqueta: ' + r.aparte.join(', ') + '.');
        if (r.viejos.length) mantuve.push(plural(r.viejos.length, 'servicio sigue', 'servicios siguen') + ' con el valor que ya tenía la propuesta, distinto al actual. Para actualizarlos usa “Rehacer con los valores actuales”.');
      } else if (d.descuento.tipo !== 'no') mantuve.push('Tu descuento de ' + (d.descuento.tipo === 'monto' ? pesos(d.descuento.valor) : d.descuento.valor + '%') + '.');
      if (mantuve.length) cont.append(el('details', { class: 'cz-mas', open: '' }, [el('summary', { text: 'Lo que mantuve' }), el('ul', null, mantuve.map(function (t) { return el('li', { text: t }); }))]));
    }
    if (!cambio.clave) cont.append(el('p', { class: 'muted', text: 'Para mostrarla en la presentación, súbela como un solo HTML o usa un enlace.' }));
    if (p.id) cont.append(el('p', { class: 'muted', text: 'Tu propuesta guardada no cambia hasta que presiones Guardar.' }));
    var otra = function (modo) { return function () { usarMaqueta(x, cambio.clave, cambio.antes, modo); }; };
    cont.append(el('div', { class: 'lm-botones' }, [
      boton('Entendido', 'btn', function () { cambio = null; pintarCambio(); $('q-1').focus({ preventScroll: true }); }),
      intacta ? boton('Deshacer', 'btn-link', function () { p.datos = cambio.antes; cambio = null; pintar(); $('q-1').focus({ preventScroll: true }); }) : null,
      intacta && !nuevo && cambio.modo === 'sumar' ? boton('Rehacer con los valores actuales', 'btn-link', otra('rehacer')) : null,
      intacta && !nuevo && cambio.modo === 'sumar' ? boton('Solo guardar la maqueta, sin cambiar precios', 'btn-link', otra('sola')) : null]));
  }
  var lecturaMaqueta = window.crearLecturaMaqueta($('seccion-maqueta'), { el: el, aplicar: aplicarMaqueta });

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
    $('pct-texto').textContent = d.pct_inicio + '%';
    poner('iva', d.iva);
    poner('inicio', d.inicio);
    poner('dias', cuentas().dias);
    poner('horas-dia', d.horas_dia || 2);
    poner('dias-plan', d.dias_plan);
    poner('meses', d.meses);
  }

  function pintarResumen() {
    var c = cuentas(), d = p.datos, lead = buscar(leads, p.lead_id), conIva = d.iva === 'sumar';
    var hay = d.servicios.length > 0;
    $('r-para').textContent = p.titulo || (lead ? 'Propuesta para ' + (lead.empresa || lead.nombre) : 'Propuesta nueva');
    $('b-inicial').textContent = pesos(c.inicial.total);
    $('b-mensual').textContent = hay && c.mensual.total ? pesos(c.mensual.total) : hay ? 'Sin plan' : pesos(0);
    $('b-entrega').textContent = hay && c.entrega ? fechaCorta(c.entrega) : 'Por definir';
    pintarRevisa();

    $('r-cuenta').textContent = plural(d.servicios.length, 'servicio elegido', 'servicios elegidos');
    var ul = $('r-lista');
    ul.textContent = '';
    d.servicios.forEach(function (s) {
      ul.appendChild(el('li', null, [el('span', { text: s.nombre + (s.unidad && s.cantidad > 1 ? ' × ' + s.cantidad : '') }), el('span', { text: s.inicial || !s.mensual ? pesos(Calculo.valor(s)) : pesos(s.mensual) + '/mes' })]));
    });
    if (c.descuento) ul.appendChild(el('li', { class: 'cz-rebaja' }, [el('span', { text: 'Descuento' + (d.descuento.motivo ? ': ' + d.descuento.motivo : '') }), el('span', { text: '−' + pesos(c.descuento) })]));

    // El descuento es lo último: valor normal, rebaja y valor final.
    var valores = $('r-valores');
    valores.textContent = '';
    [['Valor normal', pesos(c.subtotal)], c.descuento ? ['Descuento' + (c.subtotal ? ' (' + (Math.round(c.descuento / c.subtotal * 1000) / 10).toLocaleString('es-CL') + '%)' : ''), '−' + pesos(c.descuento)] : null,
      conIva ? ['IVA', pesos(c.inicial.iva)] : null, ['Valor final', pesos(c.inicial.total)]
    ].filter(Boolean).forEach(function (x) { valores.append(el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] })])); });

    var linea = $('r-linea');
    linea.textContent = '';
    function hito(monto, texto) { linea.appendChild(el('li', null, [el('strong', { text: monto }), texto])); }
    if (c.alInicio) hito(pesos(c.alInicio), 'Al partir (' + c.pctInicio + '%)' + (d.inicio ? ', ' + fecha(d.inicio) : ''));
    if (c.contraEntrega) hito(pesos(c.contraEntrega), 'Contra entrega (' + (100 - c.pctInicio) + '%)' + (c.entrega ? ', cerca del ' + fecha(c.entrega) : ''));
    if (c.mensual.total) hito(pesos(c.mensual.total) + ' al mes', 'Plan mensual' + (c.inicioPlan ? ', desde el ' + fecha(c.inicioPlan) : ''));
    $('r-contrato').textContent = c.mensual.total && d.meses ? 'Valor total del contrato con ' + plural(d.meses, 'mes', 'meses') + ' de plan: ' + pesos(c.contrato) + (conIva ? ', IVA incluido' : ', sin IVA') + '.' : '';
    pintarMargen(c);
    pintarControl();
    $('btn-guardar').disabled = $('btn-presentar').disabled = $('btn-maqueta').disabled = $('btn-cotizar').disabled = $('btn-contrato').disabled = !d.servicios.length;
  }

  // Solo para Felipe: cuánto queda después de los costos y si la propuesta baja de lo aconsejable.
  function pintarMargen(c) {
    var d = p.datos, cont = $('r-margen'), avisos = [];
    function sumar(lista, campo) { return lista.reduce(function (t, s) { return t + (Number((buscar(servicios, s.id) || {})[campo]) || 0) * (s.unidad && campo.indexOf('inicial') > 0 ? s.cantidad || 1 : 1); }, 0); }
    function linea(nombre, neto, costo) {
      return el('p', { text: nombre + ': costo estimado ' + pesos(costo) + ', te quedan ' + (neto < costo ? '−' : '') + pesos(Math.abs(neto - costo)) + (neto ? ' (' + Math.round((neto - costo) / neto * 100) + '%)' : '') + '.' });
    }
    var costoInicial = d.servicios.reduce(function (t, s) { return t + costoDe(s); }, 0);
    // El mínimo baja o sube junto con las tareas marcadas.
    var pisoInicial = Math.round(d.servicios.reduce(function (t, s) { var b = buscar(servicios, s.id) || {}; return t + (b.inicial ? (b.piso_inicial || 0) / b.inicial * Calculo.valor(s) * (b.inicial / (s.inicial || b.inicial)) : 0); }, 0));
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

  // Tareas de un servicio dentro del diálogo. El pago inicial y las tareas se mantienen iguales entre sí:
  // cambiar uno reparte o suma el otro. leer() devuelve las tareas.
  function editorTareas(x, inicial) {
    var lista = el('div', { class: 'cz-tareas' }), resumen = el('p', { class: 'muted' });
    function valores() {
      return Array.prototype.map.call(lista.children, function (n) {
        var c = n.querySelectorAll('input,select'), t = Object.assign({}, n.tarea, { nombre: c[0].value.trim(), fase: c[1].value, horas: Math.max(0, Number(c[2].value) || 0), valor: Math.max(0, Math.round(Number(c[3].value) || 0)) });
        ['fija', 'extra'].forEach(function (k) { if (c[4].value === k) t[k] = true; else delete t[k]; });
        return t;
      }).filter(function (t) { return t.nombre; });
    }
    function contar() {
      var h = valores().reduce(function (t, x) { return t + (x.extra ? 0 : x.horas); }, 0);
      resumen.textContent = lista.children.length ? 'Las tareas incluidas suman el pago inicial: ' + pesos(inicial.value) + ' en ' + fmtHoras.format(h) + ' horas. Las opcionales suman solo si las marcas.' : 'Sin tareas, el servicio va como una sola línea en la carta Gantt.';
    }
    function sumar() {
      var t = valores();
      if (t.some(function (x) { return !x.extra; })) inicial.value = t.reduce(function (s, x) { return s + (x.extra ? 0 : x.valor); }, 0);
      contar();
    }
    function fila(t) {
      var fase = el('select', { 'aria-label': 'Fase' }, Calculo.fases.map(function (f) { return el('option', { value: f[0], text: f[1] }); }));
      fase.value = t.fase;
      var clase = el('select', { 'aria-label': 'Tipo de tarea' }, [['', 'Se puede quitar'], ['fija', 'Indispensable'], ['extra', 'Opcional, suma']].map(function (c) { return el('option', { value: c[0], text: c[1] }); }));
      clase.value = t.fija ? 'fija' : t.extra ? 'extra' : '';
      var n = el('div', { class: 'cz-tarea' }), nombre = el('input', { type: 'text', maxlength: '120', 'aria-label': 'Tarea', placeholder: 'Nombre de la tarea' });
      nombre.value = t.nombre;
      var horas = el('input', { type: 'number', min: '0', step: '0.25', inputmode: 'decimal', 'aria-label': 'Horas' }), valor = el('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', 'aria-label': 'Valor en pesos' });
      horas.value = t.horas; valor.value = t.valor;
      n.tarea = t;
      n.append(nombre, fase, el('label', null, ['Horas', horas]), el('label', null, ['Valor $', valor]), clase, boton('Quitar', 'btn-link', function () { n.remove(); sumar(); }, { 'aria-label': 'Quitar tarea' }));
      [horas, valor, clase, nombre].forEach(function (c) { c.addEventListener('change', sumar); });
      return n;
    }
    (x.tareas || []).forEach(function (t) { lista.append(fila(clonar(t))); });
    inicial.addEventListener('change', function () {
      var t = valores();
      Calculo.cuadrar({ inicial: Number(inicial.value) || 0, tareas: t });
      Array.prototype.filter.call(lista.children, function (n) { return n.querySelector('input').value.trim(); }).forEach(function (n, i) { n.querySelectorAll('input,select')[3].value = t[i].valor; });
      contar();
    });
    contar();
    return {
      nodo: el('details', { class: 'cz-mas' }, [el('summary', { text: 'Tareas, horas y valores' }), resumen, lista, boton('+ Agregar tarea', 'btn-link', function () {
        var n = fila({ id: 't' + Date.now().toString(36), nombre: '', fase: 'desarrollo', horas: 1, valor: 0 });
        lista.append(n);
        n.querySelector('input').focus();
      })]),
      leer: valores
    };
  }

  // sugerido: nombre de algo que apareció en la maqueta y todavía no tiene precio.
  function editar(x, tipo, sugerido) {
    var esPlan = tipo === 'plan', nuevo = !x;
    x = x || { nombre: sugerido || '', grupo: 'medida', inicial: '', mensual: '', dias: 5, incluye: [] };
    var grupo = nuevo ? el('select', { name: 'grupo' }, BASE.grupos.map(function (g) { return el('option', { value: g.id, text: g.nombre }); })) : null;
    if (grupo) grupo.value = x.grupo;
    var catalogo = el('input', { type: 'radio', name: 'donde', value: 'catalogo' });
    var aqui = el('input', { type: 'radio', name: 'donde', value: 'aqui' });
    (x.bloqueado ? catalogo : aqui).checked = true;
    var inicial = esPlan ? null : entrada('inicial', x.inicial, ENTERO), tareas = esPlan ? null : editorTareas(x, inicial);
    var ofrecer = x.bloqueado ? el('input', { type: 'checkbox', name: 'ofrecer' }) : null;
    dialogo(nuevo ? 'Agregar un servicio' : esPlan ? 'Cambiar plan mensual' : 'Cambiar servicio', [
      campo('Nombre', entrada('nombre', x.nombre, { required: '', maxlength: 120 })),
      grupo ? campo('Grupo', grupo) : null,
      el('div', { class: 'cz-form' }, esPlan ? [campo('Valor mensual ($ neto)', entrada('mensual', x.mensual, ENTERO))] : [
        campo('Pago inicial ($ neto)', inicial),
        campo('Mensual ($ neto)', entrada('mensual', x.mensual || '', ENTERO)),
        campo('Días hábiles', entrada('dias', x.dias, ENTERO))]),
      tareas && tareas.nodo,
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
      if (!esPlan) Object.assign(datos, { inicial: monto('inicial'), dias: monto('dias'), aparte: f('aparte'), tareas: tareas.leer() });
      if (!esPlan) Calculo.cuadrar(datos);
      if (nuevo) Object.assign(datos, { grupo: f('grupo'), requiere: [] });
      var id = nuevo ? 'propio-' + Date.now().toString(36) : x.id;

      if (form.elements.donde.value === 'catalogo') {
        // Parte del catálogo y no de esta propuesta, para no arrastrar otros cambios hechos solo aquí.
        var lista = esPlan ? planes : servicios, item = buscar(lista, id);
        var completo = Object.assign(clonar(item || x), datos);
        ['id', 'pendiente', 'cantidad'].forEach(function (k) { delete completo[k]; });
        if (completo.tareas) completo.tareas = completo.tareas.map(function (t) { t = clonar(t); ['puesta', 'sacada', 'original'].forEach(function (k) { delete t[k]; }); return t; }); // lo marcado es de cada propuesta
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
      if (sugerido) quitarSinPrecio(sugerido); else pintar();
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
  function presentar(solo) {
    if (p.datos.maqueta_url && !/^https:\/\/\S+$/.test(p.datos.maqueta_url)) { mensaje('El enlace de la maqueta debe comenzar con https://', 'error'); return; }
    salirA(function () { return '/panel/presentacion.html?propuesta=' + p.id + (solo ? '&solo=' + solo : ''); });
  }
  // plantilla: 'cotizacion' o 'contrato'. Los dos se revisan y envían desde Plantillas.
  function documento(plantilla) {
    if (!p.lead_id) { ir(0); mensaje('Elige el cliente para preparar el documento.', 'error'); return; }
    if (!cuentas().inicial.total) { mensaje('La propuesta necesita un pago inicial.', 'error'); return; }
    salirA(function () { return '/panel/documentos.html?plantilla=' + plantilla + '&lead=' + p.lead_id + '&propuesta=' + p.id; });
  }
  function puedeDejar() { return !hayCambios() || window.confirm('Hay cambios sin guardar en esta propuesta. ¿Quieres dejarlos?'); }

  async function abrir(id) {
    var r = await db.from('propuestas').select('id,lead_id,titulo,datos').eq('id', id).maybeSingle();
    if (r.error || !r.data) { mensaje(r.error ? 'No se pudo abrir: ' + r.error.message : 'Esa propuesta ya no existe.', 'error'); return false; }
    p = r.data;
    lecturaMaqueta.limpiar();
    marcarGuardada();
    history.replaceState(null, '', '?propuesta=' + p.id);
    cerrarNota();
    pintar();
    ir(4);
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
            p.id = null; p.titulo = (p.titulo + ' (copia)').slice(0, 160); p.lead_id = null; p.datos.inicio = hoy(); delete p.datos.control;
            // La copia es para otro cliente: no arrastra la maqueta de este.
            ['maqueta_local', 'maqueta_url', 'sistema', 'lectura'].forEach(function (k) { delete p.datos[k]; });
            guardada = '';
            history.replaceState(null, '', location.pathname);
            pintar();
            dlg.close();
            ir(0);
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
  function alCambiar(id, hacer, evento) { $(id).addEventListener(evento || 'input', function () { hacer($(id).value); if (/^(inicio|dias)$/.test(id)) pintarGantt(); pintarPlanes(); pintarCondiciones(); pintarResumen(); }); }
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
  // Con otro ritmo, el plazo vuelve a calcularse.
  alCambiar('horas-dia', function () { p.datos.horas_dia = numero('horas-dia') || 2; p.datos.dias = null; });
  alCambiar('dias-plan', function () { p.datos.dias_plan = numero('dias-plan'); });
  alCambiar('meses', function () { p.datos.meses = numero('meses'); });
  ['desc-valor', 'dias', 'horas-dia', 'dias-plan', 'meses', 'inicio'].forEach(function (id) { $(id).addEventListener('blur', function () { setTimeout(pintarCondiciones); }); });
  $('btn-gantt').addEventListener('click', function () {
    var cerrar = !document.querySelector('.gt-fase:not([open])');
    document.querySelectorAll('.gt-fase').forEach(function (f) { f.open = !cerrar; });
  });
  if (window.matchMedia('(max-width:900px)').matches) FASES.slice(1).forEach(function (f) { fasesCerradas[f] = true; });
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
  $('btn-presentar').addEventListener('click', function () { presentar(); });
  $('btn-maqueta').addEventListener('click', function () { presentar('maqueta'); });
  $('btn-detalle').addEventListener('click', function () { ir('detalle'); });
  $('btn-ver-valores').addEventListener('click', function () { verDetalle('av-servicios'); });
  $('btn-atras').addEventListener('click', function () { ir(paso - 1); });
  $('btn-siguiente').addEventListener('click', function () { ir(paso === 'detalle' ? antesDelDetalle : paso + 1); });
  $('btn-cotizar').addEventListener('click', function () { documento('cotizacion'); });
  $('btn-contrato').addEventListener('click', function () { documento('contrato'); });
  $('btn-nueva').addEventListener('click', function () {
    if (!puedeDejar()) return;
    nueva();
    lecturaMaqueta.limpiar();
    history.replaceState(null, '', location.pathname);
    cerrarNota();
    pintar();
    ir(0);
  });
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
    ir(0, true);
    if (q.get('propuesta')) await abrir(q.get('propuesta'));
  }
  iniciar().catch(function (e) { $('cargando').textContent = 'No se pudo cargar el cotizador: ' + e.message; });
})();
