// "Mi semana": el Google Calendar de Felipe dentro del Resumen. Se dibuja en #agenda.
// Lee y escribe por /api/calendario (nada queda guardado en la base). Las horas van y vienen como
// texto en hora de Santiago (AAAA-MM-DDTHH:MM), así no dependen de la zona del dispositivo.
(function () {
  'use strict';

  var raiz = document.getElementById('agenda');
  if (!raiz) return;
  var TZ = 'America/Santiago';
  var REFRESCO_MS = 120000;
  var TIPOS = [
    ['reunion', 'Reuniones'], ['contacto', 'WhatsApp y llamadas'], ['trabajo', 'Trabajo'],
    ['marketing', 'Marketing'], ['administracion', 'Administración'], ['personal', 'Personal']
  ];
  var MOVIBLE_AL_CREAR = { reunion: false, contacto: true, trabajo: true, marketing: true, administracion: true, personal: false };
  var MOTIVOS = {
    cliente: 'Es una reunión con un cliente: siempre queda fija.',
    invitados: 'Tiene invitados: siempre queda fija.',
    ajeno: 'La creó otra persona: siempre queda fija.',
    todo_el_dia: 'Las actividades de todo el día siempre quedan fijas.',
    especial: 'Este tipo de evento de Google siempre queda fijo.'
  };
  var LETRAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  var DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  var celular = window.matchMedia('(max-width:760px)');

  var db = null, datos = null, leads = null, filtro = null;
  var vista = celular.matches ? 'dia' : 'semana';
  var lunes, dia, pedido = 0, ultimaCarga = 0, arrastre = null;

  // ---------- Utilidades ----------
  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (attrs[k] == null || attrs[k] === false) return;
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (k === 'click') n.addEventListener('click', attrs[k]);
      else n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (hijos || []).forEach(function (h) { if (h != null) n.appendChild(typeof h === 'string' ? document.createTextNode(h) : h); });
    return n;
  }
  function icono(tipo, px) { return el('img', { src: '/panel/iconos/' + tipo + '.webp', alt: '', width: px, height: px, draggable: 'false' }); }
  var DOS = function (n) { return (n < 10 ? '0' : '') + n; };
  var utc = function (s) { return new Date(s.length > 10 ? s + ':00Z' : s + 'T00:00:00Z'); };
  var ymd = function (s) { return s.slice(0, 10); };
  var minutos = function (s) { return +s.slice(11, 13) * 60 + +s.slice(14, 16); };
  var hhmm = function (m) { return DOS(Math.floor(m / 60)) + ':' + DOS(m % 60); };
  function masDias(s, n) { var d = utc(ymd(s)); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) + s.slice(10); }
  function masMin(s, n) { return new Date(utc(s).getTime() + n * 60000).toISOString().slice(0, 16); }
  function entre(a, b) { return Math.round((utc(b) - utc(a)) / 60000); }
  function ahora() { return new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }).format(new Date()).replace(' ', 'T'); }
  function lunesDe(s) { var d = utc(ymd(s)).getUTCDay(); return masDias(ymd(s), d ? 1 - d : -6); }
  function fmt(op) { var f = new Intl.DateTimeFormat('es-CL', Object.assign({ timeZone: 'UTC' }, op)); return function (s) { return f.format(utc(s)); }; }
  var mesDe = fmt({ month: 'long' }), diaLargo = fmt({ weekday: 'long', day: 'numeric', month: 'long' }), diaCorto = fmt({ weekday: 'short', day: 'numeric' });
  var numero = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 });
  var cuando = function (s) { return diaCorto(s).replace('.', '').replace(',', '') + ' a las ' + s.slice(11); };
  function rangoTexto(a, b) {
    return 'Del ' + +a.slice(8) + (mesDe(a) === mesDe(b) ? '' : ' de ' + mesDe(a)) + ' al ' + +b.slice(8) + ' de ' + mesDe(b);
  }

  async function api(cuerpo, consulta) {
    var s = await db.auth.getSession();
    var token = s.data.session && s.data.session.access_token;
    var r, d;
    try {
      r = await fetch('/api/calendario' + (consulta ? '?' + new URLSearchParams(consulta) : ''), {
        method: cuerpo ? 'POST' : 'GET',
        headers: Object.assign({ Authorization: 'Bearer ' + token }, cuerpo ? { 'Content-Type': 'application/json' } : {}),
        body: cuerpo ? JSON.stringify(cuerpo) : undefined
      });
      d = await r.json();
    } catch (e) { throw new Error('No hay conexión con el calendario. Revisa tu internet e intenta de nuevo.'); }
    if (!d.ok) throw new Error(d.error || 'No se pudo completar.');
    return d;
  }

  // ---------- Estructura ----------
  var titulo = el('h2', { id: 'agenda-titulo' }), rango = el('p', { class: 'ag-rango' });
  var lista = el('ul', { class: 'ag-tipos' });
  var libres = el('strong', { text: '–' }), libresTexto = el('span');
  var tabs = el('div', { class: 'ag-tabs', role: 'group', 'aria-label': 'Vista' }, [['dia', 'Día'], ['semana', 'Semana']].map(function (v) {
    return el('button', { type: 'button', 'data-vista': v[0], text: v[1], click: function () { vista = v[0]; pintar(); } });
  }));
  var aviso = el('p', { class: 'ag-aviso', role: 'status' });
  var recordatorio = el('p', { class: 'ag-nota ag-recordatorio', hidden: true });
  var lienzo = el('div', { class: 'ag-lienzo' });
  var brindis = el('div', { class: 'ag-brindis', role: 'status', hidden: true });
  var flecha = function (n, rotulo, d) {
    return el('button', { type: 'button', class: 'ag-flecha', 'aria-label': rotulo, click: function () { mover(n); } }, [svg(d)]);
  };
  function svg(d) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'ag-svg');
    p.setAttribute('d', d); s.appendChild(p);
    return s;
  }
  var CANDADO = 'M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9h-13z', MUEVE = 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4',
    REPITE = 'M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4', LISTO = 'M5 12.5l4.5 4.5L19 7.5';

  raiz.appendChild(el('aside', { class: 'ag-lado' }, [
    el('div', { class: 'ag-cab' }, [titulo, rango]), lista,
    el('div', { class: 'ag-pie' }, [
      el('p', { class: 'ag-libres' }, [libres, libresTexto]),
      el('button', { type: 'button', class: 'btn', text: 'Agendar actividad', click: function () { nueva(); } }),
      el('button', { type: 'button', class: 'ag-cerrar', text: 'Cierre del día', click: function () { abrirCierre(); } })
    ])
  ]));
  raiz.appendChild(el('div', { class: 'ag-panel' }, [
    el('div', { class: 'ag-barra' }, [
      tabs,
      el('p', { class: 'ag-leyenda' }, [
        el('span', null, [svg(CANDADO), 'Fija']), el('span', null, [svg(MUEVE), 'Se mueve si un cliente pide esa hora'])
      ]),
      el('div', { class: 'ag-nav' }, [
        flecha(-1, 'Anterior', 'M15 5l-7 7 7 7'),
        el('button', { type: 'button', class: 'ag-hoy', text: 'Hoy', click: function () { ir(ahora()); } }),
        flecha(1, 'Siguiente', 'M9 5l7 7-7 7')
      ])
    ]),
    aviso, recordatorio, lienzo
  ]));
  document.body.appendChild(brindis);

  function mover(n) { ir(masDias(vista === 'semana' ? lunes : dia, vista === 'semana' ? n * 7 : n)); }
  function ir(s) {
    var l = lunesDe(s), otra = l !== lunes;
    dia = ymd(s);
    lunes = l;
    if (otra) { datos = null; cargar(); }
    pintar();
  }

  // ---------- Datos ----------
  async function cargar(enSilencio) {
    var turno = ++pedido;
    if (!enSilencio) mensaje('Cargando tu calendario…');
    try {
      var d = await api(null, { desde: lunes, hasta: masDias(lunes, 7) });
      if (turno !== pedido || arrastre) return;
      datos = d;
      ultimaCarga = Date.now();
      mensaje('');
      pintar();
      if (enSilencio) avisarCambio();
    } catch (e) {
      if (turno === pedido) mensaje(e.message, true);
    }
  }
  // El Resumen vuelve a leer las reuniones de hoy y de la semana.
  function avisarCambio() { window.dispatchEvent(new Event('hz-agenda-cambio')); }
  function mensaje(t, error) {
    aviso.textContent = t || '';
    aviso.classList.toggle('error', !!error);
    if (error) aviso.appendChild(el('button', { type: 'button', class: 'btn-link', text: 'Reintentar', click: function () { cargar(); } }));
  }

  // Parte de un evento que cae en un día: [desde, hasta] en minutos, o null.
  function tramo(ev, d) {
    if (ev.todo_el_dia || ymd(ev.inicio) > d || ev.fin <= d + 'T00:00') return null;
    return [ymd(ev.inicio) === d ? minutos(ev.inicio) : 0, ymd(ev.fin) === d ? minutos(ev.fin) : 1440];
  }

  // Horas de la jornada sin nada agendado, de lunes a viernes, desde este momento.
  function horasLibres() {
    var total = 0, t = ahora();
    for (var i = 0; i < 5; i++) {
      var d = masDias(lunes, i), h = datos.horario[String(i + 1)];
      if (!h || d < ymd(t) || datos.feriados.indexOf(d) >= 0) continue;
      var fin = minutos(d + 'T' + h[1]), pos = minutos(d + 'T' + h[0]);
      if (d === ymd(t)) pos = Math.max(pos, minutos(t));
      var entero = datos.eventos.some(function (e) { return e.ocupa && e.todo_el_dia && e.inicio <= d && e.fin > d; });
      if (entero) continue;
      datos.eventos.map(function (e) { return e.ocupa && tramo(e, d); }).filter(Boolean)
        .sort(function (a, b) { return a[0] - b[0]; })
        .concat([[fin, fin]]).forEach(function (o) {
          total += Math.max(0, Math.min(o[0], fin) - pos);
          pos = Math.max(pos, o[1]);
        });
    }
    return total / 60;
  }

  // ---------- Dibujo ----------
  function pintar() {
    var domingo = masDias(lunes, 6), hoy = ymd(ahora());
    titulo.textContent = vista === 'semana' ? 'Mi semana' : dia === hoy ? 'Hoy' : 'Mi día';
    rango.textContent = vista === 'semana' ? rangoTexto(lunes, domingo) : diaLargo(dia).replace(/^./, function (c) { return c.toUpperCase(); });
    Array.prototype.forEach.call(tabs.children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.vista === vista)); });
    pintarTipos();
    var h = datos ? horasLibres() : null;
    libres.textContent = h === null ? '–' : numero.format(Math.round(h * 2) / 2);
    libresTexto.textContent = (h === 1 ? 'hora libre,' : 'horas libres,') + ' de lunes a viernes';
    pintarRecordatorio(hoy);
    pintarLienzo(hoy);
  }

  function pintarTipos() {
    lista.textContent = '';
    TIPOS.forEach(function (t) {
      var n = !datos ? 0 : datos.eventos.filter(function (e) {
        return e.tipo === t[0] && (vista === 'semana' || (e.todo_el_dia ? e.inicio <= dia && e.fin > dia : tramo(e, dia)));
      }).length;
      lista.appendChild(el('li', null, [el('button', {
        type: 'button', 'aria-pressed': String(filtro === t[0]), title: 'Destacar ' + t[1],
        click: function () { filtro = filtro === t[0] ? null : t[0]; pintar(); }
      }, [icono(t[0], 52), el('span', null, [el('b', { text: t[1] }), el('small', { text: !datos ? '…' : n === 0 ? 'Nada' : n + (n === 1 ? ' actividad' : ' actividades') })])])]));
    });
  }

  function pintarLienzo(hoy) {
    var dias = vista === 'dia' ? [dia] : [0, 1, 2, 3, 4, 5, 6].map(function (i) { return masDias(lunes, i); });
    var eventos = datos ? datos.eventos : [], feriados = datos ? datos.feriados : [];
    var desplazado = lienzo.querySelector('.ag-marco');
    var x = desplazado ? desplazado.scrollLeft : null, misma = desplazado && desplazado.dataset.clave === vista + lunes;

    // Rango de horas: 7:00 a 21:00, o más si hay algo fuera de eso.
    var ini = 7 * 60, fin = 21 * 60;
    dias.forEach(function (d) {
      eventos.forEach(function (e) {
        var t = tramo(e, d);
        if (t) { ini = Math.min(ini, Math.floor(t[0] / 60) * 60); fin = Math.max(fin, Math.ceil(t[1] / 60) * 60); }
      });
    });
    var pos = function (m) { return 'calc(var(--hora) * ' + ((m - ini) / 60) + ')'; };

    var marco = el('div', { class: 'ag-marco ag-' + vista, 'data-clave': vista + lunes });
    var rejilla = el('div', { class: 'ag-rejilla', style: '--dias:' + dias.length });
    marco.appendChild(rejilla);

    // Encabezado: en la vista de día, los siete días para saltar de uno a otro.
    var cab = el('div', { class: 'ag-dias' + (vista === 'dia' ? ' ag-tira' : '') });
    if (vista === 'semana') cab.appendChild(el('span'));
    [0, 1, 2, 3, 4, 5, 6].forEach(function (i) {
      var d = masDias(lunes, i), feriado = feriados.indexOf(d) >= 0;
      cab.appendChild(el('button', {
        type: 'button', class: (d === hoy ? 'es-hoy' : '') + (feriado ? ' feriado' : ''), 'aria-label': diaLargo(d) + (feriado ? ', feriado' : ''),
        'aria-current': (vista === 'dia' ? d === dia : d === hoy) ? 'date' : null,
        click: function () { vista = 'dia'; dia = d; pintar(); }
      }, [el('span', { text: DIAS[i] }), el('b', { text: String(+d.slice(8)) }), feriado ? el('small', { text: 'Feriado' }) : null]));
    });

    // Actividades de todo el día.
    var deDia = eventos.filter(function (e) { return e.todo_el_dia && dias.some(function (d) { return e.inicio <= d && e.fin > d; }); });
    var filaDia = deDia.length ? el('div', { class: 'ag-todo' }, [el('span', { text: 'Todo el día' })].concat(dias.map(function (d) {
      return el('div', null, deDia.filter(function (e) { return e.inicio <= d && e.fin > d; }).map(function (e) {
        return el('button', { type: 'button', class: 'ag-ev ag-' + e.tipo + (filtro && filtro !== e.tipo ? ' tenue' : ''), click: function () { abrir(e); } }, [el('b', { text: e.titulo })]);
      }));
    }))) : null;

    // Cuerpo: horas, días y línea del fin de la jornada.
    var cuerpo = el('div', { class: 'ag-cuerpo', style: '--alto:' + (fin - ini) / 60 });
    var horas = el('div', { class: 'ag-horas', 'aria-hidden': 'true' });
    var cierre = !datos ? null : Object.keys(datos.horario).reduce(function (m, k) { return Math.max(m, minutos(hoy + 'T' + datos.horario[k][1])); }, 0);
    for (var m = ini; m < fin; m += 60) horas.appendChild(el('span', { class: m === cierre ? 'cierre' : '', style: 'top:' + pos(m), text: hhmm(m) }));
    cuerpo.appendChild(horas);
    dias.forEach(function (d) {
      var col = el('div', { class: 'ag-col' + (d === hoy ? ' es-hoy' : ''), 'data-dia': d });
      col.addEventListener('click', function (e) {
        if (e.target !== col || !datos) return;
        var alto = col.getBoundingClientRect(), min = ini + Math.floor((e.clientY - alto.top) / alto.height * (fin - ini) / 30) * 30;
        nueva({ inicio: d + 'T' + hhmm(Math.min(min, 23 * 60)) });
      });
      ubicar(eventos, d).forEach(function (u) { col.appendChild(tarjeta(u, d, pos)); });
      if (d === hoy) {
        var t = minutos(ahora());
        if (t >= ini && t <= fin) col.appendChild(el('i', { class: 'ag-ahora', style: 'top:' + pos(t), title: 'Ahora' }));
      }
      cuerpo.appendChild(col);
    });
    if (cierre && cierre < fin) {
      cuerpo.appendChild(el('div', { class: 'ag-cierre', style: 'top:' + pos(cierre), 'aria-hidden': 'true' }, [el('em', { text: 'Fin de la jornada' })]));
      cuerpo.appendChild(el('div', { class: 'ag-linea', style: 'top:' + pos(cierre), 'aria-hidden': 'true' }));
    }

    if (vista === 'semana') rejilla.appendChild(cab);
    if (filaDia) rejilla.appendChild(filaDia);
    rejilla.appendChild(cuerpo);
    lienzo.textContent = '';
    if (vista === 'dia') lienzo.appendChild(cab);
    lienzo.appendChild(marco);
    escala = { ini: ini, fin: fin };
    // En el celular la semana se desliza de lado: parte en el día de hoy.
    if (misma) marco.scrollLeft = x;
    else if (vista === 'semana' && marco.scrollWidth > marco.clientWidth) {
      var c = marco.querySelector('.ag-col.es-hoy');
      if (c) marco.scrollLeft = c.offsetLeft - 60;
    }
  }
  var escala = { ini: 420, fin: 1260 };

  // Actividades del día con su columna, para que las que se topan queden lado a lado.
  function ubicar(eventos, d) {
    var filas = eventos.map(function (e) { var t = tramo(e, d); return t && { ev: e, a: t[0], b: Math.max(t[1], t[0] + 15) }; }).filter(Boolean)
      .sort(function (x, y) { return x.a - y.a || y.b - x.b; });
    var grupo = [], limite = -1;
    function cerrar() { var n = grupo.reduce(function (m, f) { return Math.max(m, f.col + 1); }, 0); grupo.forEach(function (f) { f.de = n; }); grupo = []; }
    filas.forEach(function (f) {
      if (f.a >= limite) { cerrar(); limite = -1; }
      var usadas = grupo.filter(function (g) { return g.b > f.a; }).map(function (g) { return g.col; });
      f.col = 0;
      while (usadas.indexOf(f.col) >= 0) f.col++;
      grupo.push(f);
      limite = Math.max(limite, f.b);
    });
    cerrar();
    return filas;
  }

  function tarjeta(u, d, pos) {
    var e = u.ev, largo = u.b - u.a, propia = ymd(e.inicio) === d && e.fin <= masDias(d, 1) + 'T00:00';
    var b = el('button', {
      type: 'button',
      class: 'ag-ev ag-' + e.tipo + (largo <= 30 ? ' corta' : largo <= 45 ? ' media' : largo <= 60 ? ' hora' : '') + (u.de > 1 && vista === 'semana' ? ' angosta' : '') + (e.movible ? ' movible' : '') + (e.ocupa || e.hecha ? '' : ' libre') + (filtro && filtro !== e.tipo ? ' tenue' : '') + (e.fin <= ahora() ? ' pasada' : '') + (e.hecha ? ' hecha' : ''),
      style: 'top:' + pos(u.a) + ';height:calc(var(--hora) * ' + largo / 60 + ' - 3px);left:' + u.col / u.de * 100 + '%;width:calc(' + 100 / u.de + '% - 4px)',
      'aria-label': e.titulo + ', ' + diaLargo(d) + ' de ' + hhmm(u.a) + ' a ' + hhmm(Math.min(u.b, 1439)) + (e.movible ? ', se puede mover' : ', fija') + (e.repetido ? ', se repite' : '') + (e.hecha ? ', hecha' : ''),
      title: e.titulo + ' · ' + e.inicio.slice(11) + ' a ' + e.fin.slice(11) + (e.movida_por ? '\nMovida desde el ' + cuando(e.movida_de) + ' por: ' + e.movida_por : '')
    }, [
      el('b', { text: e.titulo }),
      el('small', null, [e.inicio.slice(11), svg(e.movible ? MUEVE : CANDADO), e.repetido ? svg(REPITE) : null, e.hecha ? svg(LISTO) : null, e.movida_por ? el('span', { class: 'ag-movida', text: 'Movida' }) : null]),
      icono(e.tipo, 22)
    ]);
    b.addEventListener('click', function () { if (!b.dataset.arrastrado) abrir(e); });
    if (e.editable && propia) {
      b.appendChild(el('i', { class: 'ag-tirador' }));
      prepararArrastre(b, e);
    }
    return b;
  }

  // ---------- Arrastrar para mover o alargar ----------
  // Con mouse parte al mover; en pantalla táctil, al dejar el dedo un momento (para no estorbar el desplazamiento).
  function prepararArrastre(b, e) {
    b.addEventListener('pointerdown', function (p) {
      if (p.button || arrastre) return;
      delete b.dataset.arrastrado;
      var estira = p.target.classList.contains('ag-tirador');
      var est = { x: p.clientX, y: p.clientY, activo: false, cambio: null }, espera = null;
      function activar() {
        est.activo = true;
        arrastre = est;
        b.classList.add('arrastrando');
        try { b.setPointerCapture(p.pointerId); } catch (err) { /* el puntero ya se soltó */ }
        if (p.pointerType !== 'mouse' && navigator.vibrate) navigator.vibrate(15);
      }
      function alMover(q) {
        if (q.pointerId !== p.pointerId) return;
        var dx = q.clientX - est.x, dy = q.clientY - est.y;
        if (!est.activo) {
          if (Math.abs(dx) + Math.abs(dy) < 6) return;
          if (p.pointerType !== 'mouse') return terminar();
          activar();
        }
        var col = b.parentNode, alto = col.getBoundingClientRect().height, porMin = alto / (escala.fin - escala.ini);
        var salto = Math.round(dy / porMin / 15) * 15, largo = entre(e.inicio, e.fin), a = minutos(e.inicio);
        if (estira) {
          var nuevo = Math.max(15, Math.min(largo + salto, 1440 - a));
          b.style.height = nuevo * porMin - 3 + 'px';
          est.cambio = nuevo === largo ? null : { inicio: e.inicio, fin: masMin(e.inicio, nuevo) };
        } else {
          salto = Math.max(escala.ini - a, Math.min(salto, escala.fin - a - largo));
          var destino = Array.prototype.find.call(lienzo.querySelectorAll('.ag-col'), function (c) {
            var r = c.getBoundingClientRect();
            return q.clientX >= r.left && q.clientX < r.right;
          }) || col;
          b.style.transform = 'translate(' + (destino.getBoundingClientRect().left - col.getBoundingClientRect().left) + 'px,' + salto * porMin + 'px) scale(1.02)';
          var ini = destino.dataset.dia + 'T' + hhmm(a + salto);
          est.cambio = ini === e.inicio ? null : { inicio: ini, fin: masMin(ini, largo) };
        }
        var v = est.cambio || e;
        b.querySelector('small').firstChild.nodeValue = v.inicio.slice(11) + (estira ? ' a ' + v.fin.slice(11) : '');
      }
      function frenar(t) { if (est.activo) t.preventDefault(); }
      function soltar() {
        var cambio = est.activo && est.cambio;
        if (est.activo) { b.dataset.arrastrado = '1'; setTimeout(function () { delete b.dataset.arrastrado; }, 50); }
        terminar();
        if (cambio) reubicar(e, cambio);
      }
      function terminar() {
        clearTimeout(espera);
        window.removeEventListener('pointermove', alMover);
        window.removeEventListener('pointerup', soltar);
        window.removeEventListener('pointercancel', cancelar);
        b.removeEventListener('touchmove', frenar);
        b.classList.remove('arrastrando');
        arrastre = null;
      }
      function cancelar() { var activo = est.activo; terminar(); if (activo) pintar(); }
      if (p.pointerType !== 'mouse') espera = setTimeout(activar, 380);
      window.addEventListener('pointermove', alMover);
      window.addEventListener('pointerup', soltar);
      window.addEventListener('pointercancel', cancelar);
      b.addEventListener('touchmove', frenar, { passive: false });
    });
    b.addEventListener('contextmenu', function (m) { if (arrastre) m.preventDefault(); });
  }

  async function reubicar(e, cambio) {
    if (e.invitados && !await confirmar('¿Cambiar la hora de "' + e.titulo + '"?', 'Quedará para el ' + cuando(cambio.inicio) + '. Google le avisará por correo a ' + (e.invitados === 1 ? 'la persona invitada.' : 'las ' + e.invitados + ' personas invitadas.'), 'Cambiar y avisar')) return pintar();
    var antes = { inicio: e.inicio, fin: e.fin };
    Object.assign(e, cambio);
    pintar();
    try {
      reemplazar((await api({ accion: 'editar', id: e.id, inicio: cambio.inicio, fin: cambio.fin })).evento);
      var sinAviso = e.lead_id && !e.invitados;
      brindar('Listo: "' + e.titulo + '" quedó el ' + cuando(cambio.inicio) + (e.repetido ? ', solo por esta vez.' : '.') + (sinAviso ? ' El cliente no tiene invitación por correo: avísale tú.' : ''),
        sinAviso ? { texto: 'Escribirle', href: '/panel/#/lead/' + e.lead_id + '/whatsapp' } : e.invitados ? null : { texto: 'Deshacer', hacer: function () { deshacer(e.id, antes); } });
    } catch (err) {
      Object.assign(e, antes);
      brindar(err.message, null, true);
      cargar(true);
    }
    pintar();
  }
  async function deshacer(id, antes) {
    try { reemplazar((await api({ accion: 'editar', id: id, inicio: antes.inicio, fin: antes.fin })).evento); brindar('Volvió a su hora anterior.'); }
    catch (err) { brindar(err.message, null, true); }
    pintar();
  }
  function reemplazar(ev) {
    if (!datos) return;
    datos.eventos = datos.eventos.filter(function (x) { return x.id !== ev.id; });
    if (ymd(ev.inicio) < masDias(lunes, 7) && ev.fin > lunes) datos.eventos.push(ev);
    pedido++; // descarta una lectura que venga en camino con el dato anterior
    avisarCambio();
  }

  // ---------- Avisos breves y confirmación ----------
  var reloj = null;
  function brindar(texto, boton, error) {
    clearTimeout(reloj);
    brindis.textContent = '';
    brindis.className = 'ag-brindis' + (error ? ' error' : '');
    brindis.appendChild(el('span', { text: texto }));
    if (boton) brindis.appendChild(boton.href ? el('a', { href: boton.href, text: boton.texto }) : el('button', { type: 'button', text: boton.texto, click: function () { brindis.hidden = true; boton.hacer(); } }));
    brindis.appendChild(el('button', { type: 'button', class: 'ag-x', 'aria-label': 'Cerrar', text: '×', click: function () { brindis.hidden = true; } }));
    brindis.hidden = false;
    reloj = setTimeout(function () { brindis.hidden = true; }, error || texto.length > 110 ? 20000 : 9000);
  }
  // boton: un texto (devuelve true o false) o varias opciones [[valor, texto]] (devuelve el valor o false).
  function confirmar(pregunta, detalle, boton, peligro) {
    var opciones = Array.isArray(boton) ? boton : [['si', boton]];
    return new Promise(function (listo) {
      var d = el('dialog', { class: 'dialogo ag-confirmar' }, [el('form', { method: 'dialog', class: 'stack' }, [
        el('h2', { text: pregunta }), el('p', { text: detalle }),
        el('div', { class: 'acciones' }, opciones.map(function (o) {
          return el('button', { type: 'submit', value: o[0], class: 'btn btn-sm' + (peligro ? ' btn-rojo' : ''), text: o[1] });
        }).concat([el('button', { type: 'submit', value: 'no', class: 'btn-link', text: 'Cancelar' })]))
      ])]);
      d.addEventListener('close', function () { var v = d.returnValue; listo(!v || v === 'no' ? false : v === 'si' ? true : v); d.remove(); });
      document.body.appendChild(d);
      d.showModal();
    });
  }

  // ---------- Crear y editar ----------
  var dlg = el('dialog', { class: 'dialogo ag-dlg', 'aria-labelledby': 'ag-dlg-titulo' });
  document.body.appendChild(dlg);

  function nueva(base) {
    if (!lunes) return;
    var t = ahora(), inicio = base && base.inicio;
    if (!inicio) {
      // La próxima media hora si mira hoy; si mira otro día, a las 9:00.
      var d = vista === 'dia' ? dia : lunes > ymd(t) ? lunes : ymd(t);
      inicio = d === ymd(t) ? masMin(t, 30 - minutos(t) % 30) : d + 'T09:00';
    }
    formulario({ nuevo: true, titulo: '', tipo: 'trabajo', inicio: inicio, fin: masMin(inicio, 60), todo_el_dia: false, lugar: '', descripcion: '', movible: true, editable: true });
  }
  function abrir(e) { formulario(e); }

  function campo(rotulo, control, clase) { return el('label', { class: clase }, [rotulo, control]); }
  function opciones(nombre, lista, valor, clase) {
    return el('div', { class: clase, role: 'radiogroup' }, lista.map(function (o) {
      return el('label', null, [el('input', { type: 'radio', name: nombre, value: o[0], checked: o[0] === valor }), o[2] || null, el('span', null, [el('b', { text: o[1] }), o[3] ? el('small', { text: o[3] }) : null])]);
    }));
  }

  function formulario(e) {
    var nuevo = !!e.nuevo, soloVer = !e.editable;
    var f = el('form', { class: 'stack', novalidate: true });
    var titulo = el('input', { name: 'titulo', maxlength: '300', placeholder: 'Ej.: preparar propuesta', value: e.titulo, required: true });
    var fecha = el('input', { type: 'date', name: 'fecha', value: ymd(e.inicio), required: true });
    var desde = el('input', { type: 'time', name: 'desde', step: '300', value: e.todo_el_dia ? '09:00' : e.inicio.slice(11) });
    var hasta = el('input', { type: 'time', name: 'hasta', step: '300', value: e.todo_el_dia ? '10:00' : e.fin.slice(11) });
    var todo = el('input', { type: 'checkbox', name: 'todo', checked: e.todo_el_dia });
    var lugar = el('input', { name: 'lugar', maxlength: '500', value: e.lugar });
    var notas = el('textarea', { name: 'notas', rows: '3', maxlength: '8000' });
    notas.value = e.descripcion;
    var fijo = MOTIVOS[e.motivo_fijo];
    var mover = opciones('mover', [
      ['0', 'Fija', svg(CANDADO), 'Nadie agenda sobre esta hora'],
      ['1', 'Se puede mover', svg(MUEVE), 'Si un cliente pide esta hora, se cambia a otro espacio libre']
    ], e.movible ? '1' : '0', 'ag-mover');
    // Repetir cada semana: al crear, al editar una que no se repite, o al cambiar la serie.
    var serie = null; // cómo se repite hoy; se lee al elegir "Este día y los siguientes"
    var repite = el('input', { type: 'checkbox', name: 'repite' }), repiteHasta = el('input', { type: 'date', name: 'repite_hasta' });
    var chips = el('div', { class: 'ag-chips', role: 'group', 'aria-label': 'Días en que se repite' }, LETRAS.map(function (l, i) {
      return el('label', null, [el('input', { type: 'checkbox', name: 'dias', value: String(i + 1), 'aria-label': DIAS[i] }), el('span', { text: l })]);
    }));
    function elegirDias(dias) { Array.prototype.forEach.call(chips.querySelectorAll('input'), function (c) { c.checked = dias.indexOf(+c.value) >= 0; }); }
    function diasElegidos() { return Array.prototype.filter.call(chips.querySelectorAll('input'), function (c) { return c.checked; }).map(function (c) { return +c.value; }); }
    function atajo(texto, dias) { return el('button', { type: 'button', class: 'btn-link', text: texto, click: function () { elegirDias(dias); } }); }
    var detalleRepite = el('div', { class: 'stack' }, [
      chips, el('p', { class: 'ag-atajos' }, [atajo('Lunes a viernes', [1, 2, 3, 4, 5]), atajo('Todos los días', [1, 2, 3, 4, 5, 6, 7])]),
      campo('Hasta (opcional)', repiteHasta)
    ]);
    var marcaRepite = el('label', { class: 'check' }, [repite, 'Repetir cada semana']);
    var zonaRepite = el('div', { class: 'stack ag-cliente' }, [marcaRepite, detalleRepite]);
    var puedeRepetir = nuevo || (!soloVer && !e.repetido && (!e.motivo_fijo || e.motivo_fijo === 'todo_el_dia'));
    var alcance = opciones('alcance', [['dia', 'Solo este día'], ['serie', 'Este día y los siguientes']], 'dia', 'ag-mover');
    var zonaAlcance = e.repetido && !soloVer ? el('div', { class: 'ag-grupo' }, [el('span', { text: 'Se repite. ¿Qué quieres cambiar?' }), alcance]) : null;
    var esSerie = function () { return !!zonaAlcance && f.alcance.value === 'serie'; };
    var tipos = opciones('tipo', TIPOS.map(function (t) { return [t[0], t[1], icono(t[0], 30)]; }), e.tipo, 'ag-elegir');
    var msg = el('p', { class: 'msg error', role: 'alert' });
    var guardar = el('button', { type: 'submit', class: 'btn btn-sm', text: nuevo ? 'Agendar' : 'Guardar' });

    // Reunión con un cliente (solo al crear): usa la prioridad y queda en su ficha.
    var cliente = el('select', { name: 'cliente' }, [el('option', { value: '', text: 'Sin cliente del panel' })]);
    var modo = el('select', { name: 'modo' }, [el('option', { value: '', text: 'Google Meet' }), el('option', { value: '1', text: 'Presencial' })]);
    var direccion = el('input', { name: 'direccion', maxlength: '300' });
    var invitar = el('input', { type: 'checkbox', name: 'invitar', checked: true }), invitarTexto = el('span');
    var cajaCliente = el('div', { class: 'stack ag-cliente' }, [
      campo('¿Con qué cliente?', cliente),
      el('div', { class: 'stack' }, [
        el('div', { class: 'fila2' }, [campo('Modalidad', modo), campo('Dirección', direccion)]),
        el('label', { class: 'check' }, [invitar, invitarTexto]),
        el('p', { class: 'muted', text: 'Tiene prioridad: si a esa hora hay actividades que se pueden mover, las cambio a otro espacio libre. Lo fijo no se toca.' })
      ])
    ]);
    var zonaTitulo = campo('Actividad', titulo), zonaMover = el('div', { class: 'ag-grupo' }, [el('span', { text: 'Si un cliente pide esta hora' }), fijo ? el('p', { class: 'muted', text: fijo }) : mover]);
    var zonaLugar = campo('Lugar (opcional)', lugar), zonaNotas = campo('Notas (opcional)', notas), zonaTodo = el('label', { class: 'check' }, [todo, 'Todo el día']);
    var zonaCuando = el('div', { class: 'ag-cuando' }, [campo('Fecha', fecha), campo('Desde', desde), campo('Hasta', hasta)]);
    var leadElegido = function () { return nuevo && f.tipo.value === 'reunion' && cliente.value; };

    function ajustar() {
      var con = leadElegido();
      cajaCliente.hidden = !nuevo || f.tipo.value !== 'reunion';
      cajaCliente.lastChild.hidden = !con;
      zonaTitulo.hidden = zonaLugar.hidden = zonaNotas.hidden = zonaTodo.hidden = !!con;
      zonaMover.hidden = !!con || (todo.checked && !fijo);
      desde.parentNode.hidden = hasta.parentNode.hidden = todo.checked && !con;
      direccion.parentNode.hidden = !modo.value;
      // La serie conserva sus fechas: solo cambian la hora y los días.
      var enSerie = esSerie(), reglaSimple = !enSerie || (serie && serie.simple);
      fecha.parentNode.hidden = enSerie;
      zonaCuando.hidden = !reglaSimple;
      zonaTodo.hidden = zonaTodo.hidden || enSerie;
      zonaRepite.hidden = enSerie ? !reglaSimple : !puedeRepetir || !!con;
      marcaRepite.hidden = enSerie;
      detalleRepite.hidden = !enSerie && !repite.checked;
      var l = con && leads.find(function (x) { return x.id === con; });
      invitar.disabled = !(l && l.correo);
      invitarTexto.textContent = l && l.correo ? 'Enviarle la invitación a ' + l.correo : 'No tiene correo en su ficha: avísale tú la hora';
    }
    // "Reunión con…" se clasifica sola como reunión, mientras no se haya elegido otro tipo.
    var eligioTipo = false;
    titulo.addEventListener('input', function () {
      if (!nuevo || eligioTipo || !/^\s*(reuni[oó]n|junta|entrevista)\b/i.test(titulo.value)) return;
      eligioTipo = true;
      f.tipo.value = 'reunion';
      f.mover.value = '0';
      ajustar();
    });
    // Al elegir la serie se muestran su hora y sus días (los de este día pueden ser otros, si se movió).
    async function elegirAlcance() {
      msg.textContent = '';
      if (!esSerie()) {
        desde.value = e.todo_el_dia ? '09:00' : e.inicio.slice(11);
        hasta.value = e.todo_el_dia ? '10:00' : e.fin.slice(11);
        return ajustar();
      }
      guardar.disabled = true;
      try {
        serie = serie || (await api(null, { serie: e.id })).serie;
        if (!serie.editable) throw new Error('Esta serie tiene más personas: cámbiala completa en Google Calendar.');
        if (!serie.simple) msg.textContent = 'Se repite de una forma especial: aquí puedes cambiar sus datos, pero la hora y los días se cambian en Google Calendar.';
        else {
          if (!serie.todo_el_dia) { desde.value = serie.inicio.slice(11); hasta.value = serie.fin.slice(11); }
          elegirDias(serie.dias);
          repiteHasta.value = serie.hasta || '';
        }
      } catch (err) {
        f.alcance.value = 'dia';
        msg.textContent = err.message;
      }
      guardar.disabled = false;
      ajustar();
    }
    f.addEventListener('change', function (c) {
      if (c.target.name === 'alcance') return elegirAlcance();
      // Mientras no elija otros días, se repite el día de la fecha.
      if (c.target.name === 'repite' && repite.checked && !diasElegidos().length && fecha.value) elegirDias([utc(fecha.value).getUTCDay() || 7]);
      if (c.target.name === 'tipo') eligioTipo = true;
      if (c.target.name === 'tipo' && nuevo) f.mover.value = MOVIBLE_AL_CREAR[f.tipo.value] ? '1' : '0';
      if (c.target.name === 'cliente' && cliente.value) hasta.value = masMin(fecha.value + 'T' + desde.value, datos ? datos.minutos : 30).slice(11);
      if (c.target.name === 'desde') { hasta.value = masMin('2000-01-01T' + desde.value, largo).slice(11); }
      if (desde.value && hasta.value) largo = (entre('2000-01-01T' + desde.value, '2000-01-01T' + hasta.value) + 1440) % 1440 || largo;
      ajustar();
    });
    var largo = e.todo_el_dia ? 60 : entre(e.inicio, e.fin);

    var datosFijos = [];
    if (e.movida_por) datosFijos.push(el('p', { class: 'ag-nota', text: 'La moví desde el ' + cuando(e.movida_de) + '. Motivo: ' + e.movida_por + '.' }));
    if (soloVer) datosFijos.push(el('p', { class: 'ag-nota', text: 'La creó otra persona: aquí solo puedes verla.' }));
    var enlaces = el('p', { class: 'ag-enlaces' }, [
      e.meet ? el('a', { href: e.meet, target: '_blank', rel: 'noopener', text: 'Entrar a Google Meet' }) : null,
      e.lead_id ? el('a', { href: '/panel/#/lead/' + e.lead_id, text: 'Ver ficha del cliente' }) : null,
      e.enlace && /^https:\/\//.test(e.enlace) ? el('a', { href: e.enlace, target: '_blank', rel: 'noopener', text: 'Abrir en Google Calendar' }) : null
    ]);

    [
      el('h2', { id: 'ag-dlg-titulo', text: nuevo ? 'Agendar actividad' : e.titulo }), datosFijos.length ? el('div', null, datosFijos) : null, enlaces.childNodes.length ? enlaces : null, zonaAlcance,
      tipos, cajaCliente, zonaTitulo,
      zonaCuando, zonaTodo, zonaRepite, zonaMover, zonaLugar, zonaNotas, msg,
      el('div', { class: 'acciones' }, [
        soloVer ? null : guardar,
        el('button', { type: 'button', class: 'btn-link', text: soloVer ? 'Cerrar' : 'Cancelar', click: function () { dlg.close(); } }),
        !nuevo && e.revisable ? el('button', { type: 'button', class: 'btn-link', text: e.hecha ? 'Quitar la marca de hecha' : 'Marcar como hecha', click: async function () {
          this.disabled = true;
          try { await marcar(e, e.hecha ? null : true); dlg.close(); pintar(); } catch (err) { msg.textContent = err.message; this.disabled = false; }
        } }) : null,
        nuevo || soloVer ? null : el('button', { type: 'button', class: 'btn-link btn-peligro', text: 'Eliminar', click: function () { eliminar(e); } })
      ])
    ].forEach(function (n) { if (n) f.appendChild(n); });
    if (soloVer) Array.prototype.forEach.call(f.querySelectorAll('input,textarea,select'), function (c) { c.disabled = true; });

    f.addEventListener('submit', async function (s) {
      s.preventDefault();
      msg.textContent = '';
      var con = leadElegido(), dia_ = todo.checked && !con;
      if (!con && !titulo.value.trim()) { msg.textContent = 'Escribe un nombre para la actividad.'; return titulo.focus(); }
      if (!fecha.value || (!dia_ && (!desde.value || !hasta.value))) { msg.textContent = 'Indica la fecha y la hora.'; return; }
      var inicio = dia_ ? fecha.value : fecha.value + 'T' + desde.value, fin;
      if (dia_) fin = masDias(fecha.value, e.todo_el_dia ? Math.max(1, entre(e.inicio, e.fin) / 1440) : 1);
      else {
        fin = fecha.value + 'T' + hasta.value;
        // Termina pasada la medianoche.
        if (fin <= inicio && hasta.value <= '06:00') fin = masDias(fin, 1);
        if (fin <= inicio) { msg.textContent = 'La hora de término debe ser posterior a la de inicio.'; return hasta.focus(); }
      }
      var enSerie = esSerie(), rep = !con && (enSerie ? serie.simple : puedeRepetir && repite.checked) ? { dias: diasElegidos(), hasta: repiteHasta.value || null } : null;
      if (rep && !rep.dias.length) { msg.textContent = 'Elige al menos un día de la semana.'; return; }
      if (rep && rep.hasta && rep.hasta < fecha.value) { msg.textContent = 'La fecha de término debe ser posterior al primer día.'; return repiteHasta.focus(); }
      if (con && inicio < ahora()) { msg.textContent = 'Esa hora ya pasó.'; return; }
      if (con && modo.value && !direccion.value.trim()) { msg.textContent = 'Escribe la dirección de la reunión.'; return direccion.focus(); }

      var cambios = {};
      if (con) cambios = { accion: 'agendar', lead_id: con, inicio: inicio, minutos: entre(inicio, fin), presencial: !!modo.value, direccion: direccion.value, invitar: invitar.checked && !invitar.disabled };
      else {
        var v = { titulo: titulo.value.trim(), lugar: lugar.value.trim(), descripcion: notas.value, tipo: f.tipo.value, movible: !fijo && !dia_ && f.mover.value === '1' };
        Object.keys(v).forEach(function (k) { if (nuevo || v[k] !== e[k]) cambios[k] = v[k]; });
        if (enSerie) {
          if (serie.simple && !serie.todo_el_dia && (desde.value !== serie.inicio.slice(11) || hasta.value !== serie.fin.slice(11))) Object.assign(cambios, { inicio: inicio, fin: fin, todo_el_dia: false });
          if (rep && (String(rep.dias) !== String(serie.dias.slice().sort()) || rep.hasta !== serie.hasta)) cambios.repetir = rep;
        } else if (rep) cambios.repetir = rep;
        if (!enSerie && (nuevo || rep || inicio !== e.inicio || fin !== e.fin)) Object.assign(cambios, { inicio: inicio, fin: fin, todo_el_dia: dia_ });
        if (!Object.keys(cambios).length) return dlg.close();
        cambios.accion = nuevo ? 'crear' : 'editar';
        if (!nuevo) cambios.id = e.id;
        if (enSerie) cambios.alcance = 'serie';
        var visible = ['titulo', 'lugar', 'descripcion', 'inicio'].some(function (k) { return k in cambios; });
        if (!nuevo && e.invitados && visible && !await confirmar('¿Guardar los cambios?', 'Google les avisará por correo a las personas invitadas.', 'Guardar y avisar')) return;
      }
      guardar.disabled = true;
      guardar.textContent = 'Guardando…';
      try {
        var r = await api(cambios);
        dlg.close();
        if (con) {
          var partes = ['Reunión agendada para el ' + cuando(inicio) + '.'];
          r.movidas.forEach(function (m) { partes.push('Moví "' + m.titulo + '" al ' + cuando(m.a) + '.'); });
          r.fallidas.forEach(function (m) { partes.push('No pude mover "' + m.titulo + '": muévela tú.'); });
          if (!r.invitado) partes.push('Avísale la hora al cliente.');
          brindar(partes.join(' '), r.invitado ? null : { texto: 'Escribirle', href: '/panel/#/lead/' + con + '/whatsapp' });
          window.dispatchEvent(new Event('hz-alertas-cambio'));
          if (lunesDe(inicio) !== lunes) { ir(inicio); avisarCambio(); } else cargar(true);
        } else if (r.serie) {
          brindar((nuevo ? 'Agendada en tu Google Calendar, cada semana.' : 'Cambios guardados para este día y los siguientes.') + textoChoques(r.choques));
          if (r.desde && lunesDe(r.desde) !== lunes) { ir(r.desde); avisarCambio(); } else cargar(true);
        } else {
          if (nuevo && lunesDe(inicio) !== lunes) { ir(inicio); avisarCambio(); }
          else { reemplazar(r.evento); pintar(); }
          brindar(nuevo ? 'Agendada en tu Google Calendar.' : 'Cambios guardados en tu Google Calendar.');
        }
      } catch (err) {
        msg.textContent = err.message;
        guardar.disabled = false;
        guardar.textContent = nuevo ? 'Agendar' : 'Guardar';
      }
    });

    dlg.textContent = '';
    dlg.appendChild(f);
    ajustar();
    dlg.showModal();
    dlg.scrollTop = 0;
    if (nuevo && !celular.matches) titulo.focus();
    if (nuevo) cargarLeads(cliente);
  }

  async function cargarLeads(select) {
    if (!leads) {
      var r = await db.from('leads').select('id,nombre,empresa,correo,estado').neq('estado', 'perdido').order('created_at', { ascending: false }).limit(500);
      if (r.error) return;
      leads = r.data;
    }
    leads.forEach(function (l) { select.appendChild(el('option', { value: l.id, text: l.nombre + (l.empresa ? ' · ' + l.empresa : '') })); });
  }

  async function eliminar(e) {
    var detalle = (e.repetido ? 'Se repite: elige qué borrar de tu Google Calendar. Los días anteriores se conservan.' : 'Se borrará de tu Google Calendar.') + (e.invitados ? ' Google les avisará por correo a las personas invitadas.' : '') +
      (e.lead_id ? ' La reunión quedará cancelada en la ficha del cliente.' + (e.invitados ? '' : ' Avísale tú.') : '');
    var cual = await confirmar('¿Eliminar "' + e.titulo + '"?', detalle, e.repetido ? [['dia', 'Solo este día'], ['serie', 'Este día y los siguientes']] : 'Eliminar', true);
    if (!cual) return false;
    try {
      await api({ accion: 'eliminar', id: e.id, alcance: cual === 'serie' ? 'serie' : 'dia' });
      dlg.close();
      if (cual === 'serie') cargar(true);
      if (datos) datos.eventos = datos.eventos.filter(function (x) { return x.id !== e.id; });
      pedido++;
      avisarCambio();
      if (e.lead_id) window.dispatchEvent(new Event('hz-alertas-cambio'));
      if (!cierre.open) brindar('Eliminada de tu Google Calendar.');
      pintar();
      return true;
    } catch (err) {
      if (cierre.open) throw err;
      dlg.querySelector('.msg').textContent = err.message;
    }
  }
  function textoChoques(l) {
    if (!l || !l.length) return '';
    return ' Ojo: topa con "' + l[0].titulo + '" el ' + cuando(l[0].inicio) + (l.length > 1 ? ' y con ' + (l.length - 1) + ' más' : '') + ' en las próximas 4 semanas. Mueve esos días.';
  }

  // ---------- Cierre del día ----------
  // Se revisa una por una. Lo que no se toca queda igual: nada se mueve solo.
  var cierre = el('dialog', { class: 'dialogo ag-dlg ag-cierre-dlg', 'aria-labelledby': 'ag-cierre-titulo' });
  document.body.appendChild(cierre);
  cierre.addEventListener('close', function () {
    if (location.hash === '#cierre') history.replaceState(null, '', location.pathname);
    if (db) { pintar(); cargar(true); }
  });

  async function marcar(e, hecha) {
    var ev = (await api({ accion: 'marcar', id: e.id, hecha: hecha })).evento;
    reemplazar(ev);
    return ev;
  }
  var porRevisar = function (d) { return function (e) { return e.revisable && e.hecha === null && ymd(e.inicio) === d; }; };

  // Al terminar la jornada recuerda lo de hoy; antes, lo que quedó de ayer.
  function pintarRecordatorio(hoy) {
    recordatorio.hidden = true;
    if (!datos) return;
    var h = datos.horario[String(utc(hoy).getUTCDay() || 7)], d = ahora().slice(11) >= (h ? h[1] : '18:00') ? hoy : masDias(hoy, -1);
    var n = datos.eventos.filter(porRevisar(d)).length;
    if (!n) return;
    recordatorio.textContent = (d === hoy ? 'Cierra tu día: ' : 'De ayer: ') + (n === 1 ? 'queda 1 actividad' : 'quedan ' + n + ' actividades') + ' por revisar. ';
    recordatorio.appendChild(el('button', { type: 'button', class: 'btn-link', text: 'Revisar', click: function () { abrirCierre(d); } }));
    recordatorio.hidden = false;
  }

  function abrirCierre(d) {
    if (!cierre.open) cierre.showModal();
    cargarCierre(d || ymd(ahora()));
  }

  async function cargarCierre(d) {
    var hoy = ymd(ahora()), cab = el('div', { class: 'ag-cierre-cab' }), cuerpo = el('div', { class: 'stack' }), msg = el('p', { class: 'msg', role: 'status', text: 'Cargando…' });
    cierre.dataset.dia = d;
    cierre.textContent = '';
    [cab, msg, cuerpo].forEach(function (n) { cierre.appendChild(n); });
    var ir_ = function (n, rotulo, dibujo) {
      return el('button', { type: 'button', class: 'ag-flecha', 'aria-label': rotulo, disabled: n > 0 ? d >= hoy : d <= masDias(hoy, -30), click: function () { cargarCierre(masDias(d, n)); } }, [svg(dibujo)]);
    };
    var avance = el('p', { class: 'muted' });
    cab.appendChild(el('div', null, [el('h2', { id: 'ag-cierre-titulo', text: 'Cierre del día' }), avance]));
    cab.appendChild(el('div', { class: 'ag-nav' }, [ir_(-1, 'Día anterior', 'M15 5l-7 7 7 7'), el('span', { text: d === hoy ? 'Hoy' : diaCorto(d).replace('.', '').replace(',', '') }), ir_(1, 'Día siguiente', 'M9 5l7 7-7 7')]));

    var r;
    try { r = await api(null, { desde: d, hasta: masDias(hoy, 9) }); }
    catch (err) { if (cierre.dataset.dia === d) { msg.textContent = err.message; msg.className = 'msg error'; } return; }
    if (cierre.dataset.dia !== d) return;
    msg.textContent = '';
    var filas = r.eventos.filter(function (e) { return !e.todo_el_dia && !e.rechazada && ymd(e.inicio) === d && (e.revisable || e.lead_id); }).map(function (e) { return { ev: e, abierta: false, nota: null }; });

    // Día al que pasaría: el siguiente con jornada; lo personal, el día siguiente.
    function destino(e) {
      for (var i = 0, x = d < hoy ? hoy : masDias(d, 1); i < 8; i++, x = masDias(x, 1)) {
        var h = r.horario[String(utc(x).getUTCDay() || 7)];
        if (e.tipo === 'personal' ? x > hoy || ahora().slice(11) < '20:30' : h && r.feriados.indexOf(x) < 0 && (x > hoy || ahora().slice(11) < h[1])) return x;
      }
      return masDias(hoy, 1);
    }
    var nombreDia = function (x) { return x === hoy ? 'hoy' : x === masDias(hoy, 1) ? 'mañana' : 'el ' + diaCorto(x).replace('.', '').replace(',', ''); };
    var pasarA = function (x) { return 'Pasar ' + (x === hoy || x === masDias(hoy, 1) ? 'a ' + nombreDia(x) : nombreDia(x).replace(/^el/, 'al')); };

    async function hacer(tarea) {
      msg.textContent = '';
      msg.className = 'msg';
      cuerpo.inert = true;
      try { await tarea(); }
      catch (err) { msg.textContent = err.message; msg.className = 'msg error'; }
      cuerpo.inert = false;
      dibujar();
    }
    function pasar(fila, fijar) {
      return hacer(async function () {
        var antes = fila.ev, ev = (await api({ accion: 'pasar', id: antes.id, fijar: fijar })).evento;
        reemplazar(ev);
        Object.assign(fila, { abierta: false, nota: 'Pasó al ' + cuando(ev.inicio) + (fijar ? ', fija' : ''), volver: async function () {
          fila.ev = (await api({ accion: 'editar', id: antes.id, inicio: antes.inicio, fin: antes.fin, movible: antes.movible })).evento;
          reemplazar(fila.ev);
          fila.nota = fila.volver = null;
        } });
      });
    }

    function pintarFila(fila) {
      var e = fila.ev, lista = !!fila.nota || e.hecha !== null, botones = [], opciones = null;
      var boton = function (texto, clase, hacerlo) { return el('button', { type: 'button', class: clase, text: texto, click: hacerlo }); };
      if (e.lead_id) botones.push(el('a', { href: '/panel/#/lead/' + e.lead_id + '/reunion', text: 'Anotar resultado en la ficha' }));
      else if (fila.nota) { if (fila.volver) botones.push(boton('Deshacer', 'btn-link', function () { hacer(fila.volver); })); }
      else if (e.hecha !== null) botones.push(boton('Cambiar', 'btn-link', function () { hacer(async function () { fila.ev = await marcar(e, null); }); }));
      else {
        botones.push(boton('Hecha', 'btn btn-sm', function () { hacer(async function () { fila.ev = await marcar(e, true); fila.abierta = false; }); }));
        var noSeHizo = boton('No se hizo', 'al-accion', function () {
          // Con otras personas no se mueve desde aquí: solo queda anotado.
          if (e.motivo_fijo) return hacer(async function () { fila.ev = await marcar(e, false); });
          fila.abierta = !fila.abierta;
          dibujar();
        });
        if (!e.motivo_fijo) noSeHizo.setAttribute('aria-expanded', String(fila.abierta));
        botones.push(noSeHizo);
      }
      if (fila.abierta) {
        var x = destino(e), repetida = e.serie && r.eventos.some(function (o) { return o.serie === e.serie && o.id !== e.id && ymd(o.inicio) === x; });
        opciones = el('div', { class: 'ag-cierre-op' }, [
          boton(pasarA(x), 'al-accion', function () { pasar(fila, false); }),
          e.movible ? boton(pasarA(x) + ' y dejarla fija', 'al-accion', function () { pasar(fila, true); }) : null,
          boton('Dejarla donde está', 'al-accion', function () { hacer(async function () { fila.ev = await marcar(e, false); fila.abierta = false; }); }),
          boton('Eliminar', 'al-accion ag-rojo', function () { hacer(async function () { if (await eliminar(e)) Object.assign(fila, { abierta: false, nota: 'Eliminada' }); }); }),
          repetida ? el('p', { class: 'muted', text: 'Se repite: ' + nombreDia(x) + ' ya la tienes. Si la pasas, quedará dos veces.' }) : null
        ]);
      }
      return el('li', { class: lista ? 'lista-ok' : '' }, [
        icono(e.tipo, 34),
        el('div', { class: 'ag-cierre-txt' }, [el('b', { text: e.titulo }), el('small', { text: e.inicio.slice(11) + ' a ' + e.fin.slice(11) + (fila.nota ? ' · ' + fila.nota : e.hecha ? ' · Hecha' : e.hecha === false ? ' · No se hizo' : '') })]),
        el('div', { class: 'ag-cierre-bot' }, botones), opciones
      ]);
    }

    function dibujar() {
      if (cierre.dataset.dia !== d) return;
      var propias = filas.filter(function (f) { return !f.ev.lead_id; }), faltan = propias.filter(function (f) { return !f.nota && f.ev.hecha === null; });
      avance.textContent = !filas.length ? '' : !propias.length ? 'Solo reuniones con clientes' : faltan.length ? (propias.length - faltan.length) + ' de ' + propias.length + ' revisadas' : 'Todo revisado';
      cuerpo.textContent = '';
      cuerpo.appendChild(filas.length ? el('ul', { class: 'ag-cierre-lista' }, filas.map(pintarFila)) : el('p', { class: 'muted', text: 'No hay actividades este día.' }));
      if (faltan.length) cuerpo.appendChild(el('p', { class: 'muted ag-cierre-nota', text: 'Lo que no revises queda igual, no se mueve solo. "Fija" significa que ningún cliente puede agendar sobre esa hora.' }));
      cuerpo.appendChild(el('div', { class: 'acciones' }, [
        el('button', { type: 'button', class: 'btn btn-sm', text: 'Listo', click: function () { cierre.close(); } }),
        faltan.length > 1 ? el('button', { type: 'button', class: 'btn-link', text: 'Marcar como hechas las ' + faltan.length + ' que faltan', click: function () {
          hacer(async function () { for (var i = 0; i < faltan.length; i++) { faltan[i].ev = await marcar(faltan[i].ev, true); faltan[i].abierta = false; } });
        } }) : null
      ]));
    }
    dibujar();
  }

  // ---------- Inicio ----------
  // resumen.js valida la sesión y entrega la conexión.
  window.iniciarAgenda = function (conexion) {
    if (db) return;
    db = conexion;
    ir(ahora());
    // El aviso del celular abre directamente el cierre.
    var porEnlace = function () { if (location.hash === '#cierre') abrirCierre(); };
    window.addEventListener('hashchange', porEnlace);
    porEnlace();
    var revisar = function () {
      if (document.hidden || arrastre || dlg.open || cierre.open || Date.now() - ultimaCarga < REFRESCO_MS) return;
      ultimaCarga = Date.now();
      cargar(true);
    };
    setInterval(revisar, 30000);
    document.addEventListener('visibilitychange', function () { ultimaCarga = document.hidden ? ultimaCarga : 0; revisar(); });
  };
})();
