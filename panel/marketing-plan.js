// Marketing → Plan: tres pasos con casillas que quedan guardadas.
//   1 Aumentar seguidores, 2 Campañas pagadas, 3 A quiénes seguir.
// Las actividades, mensajes y campañas están en marketing-plan-config.js; las cifras, en marketing-resultados.js.
// El panel deja todo escrito y abre WhatsApp o Instagram. Enviar, seguir y comentar lo hace siempre la persona:
// automatizarlo puede bloquear las cuentas. Tampoco crea anuncios ni gasta.
(function () {
  'use strict';

  var P = window.PLAN_MARKETING, R = window.ResultadosMarketing;
  var el = R.el, $ = function (id) { return document.getElementById(id); };
  var db = null, token = '', piezas = [], datos = null, hechos = {}, contactos = [], cuentas = [];
  var pasoActual = 1, motivo = '', leyendo = false, editandoMetas = false, abiertos = {};
  var fmtMonto = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
  var fmtNombreDia = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  var PASOS = ['Aumentar seguidores', 'Campañas pagadas', 'A quiénes seguir'];

  // ---------- Fechas del plan ----------
  function hoy() { return R.ymd(); }
  function lunes(f) { return R.sumar(f, -((R.utc(f).getUTCDay() + 6) % 7)); }
  function habil(f) { var d = R.utc(f).getUTCDay(); return d > 0 && d < 6 && P.pausas.indexOf(f) < 0; }
  function siguienteHabil(f) { do { f = R.sumar(f, 1); } while (!habil(f)); return f; }
  function diaDe(ts) { return ts ? R.ymd(new Date(ts)) : ''; }

  // ---------- Avance ----------
  function periodo(tipo) { var h = hoy(); return tipo === 'diarias' ? h : tipo === 'semanales' ? lunes(h) : tipo === 'mensuales' ? h.slice(0, 7) : 'unica'; }
  function marcada(id, per) { return !!hechos[id + '|' + per]; }
  function publicables() { return piezas.filter(function (p) { return p.tipo === 'publicacion' || p.tipo === 'reel'; }); }
  // Lo que el panel puede comprobar por su cuenta. Devuelve { van, de, listo, nota }.
  function avance(t) {
    var h = hoy(), n, meta;
    if (t.automatica === 'contactos') { n = contactos.filter(function (c) { return diaDe(c.enviado_at) === h; }).length; return { van: n, de: P.contactosPorDia, listo: n >= P.contactosPorDia }; }
    if (t.automatica === 'cuentas') { n = cuentas.filter(function (c) { return diaDe(c.comentada_at) === h; }).length; return { van: n, de: P.cuentasPorDia, listo: n >= P.cuentasPorDia }; }
    if (t.automatica === 'aliados') { n = cuentas.filter(function (c) { return diaDe(c.escrita_at).slice(0, 7) === h.slice(0, 7); }).length; return { van: n, de: t.cuantas, listo: n >= t.cuantas }; }
    if (t.automatica === 'publicaciones') {
      var l = lunes(h), fin = R.sumar(l, 6);
      var listas = publicables().filter(function (p) { return p.fecha >= l && p.fecha <= fin && (p.estado === 'aprobada' || p.estado === 'publicada'); });
      meta = P.semanasEspeciales[l] || P.publicacionesSemana;
      var reel = listas.some(function (p) { return p.tipo === 'reel'; });
      return { van: listas.length, de: meta, listo: listas.length >= meta && reel, nota: listas.length >= meta && !reel ? 'Falta aprobar un reel.' : '' };
    }
    if (t.automatica === 'perfil') {
      var u = datos.lecturas[datos.lecturas.length - 1];
      if (!u || u.publicaciones == null) return { van: null, de: t.cuantas, listo: false, nota: 'Aún no hay dato de Instagram.' };
      var faltan = t.cuantas - u.publicaciones;
      var futuras = publicables().filter(function (p) { return p.fecha >= h && (p.estado === 'borrador' || p.estado === 'aprobada'); }).sort(function (a, b) { return a.fecha < b.fecha ? -1 : 1; });
      return { van: u.publicaciones, de: t.cuantas, listo: faltan <= 0, nota: faltan > 0 && futuras[faltan - 1] ? 'Si sale todo lo programado, lo logras el ' + R.dia(futuras[faltan - 1].fecha) + '.' : '' };
    }
    return null;
  }
  function hecha(t, tipo) { var a = t.automatica && avance(t); return marcada(t.id, periodo(tipo)) || !!(a && a.listo); }
  function hechasHoy() { return P.diarias.filter(function (t) { return hecha(t, 'diarias'); }).length; }

  // ---------- Guardar ----------
  function aviso(t, tipo) { var m = $('plan-msg'); m.textContent = t || ''; m.className = 'msg' + (tipo ? ' ' + tipo : ''); }
  function falla(e) {
    aviso(!e.code && /fetch|network|load failed/i.test(e.message || '') ? 'No hubo conexión y no se guardó. Revisa tu internet e inténtalo de nuevo.' : 'No se guardó: ' + (e.message || e), 'error');
  }
  async function marcar(id, per, valor) {
    var k = id + '|' + per, r = valor
      ? await db.from('marketing_plan_hechos').upsert({ tarea: id, periodo: per }, { onConflict: 'tarea,periodo' })
      : await db.from('marketing_plan_hechos').delete().eq('tarea', id).eq('periodo', per);
    if (r.error) falla(r.error);
    else { if (valor) hechos[k] = true; else delete hechos[k]; aviso(''); }
    pintar();
    return !r.error;
  }
  // Al llegar a la cantidad del día, la casilla queda guardada para el historial de la semana.
  async function completarSolas() {
    for (var i = 0; i < P.diarias.length; i++) {
      var t = P.diarias[i], a = t.automatica && avance(t);
      if (a && a.listo && !marcada(t.id, hoy())) await marcar(t.id, hoy(), true);
    }
  }
  async function cambiarFila(tabla, lista, fila, cambios) {
    var r = await db.from(tabla).update(cambios).eq('id', fila.id).select().single();
    if (r.error) { falla(r.error); pintar(); return false; }
    Object.assign(fila, r.data);
    aviso('');
    pintar();
    completarSolas();
    return true;
  }

  // ---------- Piezas comunes ----------
  function boton(texto, clase, accion) { var b = el('button', { type: 'button', class: clase, text: texto }); b.addEventListener('click', accion); return b; }
  function copiar(texto) {
    var b = boton('Copiar texto', 'btn-link', async function () {
      try { await navigator.clipboard.writeText(texto); b.textContent = 'Copiado'; setTimeout(function () { b.textContent = 'Copiar texto'; }, 2000); }
      catch (e) { aviso('No se pudo copiar. Selecciona el texto y cópialo a mano.', 'error'); }
    });
    return b;
  }
  function casilla(texto, valor, alCambiar, bloqueada) {
    var c = el('input', { type: 'checkbox' });
    c.checked = valor;
    c.disabled = !!bloqueada;
    c.addEventListener('change', function () { c.disabled = true; alCambiar(c.checked); });
    return el('label', { class: 'pl-casilla' }, [c, el('span', { text: texto })]);
  }
  // Un desplegable que recuerda si estaba abierto al volver a dibujar.
  function plegable(clave, titulo, hijos) {
    var d = el('details', { class: 'pl-plegable' }, [el('summary', { text: titulo })].concat(hijos));
    d.open = !!abiertos[clave];
    d.addEventListener('toggle', function () { abiertos[clave] = d.open; });
    return d;
  }
  function ir(destino) {
    if (destino === 'cuentas') { pasoActual = 3; pintar(); $('plan-pasos').scrollIntoView({ block: 'start' }); }
    else { $('plan-contactos').scrollIntoView({ block: 'start' }); var n = $('con-nombre'); if (n && !porEscribir().length) n.focus({ preventScroll: true }); }
  }
  function tarea(t, tipo) {
    var a = t.automatica ? avance(t) : null, lista = hecha(t, tipo), auto = !!(a && a.listo) && !marcada(t.id, periodo(tipo));
    var accion = t.enlace ? el('a', { class: 'btn-link', href: t.enlace, text: t.boton }) : t.ir ? boton(t.boton, 'btn-link', function () { ir(t.ir); }) : null;
    if (t.enlace && t.enlace.indexOf('http') === 0) { accion.target = '_blank'; accion.rel = 'noopener'; }
    var detalle = [t.ayuda, a && a.nota].filter(Boolean).join(' ');
    return el('li', { class: 'pl-tarea' + (lista ? ' hecha' : '') }, [
      casilla(t.titulo, lista, function (v) { marcar(t.id, periodo(tipo), v); }, auto),
      a && a.van != null ? el('span', { class: 'pl-cuenta', text: a.van + ' de ' + a.de }) : t.minutos ? el('span', { class: 'pl-cuenta', text: t.minutos + ' min' }) : null,
      el('p', { text: detalle }),
      t.copiar ? plegable('txt-' + t.id, 'Ver el texto', [el('blockquote', { text: t.copiar })]) : null,
      t.copiar || accion ? el('div', { class: 'pl-acciones' }, [t.copiar ? copiar(t.copiar) : null, accion]) : null
    ]);
  }
  function grupo(titulo, nota, tipo) {
    return el('section', { class: 'pl-grupo' }, [
      el('h3', null, [titulo + ' ', el('span', { class: 'pl-cuenta', text: P[tipo].filter(function (t) { return hecha(t, tipo); }).length + ' de ' + P[tipo].length })]),
      nota ? el('p', { class: 'muted', text: nota }) : null,
      el('ul', { class: 'pl-lista' }, P[tipo].map(function (t) { return tarea(t, tipo); }))
    ]);
  }

  // ---------- Paso 1: contactos ----------
  function porEscribir() { return contactos.filter(function (c) { return !c.enviado_at; }); }
  function mensajePara(c) {
    var lista = P.mensajes[c.grupo], n = 0;
    for (var i = 0; i < c.id.length; i++) n += c.id.charCodeAt(i);
    return lista[n % lista.length].replace('{nombre}', c.nombre.trim().split(/\s+/)[0]);
  }
  // Deja el número como lo pide WhatsApp: solo dígitos y con código de país. Devuelve '' si no parece un celular.
  function numero(t) {
    var d = String(t || '').replace(/\D/g, ''), conPais = /^\s*(\+|00)/.test(t);
    if (/^\s*00/.test(t)) d = d.slice(2);
    if (!conPais) {
      d = d.replace(/^0+/, '');
      if (d.length === 8) d = '9' + d;
      if (d.length === 9 && d[0] === '9') d = P.codigoPais + d;
    }
    if (d.indexOf('56') === 0 && !/^569\d{8}$/.test(d)) return '';
    return /^[1-9]\d{9,14}$/.test(d) ? d : '';
  }
  async function agregar(filas) {
    var malos = [], nuevos = [], repetidos = 0, vistos = {};
    contactos.forEach(function (c) { vistos[c.telefono] = true; });
    filas.forEach(function (f) {
      var tel = numero(f.telefono), nombre = String(f.nombre || '').trim().slice(0, 80);
      if (!tel || !nombre) { malos.push(nombre || f.telefono || 'una línea'); return; }
      if (vistos[tel]) { repetidos++; return; }
      vistos[tel] = true;
      nuevos.push({ nombre: nombre, telefono: tel, grupo: f.grupo });
    });
    if (nuevos.length) {
      var r = await db.from('marketing_contactos').insert(nuevos).select();
      if (r.error) { falla(r.error); return false; }
      contactos = contactos.concat(r.data);
      pintar();
    }
    var partes = [];
    if (nuevos.length) partes.push(nuevos.length === 1 ? 'Agregado: ' + nuevos[0].nombre + '.' : nuevos.length + ' contactos agregados.');
    if (repetidos) partes.push(repetidos === 1 ? 'Uno ya estaba en tu lista.' : repetidos + ' ya estaban en tu lista.');
    if (malos.length) partes.push('Revisa el nombre y el celular de: ' + malos.slice(0, 5).join(', ') + (malos.length > 5 ? ' y ' + (malos.length - 5) + ' más' : '') + '.');
    aviso(partes.join(' '), malos.length ? 'error' : 'ok');
    return !malos.length;
  }
  function filaContacto(c) {
    var enlace = el('a', { class: c.abierto_at ? 'btn-link' : 'btn btn-sm', target: '_blank', rel: 'noopener', href: 'https://wa.me/' + c.telefono + '?text=' + encodeURIComponent(mensajePara(c)), text: c.abierto_at ? 'Abrir otra vez' : 'Abrir WhatsApp' });
    enlace.addEventListener('click', function () { if (!c.abierto_at) setTimeout(function () { cambiarFila('marketing_contactos', contactos, c, { abierto_at: new Date().toISOString() }); }, 300); });
    return el('li', { class: 'pl-contacto' }, [
      el('div', null, [el('strong', { text: c.nombre }), el('span', { class: 'muted', text: ' +' + c.telefono })]),
      el('div', { class: 'pl-acciones' }, [
        c.abierto_at ? boton('Sí, lo envié', 'btn btn-sm', function () { this.disabled = true; cambiarFila('marketing_contactos', contactos, c, { enviado_at: new Date().toISOString() }); }) : null,
        enlace,
        boton('Quitar', 'btn-link pl-quitar', async function () {
          var r = await db.from('marketing_contactos').delete().eq('id', c.id);
          if (r.error) { falla(r.error); return; }
          contactos = contactos.filter(function (x) { return x.id !== c.id; });
          aviso(c.nombre + ' ya no está en tu lista.');
          pintar();
        })
      ]),
      plegable('msj-' + c.id, 'Ver el mensaje', [el('blockquote', { text: mensajePara(c) })])
    ]);
  }
  function opcionesGrupo(id) {
    return el('select', { id: id }, [el('option', { value: 'conocido', text: 'Amigo o conocido' }), el('option', { value: 'negocio', text: 'Cliente o contacto de negocios' })]);
  }
  function seccionContactos() {
    var a = avance(P.diarias.filter(function (t) { return t.automatica === 'contactos'; })[0]), pendientes = porEscribir(), enviados = contactos.filter(function (c) { return c.enviado_at; });
    var form = el('form', { class: 'pl-form', novalidate: '' }, [
      el('label', null, ['Nombre', el('input', { id: 'con-nombre', maxlength: '80', autocomplete: 'off', placeholder: 'Ej.: Carolina' })]),
      el('label', null, ['Celular', el('input', { id: 'con-tel', type: 'tel', inputmode: 'tel', autocomplete: 'off', placeholder: 'Ej.: 9 1234 5678' })]),
      el('label', null, ['Es', opcionesGrupo('con-grupo')]),
      el('button', { type: 'submit', class: 'btn btn-sm', text: 'Agregar' })
    ]);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var g = $('con-grupo').value;
      if (await agregar([{ nombre: $('con-nombre').value, telefono: $('con-tel').value, grupo: g }])) { $('con-nombre').value = ''; $('con-tel').value = ''; $('con-grupo').value = g; $('con-nombre').focus(); }
    });
    var pegar = el('textarea', { id: 'con-lista', rows: '5', placeholder: 'Carolina, 9 1234 5678\nAndrés, 9 8765 4321' });
    var extra = plegable('pegar', 'Agregar varios de una vez', [
      el('p', { class: 'muted', text: 'Una persona por línea: nombre, coma y celular. También puedes copiar dos columnas desde Excel.' }), pegar,
      el('div', { class: 'pl-acciones' }, [el('label', null, ['Son', opcionesGrupo('lista-grupo')]), boton('Agregar todos', 'btn btn-sm', async function () {
        var g = $('lista-grupo').value;
        var filas = pegar.value.split('\n').filter(function (l) { return l.trim(); }).map(function (l) {
          var m = l.match(/^(.*?)[\t,;]\s*(.+)$/);
          return m ? { nombre: m[1], telefono: m[2], grupo: g } : { nombre: l, telefono: '', grupo: g };
        });
        if (!filas.length) { aviso('Pega primero tu lista.', 'error'); return; }
        if (await agregar(filas)) $('con-lista').value = '';
      })])
    ]);
    // Solo Chrome en Android deja elegir contactos del teléfono. La persona elige cuáles comparte.
    var delCelular = navigator.contacts && navigator.contacts.select ? boton('Elegir desde mi celular', 'btn btn-sm', async function () {
      var g = $('con-grupo').value, elegidos;
      try { elegidos = await navigator.contacts.select(['name', 'tel'], { multiple: true }); } catch (e) { return; }
      agregar(elegidos.map(function (x) { return { nombre: (x.name || [])[0], telefono: (x.tel || [])[0], grupo: g }; }));
    }) : null;
    return el('section', { class: 'pl-grupo', id: 'plan-contactos' }, [
      el('h3', null, ['Invita a tus contactos ', el('span', { class: 'pl-cuenta', text: 'Hoy: ' + a.van + ' de ' + a.de })]),
      el('p', { class: 'muted', text: 'Agrega a la persona y toca “Abrir WhatsApp”: el mensaje ya está escrito y tú solo tocas enviar. Un mensaje por persona, sin insistir.' }),
      a.listo ? el('p', { class: 'pl-listo', text: 'Listo por hoy. Conviene seguir mañana: muchos mensajes parecidos en un día pueden hacer que WhatsApp limite tu número.' }) : null,
      form, delCelular, extra,
      pendientes.length ? el('ul', { class: 'pl-lista' }, pendientes.map(filaContacto)) : el('p', { class: 'pl-vacio', text: contactos.length ? 'No te queda nadie por escribir. Agrega a más personas.' : 'Aún no agregas contactos. Parte por quienes más te conocen.' }),
      enviados.length ? plegable('enviados', 'Mensajes enviados (' + enviados.length + ')', [el('ul', { class: 'pl-enviados' }, enviados.slice().sort(function (x, y) { return x.enviado_at < y.enviado_at ? 1 : -1; }).map(function (c) {
        return el('li', null, [el('span', { text: c.nombre + ', ' + R.dia(diaDe(c.enviado_at)) }), boton('No lo envié', 'btn-link', function () { cambiarFila('marketing_contactos', contactos, c, { enviado_at: null }); })]);
      }))]) : null
    ]);
  }
  function semana() {
    var l = lunes(hoy());
    return el('ol', { class: 'pl-semana', 'aria-label': 'Actividades hechas esta semana' }, [0, 1, 2, 3, 4].map(function (i) {
      var f = R.sumar(l, i), n = P.diarias.filter(function (t) { return marcada(t.id, f); }).length, inicio = datos.config.plan_inicio;
      var texto = !habil(f) ? 'Libre' : f < inicio ? '–' : f > hoy() ? '' : n + ' de ' + P.diarias.length;
      return el('li', { class: (f === hoy() ? 'hoy ' : '') + (habil(f) && f >= inicio && n === P.diarias.length ? 'completo' : '') }, [el('span', { text: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'][i] }), el('strong', { text: texto })]);
    }));
  }
  function paso1() {
    var h = hoy(), trabaja = habil(h), partida = grupo('Una sola vez', 'Para dejar todo listo. No se repiten.', 'unicas');
    var pendiente = P.unicas.some(function (t) { return !hecha(t, 'unicas'); });
    return [
      trabaja ? grupo('Para hoy', 'Son cerca de ' + P.diarias.reduce(function (s, t) { return s + t.minutos; }, 0) + ' minutos. Marca cada casilla al terminar.', 'diarias')
        : el('section', { class: 'pl-grupo' }, [el('h3', { text: 'Hoy descansas' }), el('p', { text: 'No hay actividades. Las próximas son el ' + fmtNombreDia.format(R.utc(siguienteHabil(h))) + '.' })]),
      el('h3', { class: 'pl-semana-t', text: 'Tu semana' }),
      semana(),
      seccionContactos(),
      pendiente ? partida : null, // primero mientras falte algo; después baja al final
      grupo('Esta semana', '', 'semanales'),
      grupo('Este mes', '', 'mensuales'),
      pendiente ? null : partida
    ];
  }

  // ---------- Paso 2: campañas pagadas ----------
  function paso2() {
    var c = P.anuncios.condiciones, listas = c.filter(function (t) { return hecha(t, 'unicas'); }).length, todas = listas === c.length;
    return [
      el('section', { class: 'pl-grupo pl-veredicto' }, [
        el('h3', { text: todas ? 'Ya puedes partir con una prueba chica' : 'Todavía no conviene pagar' }),
        el('p', { text: todas ? 'Escribe en el chat del proyecto “Prepara la primera campaña”. Verás el anuncio y el monto antes de decidir.' : 'Primero cumple estas ' + c.length + ' condiciones. Pagar antes es gastar en mostrar un perfil que aún no convence.' }),
        el('ul', { class: 'pl-lista' }, c.map(function (t) { return tarea(t, 'unicas'); })),
        el('p', { class: 'pl-listo', text: 'Hoy gastas $0. Desde este panel no se paga ni se activa ningún anuncio.' })
      ]),
      el('h3', { class: 'pl-titulo', text: 'Lo que recomiendo, en este orden' }),
      el('ol', { class: 'pl-campanas' }, P.anuncios.campanas.map(function (x) {
        return el('li', null, [
          el('div', null, [el('h4', { text: x.nombre }), el('p', { text: x.objetivo }), el('p', { class: 'pl-monto' }, [el('strong', { text: fmtMonto.format(x.diario * x.dias) }), ' en total: ' + fmtMonto.format(x.diario) + ' al día por ' + x.dias + ' días'])]),
          el('dl', null, [['Cuándo', x.cuando], ['Qué mostrar', x.que], ['A quién', x.publico], ['Qué mirar', x.mirar]].reduce(function (s, f) { return s.concat(el('dt', { text: f[0] }), el('dd', { text: f[1] })); }, []))
        ]);
      })),
      el('p', { class: 'muted', text: P.anuncios.nota })
    ];
  }

  // ---------- Paso 3: a quiénes seguir ----------
  function filaCuenta(c) {
    var h = hoy(), aliado = c.objetivo === 'colaborar';
    var sello = function (campo) { return function (v) { var x = {}; x[campo] = v ? new Date().toISOString() : null; cambiarFila('marketing_cuentas', cuentas, c, x); }; };
    return el('li', { class: 'pl-cuenta-ig' }, [
      el('div', { class: 'pl-cab' }, [
        el('div', null, [el('strong', { text: c.nombre }), el('span', { class: 'muted', text: ' @' + c.usuario })]),
        el('a', { class: 'btn btn-sm', href: 'https://www.instagram.com/' + c.usuario + '/', target: '_blank', rel: 'noopener', text: 'Abrir en Instagram' })
      ]),
      c.verificacion === 'por_confirmar' ? el('p', { class: 'falla', text: c.nota || 'Antes de seguirla, revisa que sea la cuenta correcta: no la pude comprobar.' }) : null,
      c.por_que ? el('p', { text: c.por_que }) : null,
      c.idea ? el('p', null, [el('strong', { text: aliado ? 'Idea para hacer juntos: ' : 'Idea para comentar: ' }), c.idea]) : null,
      aliado && c.mensaje ? plegable('ali-' + c.id, 'Ver el mensaje', [el('blockquote', { text: c.mensaje })]) : null,
      el('div', { class: 'pl-acciones' }, [
        casilla('Ya la sigo', !!c.seguida_at, sello('seguida_at')),
        aliado ? casilla('Le escribí', !!c.escrita_at, sello('escrita_at')) : casilla('Comenté hoy', diaDe(c.comentada_at) === h, sello('comentada_at')),
        aliado && c.mensaje ? copiar(c.mensaje) : null
      ])
    ]);
  }
  // Las de hoy: las ya comentadas hoy y, hasta completar la cantidad, las que llevan más tiempo sin comentar.
  function cuentasDeHoy(lista) {
    var h = hoy(), ya = lista.filter(function (c) { return diaDe(c.comentada_at) === h; });
    var resto = lista.filter(function (c) { return ya.indexOf(c) < 0; }).sort(function (a, b) {
      return (a.comentada_at || '') < (b.comentada_at || '') ? -1 : (a.comentada_at || '') > (b.comentada_at || '') ? 1 : a.dia - b.dia || a.orden - b.orden;
    });
    var ids = ya.concat(resto.slice(0, Math.max(0, P.cuentasPorDia - ya.length)));
    return lista.filter(function (c) { return ids.indexOf(c) >= 0; });
  }
  function paso3() {
    if (!cuentas.length) return [el('p', { class: 'pl-vacio', text: 'La lista de cuentas aún no está cargada. Pídela en el chat del proyecto.' })];
    var seguir = cuentas.filter(function (c) { return c.objetivo !== 'colaborar'; }), aliados = cuentas.filter(function (c) { return c.objetivo === 'colaborar'; });
    var deHoy = cuentasDeHoy(seguir), otras = seguir.filter(function (c) { return deHoy.indexOf(c) < 0; });
    var hoyVan = deHoy.filter(function (c) { return diaDe(c.comentada_at) === hoy(); }).length;
    return [
      el('section', { class: 'pl-grupo' }, [
        el('h3', null, ['Las ' + deHoy.length + ' de hoy ', el('span', { class: 'pl-cuenta', text: hoyVan + ' de ' + deHoy.length })]),
        el('p', { class: 'muted', text: 'Síguelas y deja un comentario con un aporte tuyo. Seguir pocas por día evita que Instagram limite tu cuenta.' }),
        plegable('reglas', 'Cómo comentar bien', [el('ul', null, P.reglasComentar.map(function (t) { return el('li', { text: t }); }))]),
        el('ul', { class: 'pl-lista' }, deHoy.map(filaCuenta)),
        otras.length ? plegable('otras', 'Ver las otras ' + otras.length + ' cuentas', [el('ul', { class: 'pl-lista' }, otras.map(filaCuenta))]) : null
      ]),
      aliados.length ? el('section', { class: 'pl-grupo' }, [
        el('h3', null, ['Posibles aliados ', el('span', { class: 'pl-cuenta', text: aliados.filter(function (c) { return c.escrita_at; }).length + ' de ' + aliados.length + ' con propuesta' })]),
        el('p', { class: 'muted', text: 'Primero síguelos y comenta en una publicación. Unos días después, envíales la propuesta: copia el mensaje, abre su perfil y mándalo por mensaje directo. Con dos por mes basta.' }),
        el('ul', { class: 'pl-lista' }, aliados.map(filaCuenta))
      ]) : null
    ];
  }

  // ---------- Metas ----------
  function pintarMetas() {
    var cont = $('plan-metas'), metas = R.metasDe(datos, P), confirmada = !!datos.config.metas_seguidores;
    cont.textContent = '';
    async function guardar(lista) {
      var r = await db.from('marketing_config').update({ metas_seguidores: lista }).eq('id', 1).select().single();
      if (r.error) { falla(r.error); return; }
      datos.config.metas_seguidores = r.data.metas_seguidores;
      editandoMetas = false;
      aviso('Metas guardadas.', 'ok');
      pintar();
    }
    if (!editandoMetas) {
      cont.appendChild(el('div', { class: 'pl-acciones' }, [
        confirmada ? null : boton('Aceptar estas metas', 'btn btn-sm', function () { guardar(metas); }),
        boton(confirmada ? 'Cambiar mis metas' : 'Prefiero otras', 'btn-link', function () { editandoMetas = true; pintarMetas(); }),
        el('span', { class: 'muted', text: metas.map(function (m) { return m.meta + ' al ' + R.dia(m.fecha); }).join(', ') + '.' })
      ]));
      return;
    }
    var form = el('form', { class: 'pl-form', novalidate: '' }, metas.map(function (m, i) {
      return el('label', null, ['Al ' + R.dia(m.fecha), el('input', { type: 'number', min: '1', step: '1', name: 'm' + i, value: String(m.meta) })]);
    }).concat([el('button', { type: 'submit', class: 'btn btn-sm', text: 'Guardar metas' }), boton('Cancelar', 'btn-link', function () { editandoMetas = false; pintarMetas(); })]));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var nuevas = metas.map(function (m, i) { return { fecha: m.fecha, meta: Number(form['m' + i].value) }; });
      if (nuevas.some(function (m, i) { return !Number.isInteger(m.meta) || m.meta < 1 || (i && m.meta <= nuevas[i - 1].meta); })) { aviso('Cada meta debe ser un número mayor que la anterior.', 'error'); return; }
      guardar(nuevas);
    });
    cont.appendChild(form);
  }

  // ---------- Dibujar ----------
  // Lo que se está escribiendo no se pierde al volver a dibujar.
  var CAMPOS = ['con-nombre', 'con-tel', 'con-grupo', 'con-lista', 'lista-grupo'];
  function pintarTablero() {
    R.pintar($('plan-resultados'), datos, P, { motivo: motivo, leyendo: leyendo, detalle: false });
  }
  function pintarHoy() {
    var cont = $('hoy-plan'), r = R.calcular(datos.lecturas, datos.config, R.metasDe(datos, P), hoy());
    cont.hidden = false;
    cont.textContent = '';
    cont.appendChild(el('div', null, [
      el('strong', { text: !habil(hoy()) ? 'Hoy descansas de las actividades' : hechasHoy() === P.diarias.length ? 'Terminaste las actividades de hoy' : 'Tu plan de hoy: ' + hechasHoy() + ' de ' + P.diarias.length + ' actividades hechas' }),
      el('p', { text: (r.actual == null ? 'Aún no hay dato de seguidores.' : r.actual + ' seguidores' + (r.hoy == null ? '' : ', ' + signoHoy(r.hoy)) + '.') + (r.meta ? ' Te faltan ' + r.meta.falta + ' para la meta.' : '') })
    ]));
    cont.appendChild(el('a', { class: 'btn btn-sm', href: '#/plan', text: 'Ver mi plan' }));
  }
  function signoHoy(n) { return n === 0 ? 'sin cambios hoy' : R.signo(n) + ' hoy'; }
  function pintar() {
    if (!datos) return;
    var foco = document.activeElement && document.activeElement.id, escrito = {};
    CAMPOS.forEach(function (id) { if ($(id)) escrito[id] = $(id).value; });
    pintarTablero();
    if (!editandoMetas) pintarMetas();
    var resumen = [
      hechasHoy() + ' de ' + P.diarias.length + ' hechas hoy',
      P.anuncios.condiciones.every(function (t) { return hecha(t, 'unicas'); }) ? 'Listo para partir' : 'Todavía no',
      cuentas.length ? cuentas.filter(function (c) { return c.seguida_at; }).length + ' de ' + cuentas.length + ' seguidas' : 'Por cargar'
    ];
    var nav = $('plan-pasos');
    nav.textContent = '';
    PASOS.forEach(function (t, i) {
      var b = boton('', '', function () { pasoActual = i + 1; aviso(''); pintar(); $('plan-pasos').children[i].focus(); });
      b.setAttribute('aria-pressed', String(pasoActual === i + 1));
      b.append(el('span', { class: 'paso-n', text: String(i + 1) }), el('span', null, [el('strong', { text: t }), el('small', { text: resumen[i] })]));
      nav.appendChild(b);
    });
    var cont = $('plan-contenido');
    cont.textContent = '';
    [paso1, paso2, paso3][pasoActual - 1]().forEach(function (n) { if (n) cont.appendChild(n); });
    CAMPOS.forEach(function (id) { if ($(id) && id in escrito) $(id).value = escrito[id]; });
    if (foco && CAMPOS.indexOf(foco) >= 0 && $(foco)) $(foco).focus({ preventScroll: true });
    pintarHoy();
  }

  // ---------- Inicio (lo llama marketing.js) ----------
  window.PlanMarketing = {
    piezas: function (lista) { piezas = lista; pintar(); },
    iniciar: async function (base, sesion) {
      db = base; token = sesion;
      try {
        var rs = await Promise.all([
          R.cargar(db, P),
          db.from('marketing_plan_hechos').select('tarea,periodo').order('hecho_at', { ascending: false }).limit(1000),
          db.from('marketing_contactos').select('*').order('created_at').limit(1000),
          db.from('marketing_cuentas').select('*').order('dia').order('orden')
        ]);
        rs.slice(1).forEach(function (r) { if (r.error) throw r.error; });
        rs[1].data.forEach(function (h) { hechos[h.tarea + '|' + h.periodo] = true; });
        contactos = rs[2].data;
        cuentas = rs[3].data;
        datos = rs[0];
      } catch (e) {
        aviso('No se pudo cargar el plan. Recarga la página. ' + (e.message || ''), 'error');
        return;
      }
      leyendo = true;
      pintar();
      motivo = await R.leerAhora(token, datos);
      leyendo = false;
      pintar();
    }
  };
})();
