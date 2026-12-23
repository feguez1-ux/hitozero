// Marketing (hitozero.cl/panel/marketing.html). Las reglas de los expertos están en marketing-equipo.js.
// Revisa, edita y aprueba las piezas que prepara Claude (tabla marketing_piezas), las muestra en
// un calendario y permite editar las skills y metas que sigue el agente.
// Las piezas aprobadas las publica api/publicar.js en su fecha y hora, si el interruptor está encendido.
// Esta página no publica directamente ni gasta en anuncios.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TIPOS = { publicacion: 'Publicación', reel: 'Reel', historia: 'Historia', campana: 'Campaña', plan: 'Plan' };
  var USOS = ['publicacion', 'reel', 'campana', 'plan']; // tipos que usan skills
  var ESTADOS = { borrador: 'Por revisar', aprobada: 'Aprobada', publicada: 'Publicada', descartada: 'Descartada' };
  var FILTROS = [['borrador', 'Por revisar'], ['aprobada', 'Aprobadas'], ['publicada', 'Publicadas'], ['descartada', 'Descartadas'], ['', 'Todas']];
  var VACIOS = {
    borrador: 'No hay piezas por revisar. Pídele nuevas a Claude en tu proyecto Hitozero, o crea una con “+ Nueva pieza”.',
    aprobada: 'Aún no has aprobado piezas.',
    publicada: 'Aún no hay piezas marcadas como publicadas.',
    descartada: 'No hay piezas descartadas.',
    '': 'Aún no hay piezas.'
  };

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var piezas = [], skills = [], filtro = 'borrador', actual = null, skillActual = null, mes = null;
  var automatica = false; // interruptor de publicación automática
  // Las fechas son días sin hora (YYYY-MM-DD): se manejan en UTC para que no se corran.
  var fmtDia = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  var fmtMes = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', month: 'long', year: 'numeric' });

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
  function mensaje(id, t, tipo) { var m = $(id); m.textContent = t || ''; m.className = 'msg' + (tipo ? ' ' + tipo : ''); }
  // El navegador no alcanzó a hablar con la base (internet, VPN, antivirus o extensión): no hay respuesta que leer.
  function sinConexion(e) { return !e.code && /failed to fetch|networkerror|load failed|fetch failed/i.test(e.message || ''); }
  function textoError(e) {
    if (sinConexion(e)) return 'No hubo conexión con la base de datos. Revisa tu internet y vuelve a intentarlo.';
    if (e.code === '42501' || e.status === 401 || e.status === 403) return 'Tu sesión no tiene permiso. Vuelve a ingresar.';
    if (e.code === '23514') return 'Hay un dato fuera de rango o demasiado largo.';
    if (e.code === 'PGRST116') return 'Ya no existe. Recarga la página.';
    return 'No se pudo completar: ' + (e.message || e);
  }
  // Repite una operación si se cortó la conexión. Solo para cambios que se pueden repetir sin duplicar.
  async function conReintento(operacion, alReintentar) {
    var r = await operacion();
    for (var i = 0; i < 2 && r.error && sinConexion(r.error); i++) {
      alReintentar();
      await new Promise(function (listo) { setTimeout(listo, i ? 3000 : 1000); });
      r = await operacion();
    }
    return r;
  }
  // Respaldo en este navegador de lo escrito y aún no guardado.
  var respaldo = {
    leer: function (k) { try { return JSON.parse(localStorage.getItem('hz_mkt_' + k)); } catch (e) { return null; } },
    guardar: function (k, v) { try { localStorage.setItem('hz_mkt_' + k, JSON.stringify(v)); } catch (e) {} },
    borrar: function (k) { try { localStorage.removeItem('hz_mkt_' + k); } catch (e) {} }
  };
  function hoy() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date()); }
  // Día y hora de Chile como texto comparable: "2026-12-28 09:00".
  function ahoraChile() { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' }).format(new Date()); }
  function esPublicable(p) { return ['publicacion', 'reel', 'historia'].indexOf(p.tipo) >= 0; }
  function hora(p) { return (p.hora || '09:00').slice(0, 5); }
  function dia(f) { return fmtDia.format(new Date(f + 'T00:00:00Z')); }
  function iso(d) { return d.toISOString().slice(0, 10); }

  function confirmar(texto, boton) {
    return new Promise(function (listo) {
      var d = $('dlg-confirmar');
      $('confirmar-texto').textContent = texto;
      $('confirmar-ok').textContent = boton;
      d.returnValue = '';
      d.addEventListener('close', function () { listo(d.returnValue === 'ok'); }, { once: true });
      d.showModal();
    });
  }

  // Formato mínimo y seguro (sin HTML): ## títulos, - viñetas y **negrita**.
  function enLinea(nodo, t) {
    t.split(/\*\*(.+?)\*\*/).forEach(function (p, i) {
      if (p) nodo.appendChild(i % 2 ? el('strong', { text: p }) : document.createTextNode(p));
    });
    return nodo;
  }
  function pintarProsa(cont, t) {
    cont.textContent = '';
    var lista = null;
    String(t || '').split('\n').forEach(function (linea) {
      var l = linea.trim(), m;
      if ((m = l.match(/^[-*]\s+(.*)$/))) {
        if (!lista) cont.appendChild(lista = el('ul'));
        lista.appendChild(enLinea(el('li'), m[1]));
        return;
      }
      lista = null;
      if (!l) return;
      if ((m = l.match(/^#{1,6}\s+(.*)$/))) cont.appendChild(enLinea(el('h3'), m[1]));
      else cont.appendChild(enLinea(el('p'), l));
    });
  }

  // ---------- Vistas ----------
  var VISTAS = ['hoy', 'plan', 'piezas', 'calendario', 'equipo', 'skills'];
  function enrutar() {
    var v = location.hash.replace('#/', '');
    if (VISTAS.indexOf(v) < 0) v = 'hoy';
    VISTAS.forEach(function (x) { $('v-' + x).hidden = x !== v; });
    document.querySelectorAll('.pestanas a').forEach(function (a) {
      var si = a.dataset.vista === v;
      a.classList.toggle('activo', si);
      if (si) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', enrutar);

  // ---------- Hoy ----------
  var Equipo = window.EquipoMarketing;
  function momento(p) { return p.fecha + ' ' + hora(p); }
  function portadaDe(p) { return p.portada || (p.medios[0] && p.medios[0].tipo === 'imagen' && p.medios[0].url) || ''; }
  function pintarHoy() {
    var ahora = ahoraChile(), dHoy = hoy();
    var vivas = piezas.filter(function (p) { return esPublicable(p) && p.fecha && p.estado !== 'descartada'; }).sort(function (a, b) { return momento(a) < momento(b) ? -1 : 1; });
    var deHoy = vivas.filter(function (p) { return p.fecha === dHoy; });
    var futuras = vivas.filter(function (p) { return p.fecha > dHoy && p.estado !== 'publicada'; });
    var caja = $('hoy-sale');
    caja.textContent = '';
    if (!deHoy.length) caja.appendChild(el('p', { class: 'hoy-nada', text: 'Hoy no hay nada programado.' + (futuras[0] ? ' Lo próximo es el ' + dia(futuras[0].fecha) + '.' : '') }));
    // Primero lo que falta por salir hoy; lo ya publicado queda después.
    deHoy.sort(function (a, b) { return (a.estado === 'publicada') - (b.estado === 'publicada'); }).forEach(function (p) {
      var salida = textoSalida(p), src = portadaDe(p);
      var ver = el('button', { type: 'button', class: 'btn btn-sm', text: p.estado === 'borrador' && !p.comentario ? 'Revisar y aprobar' : 'Ver completa' });
      ver.addEventListener('click', function () { abrir(p); });
      caja.appendChild(el('article', { class: 'hoy-pieza' }, [
        src ? el('img', { src: src, alt: '' }) : el('span', { class: 'pieza-diseno sin-diseno', text: 'Falta el diseño' }),
        el('div', null, [
          el('p', { class: 'hoy-cuando' }, ['Hoy, ' + hora(p) + ' · ' + TIPOS[p.tipo] + ' ', badgeDe(p)]),
          el('h2', { text: p.titulo }),
          p.objetivo ? el('p', { text: 'Objetivo: ' + p.objetivo }) : null,
          salida[0] ? el('p', { class: 'hoy-salida', text: salida[0] }) : null,
          el('div', { class: 'acciones' }, [ver, p.ig_link ? el('a', { href: p.ig_link, target: '_blank', rel: 'noopener', text: 'Ver en Instagram' }) : null])
        ])
      ]));
    });

    var lista = $('ger-lista'), prioridades = Equipo.prioridades(piezas, ahora, automatica);
    lista.textContent = '';
    if (!prioridades.length) lista.appendChild(el('li', null, [el('p', { text: 'Todo en orden. No hay nada urgente que decidir.' })]));
    prioridades.forEach(function (g) {
      var n = g.piezas.length, primera = g.piezas[0];
      var boton = el('button', { type: 'button', class: 'btn-link', text: primera ? 'Abrir “' + corto(primera.titulo) + '”' : g.regla === 'apagada' ? 'Ir a encenderla' : 'Ver publicaciones' });
      boton.addEventListener('click', function () { if (primera) abrir(primera); else location.hash = g.regla === 'apagada' ? '#/skills' : '#/piezas'; });
      lista.appendChild(el('li', null, [
        el('div', null, [
          el('strong', { text: g.titulo + (n > 1 ? ' (' + n + ')' : '') }),
          el('p', { text: n > 1 ? g.piezas.map(function (p) { return p.titulo + (g.regla === 'proxima' ? ', ' + dia(p.fecha) + ' ' + hora(p) : ''); }).join('. ') + '.' : (primera ? primera.titulo + (/[?!.]$/.test(primera.titulo) ? ' ' : '. ') : '') + g.nota }),
          g.experto === 'Gerencia' ? null : el('p', { class: 'muted', text: 'Lo pide ' + g.experto })
        ]), boton]));
    });

    var viene = $('hoy-viene');
    viene.textContent = '';
    futuras.slice(0, 4).forEach(function (p) { viene.appendChild(tarjeta(p)); });
    if (!futuras.length) viene.appendChild(el('p', { class: 'vacio-caja', text: 'No hay publicaciones programadas. Pídele nuevas a Claude en tu proyecto Hitozero.' }));
  }
  function corto(t) { return t.length > 34 ? t.slice(0, 32).trim() + '…' : t; }

  // ---------- El equipo ----------
  function pintarEquipo() {
    var ahora = ahoraChile(), cont = $('equipo-lista');
    var todas = Equipo.revisarPlan(piezas, ahora, automatica).map(function (n) { return { n: n }; });
    piezas.forEach(function (p) { Equipo.revisar(p, ahora).forEach(function (n) { todas.push({ n: n, p: p }); }); });
    cont.textContent = '';
    Equipo.EXPERTOS.forEach(function (x) {
      var suyas = todas.filter(function (t) { return t.n.experto === x.nombre; });
      var ul = el('ul', { class: 'notas' });
      suyas.forEach(function (t) {
        var li = el('li', null, [el('span', { text: t.n.nota })]);
        if (t.p) {
          var b = el('button', { type: 'button', class: 'btn-link', text: corto(t.p.titulo) });
          b.addEventListener('click', function () { abrir(t.p); });
          li.appendChild(b);
        }
        ul.appendChild(li);
      });
      cont.appendChild(el('section', { class: 'experto' }, [
        el('div', null, [el('h2', { text: x.nombre }), el('p', { class: 'muted', text: x.hace })]),
        el('div', null, [
          suyas.length ? ul : el('p', { text: x.nombre === 'Anuncios' ? 'Todavía no recomienda pagar.' : 'Sin observaciones.' }),
          el('details', null, [el('summary', { text: 'Qué revisa el panel' }), el('ul', null, x.revisa.map(function (r) { return el('li', { text: r }); }))])
        ])
      ]));
    });
  }

  // ---------- Piezas ----------
  function ordenar() {
    piezas.sort(function (a, b) {
      if (a.fecha !== b.fecha) return !a.fecha ? 1 : !b.fecha ? -1 : a.fecha < b.fecha ? -1 : 1;
      return a.created_at < b.created_at ? 1 : -1;
    });
  }
  function pintarPiezas() {
    var tipo = $('filtro-tipo').value;
    var delTipo = piezas.filter(function (p) { return !tipo || p.tipo === tipo; });
    var chips = $('chips');
    chips.textContent = '';
    FILTROS.forEach(function (f) {
      var n = delTipo.filter(function (p) { return !f[0] || p.estado === f[0]; }).length;
      var b = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(filtro === f[0]), text: f[1] + ' (' + n + ')' });
      b.addEventListener('click', function () { filtro = f[0]; pintarPiezas(); });
      chips.appendChild(b);
    });
    var cont = $('piezas');
    cont.textContent = '';
    var lista = delTipo.filter(function (p) { return !filtro || p.estado === filtro; });
    if (!lista.length) { cont.appendChild(el('p', { class: 'vacio-caja', text: VACIOS[filtro] })); return; }
    // Primero lo que sale en Instagram (con su diseño). Aparte, las guías: son solo texto y no se publican.
    [['Para Instagram', lista.filter(esPublicable)], ['Guías y campañas: son planes de trabajo, no se publican', lista.filter(function (p) { return !esPublicable(p); })]].forEach(function (g) {
      if (!g[1].length) return;
      cont.appendChild(el('h2', { class: 'grupo', text: g[0] }));
      g[1].forEach(function (p) { cont.appendChild(tarjeta(p)); });
    });
  }
  function tarjeta(p) {
    var mini = portadaDe(p), notas = Equipo.revisar(p, ahoraChile()).filter(function (n) { return n.experto !== 'Gerencia'; }).length;
    var cuantas = p.medios[0] && p.medios[0].tipo === 'video' ? '▶ Video' : p.medios.length > 1 ? p.medios.length + (p.tipo === 'historia' ? ' historias' : ' láminas') : '';
    var b = el('button', { type: 'button', class: 'pieza' }, [
      mini ? el('span', { class: 'pieza-diseno' }, [el('img', { src: mini, alt: '', loading: 'lazy' }), cuantas ? el('span', { class: 'pieza-cuantas', text: cuantas }) : null])
        : esPublicable(p) ? el('span', { class: 'pieza-diseno sin-diseno', text: 'Falta el diseño' }) : null,
      el('span', { class: 'pieza-fila' }, [el('span', { class: 'muted', text: TIPOS[p.tipo] + (p.formato ? ' · ' + p.formato : '') }), badgeDe(p)]),
      el('strong', { text: p.titulo }),
      esPublicable(p) ? null : el('span', { class: 'pieza-resumen', text: p.objetivo }),
      el('span', { class: 'pieza-fila muted' }, [el('span', { text: p.fecha ? dia(p.fecha) + (esPublicable(p) ? ', ' + hora(p) : '') : 'Sin fecha' }), p.ig_estado === 'error' ? el('span', { class: 'falla', text: 'No se publicó' }) : p.estado === 'borrador' || p.estado === 'aprobada' ? el('span', { text: 'Paso ' + paso(p) + ' de 3' + (notas ? ' · ' + (notas === 1 ? '1 sugerencia' : notas + ' sugerencias') : '') }) : null])
    ]);
    b.addEventListener('click', function () { abrir(p); });
    return b;
  }

  // ---------- Calendario ----------
  function pintarCalendario() {
    if (!mes) mes = hoy().slice(0, 7);
    var primero = new Date(mes + '-01T00:00:00Z'), hoyIso = hoy();
    $('cal-titulo').textContent = fmtMes.format(primero);
    var cont = $('calendario');
    cont.textContent = '';
    ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].forEach(function (d) { cont.appendChild(el('div', { class: 'cal-dia-nombre', text: d })); });
    var d = new Date(primero);
    d.setUTCDate(1 - (d.getUTCDay() + 6) % 7);
    var delMes = 0;
    do {
      for (var i = 0; i < 7; i++) {
        var f = iso(d), dentro = f.slice(0, 7) === mes;
        var items = dentro ? piezas.filter(function (p) { return p.fecha === f && p.estado !== 'descartada'; }) : [];
        delMes += items.length;
        var celda = el('div', { class: 'cal-dia' + (dentro ? '' : ' fuera') + (f === hoyIso ? ' hoy' : '') + (items.length ? '' : ' sin-piezas') },
          [el('span', { class: 'cal-num', text: String(d.getUTCDate()) }), el('span', { class: 'cal-movil', text: dia(f) })]);
        items.forEach(function (p) {
          var b = el('button', { type: 'button', class: 'cal-item m-' + p.estado, title: TIPOS[p.tipo] + ' · ' + ESTADOS[p.estado], text: TIPOS[p.tipo] + ': ' + p.titulo });
          b.addEventListener('click', function () { abrir(p); });
          celda.appendChild(b);
        });
        cont.appendChild(celda);
        d.setUTCDate(d.getUTCDate() + 1);
      }
    } while (iso(d).slice(0, 7) === mes);
    var sinFecha = piezas.filter(function (p) { return !p.fecha && p.estado !== 'descartada' && p.tipo !== 'plan'; }).length;
    $('cal-nota').textContent = (delMes ? 'Amarillo: por revisar. Azul: aprobada. Verde: publicada.' : 'No hay piezas con fecha en este mes.') +
      (sinFecha ? ' Sin fecha asignada: ' + sinFecha + '.' : '');
  }
  function moverMes(n) {
    var d = new Date(mes + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + n);
    mes = iso(d).slice(0, 7);
    pintarCalendario();
  }
  $('cal-antes').addEventListener('click', function () { moverMes(-1); });
  $('cal-despues').addEventListener('click', function () { moverMes(1); });
  $('cal-hoy').addEventListener('click', function () { mes = hoy().slice(0, 7); pintarCalendario(); });

  function repintar() { ordenar(); pintarHoy(); pintarPiezas(); pintarCalendario(); pintarEquipo(); window.PlanMarketing.piezas(piezas); }

  // ---------- Detalle ----------
  // Un pedido de cambio pendiente: el comentario se borra cuando el cambio ya está hecho.
  function listo(p) { return p.estado === 'borrador' && !p.comentario ? Equipo.separar(p.desarrollo).cambio : null; }
  // En qué paso está: 1 solicita cambios, 2 revisa el cambio, 3 acepta y publica.
  function paso(p) { return p.estado === 'aprobada' ? 3 : pedido(p) || listo(p) ? 2 : 1; }
  function badgeDe(p) { return el('span', { class: 'badge m-' + p.estado, text: p.estado !== 'borrador' ? ESTADOS[p.estado] : pedido(p) ? 'Cambio pedido' : listo(p) ? 'Cambio listo' : ESTADOS.borrador }); }
  function pedido(p) { return !!p.comentario && (p.estado === 'borrador' || p.estado === 'aprobada'); }
  // Explica en una frase si la pieza saldrá sola y cuándo.
  function textoSalida(p) {
    if (!esPublicable(p)) return ['', ''];
    if (p.estado === 'publicada') return [p.ig_link ? 'Publicada en Instagram.' : '', 'ok'];
    if (p.estado === 'descartada') return ['', ''];
    if (p.ig_estado === 'error') return ['No se publicó: ' + p.ig_error, 'falla'];
    if (p.ig_estado === 'enviando' || p.ig_estado === 'preparando') return ['Se está publicando en Instagram.', 'ok'];
    if (p.estado === 'borrador' && pedido(p)) return ['Pediste un cambio. No saldrá hasta que esté hecho y lo aceptes.', ''];
    if (p.ig_estado === 'manual') return ['Esta la publicas tú a mano.', ''];
    var falta = !p.medios.length ? (p.tipo === 'reel' ? 'Falta el video. Súbelo con “Editar”.' : 'Faltan las imágenes.') : !p.fecha ? 'Falta la fecha.' : '';
    if (falta) return [falta + ' Hasta entonces no saldrá sola.', 'falla'];
    if (!automatica) return ['La publicación automática está apagada: esta pieza no saldrá sola.', ''];
    var cuando = dia(p.fecha) + ' a las ' + hora(p);
    var paso = p.fecha + ' ' + hora(p) <= ahoraChile();
    if (p.estado === 'borrador') return [paso ? 'Su hora ya pasó. Elige otra en el paso 3.' : 'Si la aceptas, saldrá sola el ' + cuando + '.', paso ? 'falla' : ''];
    return paso ? ['Su hora era el ' + cuando + '. Si no aparece en unos minutos, cambia la fecha o publícala a mano.', 'falla'] : pedido(p) ? ['Tiene un cambio pedido, pero sigue aprobada: saldrá tal como está el ' + cuando + '. Presiona “Quitar la aprobación” para detenerla.', 'falla'] : ['Saldrá sola el ' + cuando + '.', 'ok'];
  }
  // Vista previa: la pieza como saldrá en Instagram. "vistas" guarda qué láminas ya se mostraron,
  // porque solo se puede aprobar después de verlas todas (o de reproducir el video).
  var vistas = {}, lamina = 0;
  function claveMedios(p) { return p.id + JSON.stringify(p.medios); }
  function faltanPorVer(p) {
    var v = vistas[claveMedios(p)] || {};
    return p.medios.filter(function (m, i) { return !v[i]; }).length;
  }
  function vista(p, i) {
    var k = claveMedios(p);
    (vistas[k] = vistas[k] || {})[i] = true;
    if (actual === p) pintarAprobar();
  }
  function pintarMedios(p) {
    lamina = 0;
    $('pieza-ig').hidden = !esPublicable(p);
    if (esPublicable(p)) pintarLamina();
  }
  function pintarLamina() {
    var p = actual, i = lamina, m = p.medios[i], n = p.medios.length, vertical = p.tipo !== 'publicacion', nodo;
    var cont = $('ig-medio');
    cont.textContent = '';
    cont.className = 'ig-medio' + (vertical ? ' vertical' : '');
    if (!m) nodo = p.portada ? el('img', { src: p.portada, alt: 'Portada' }) : el('p', { text: 'Esta pieza aún no tiene diseño.' });
    else if (m.tipo === 'video') {
      nodo = el('video', Object.assign({ src: m.url, controls: '', playsinline: '', preload: 'metadata' }, p.portada ? { poster: p.portada } : {}));
      nodo.addEventListener('playing', function () { vista(p, i); });
    } else {
      nodo = el('img', { alt: m.alt || 'Lámina ' + (i + 1) + ' de ' + n });
      nodo.addEventListener('load', function () { vista(p, i); });
      nodo.src = m.url;
    }
    nodo.addEventListener('error', function () { cont.textContent = ''; cont.appendChild(el('p', { text: 'No se pudo cargar el diseño. Revisa tu internet y vuelve a abrir la pieza.' })); });
    cont.appendChild(nodo);
    $('ig-antes').hidden = i === 0;
    $('ig-despues').hidden = i >= n - 1;
    $('ig-cuenta').hidden = n < 2;
    $('ig-cuenta').textContent = (i + 1) + '/' + n;
    var puntos = $('ig-puntos');
    puntos.textContent = '';
    if (n > 1) p.medios.forEach(function (x, j) { puntos.appendChild(el('i', { class: j === i ? 'activo' : '' })); });
  }
  function moverLamina(d) {
    var n = actual.medios.length;
    if (lamina + d < 0 || lamina + d >= n) return;
    lamina += d;
    pintarLamina();
  }
  $('ig-antes').addEventListener('click', function () { moverLamina(-1); });
  $('ig-despues').addEventListener('click', function () { moverLamina(1); });
  $('pieza-ig').addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') moverLamina(-1); if (e.key === 'ArrowRight') moverLamina(1); });
  var toqueX = null;
  $('ig-medio').addEventListener('touchstart', function (e) { toqueX = e.touches[0].clientX; }, { passive: true });
  $('ig-medio').addEventListener('touchend', function (e) {
    var d = e.changedTouches[0].clientX - toqueX;
    if (Math.abs(d) > 45) moverLamina(d < 0 ? 1 : -1);
  });
  // El botón final se activa cuando ya se vio el diseño completo y no queda un cambio pedido o a medio escribir.
  function pintarAprobar() {
    if (!actual || !actual.id) return;
    var b = $('btn-aprobar'), nota = $('pieza-porver'), falta = '', n;
    if (actual.estado === 'borrador') {
      if ($('pieza-comentario').value.trim()) falta = actual.comentario ? 'Podrás aceptarla cuando el cambio esté hecho. Si ya no lo quieres, presiona “Quitar el pedido” en el paso 1.' : 'Escribiste un cambio en el paso 1. Presiona “Pedir cambios”, o borra el texto para aceptar.';
      else if (esPublicable(actual)) {
        n = faltanPorVer(actual);
        if (!actual.medios.length) falta = 'No se puede aceptar todavía: falta el diseño.';
        else if (n) falta = actual.medios[0].tipo === 'video' ? 'Reproduce el video para poder aceptar.' : n === 1 ? 'Te falta ver 1 lámina para poder aceptar.' : 'Te faltan ' + n + ' láminas por ver para poder aceptar.';
      }
    }
    b.disabled = !!falta;
    nota.textContent = falta;
    nota.hidden = !falta;
  }
  var formPieza = $('form-pieza');
  function abrir(p) {
    actual = p;
    mensaje('pieza-msg', '');
    pintarDetalle();
    var pendiente = respaldo.leer('comentario_' + p.id);
    if (pendiente != null && pendiente !== p.comentario) {
      $('pieza-comentario').value = pendiente;
      mensaje('pieza-msg', 'Recuperamos un cambio que no alcanzaste a pedir. Presiona “Pedir cambios” para enviarlo.');
      pintarAprobar();
    }
    if (!$('dlg-pieza').open) $('dlg-pieza').showModal();
    $('dlg-pieza').scrollTop = 0;
  }
  // Sugerencias de los expertos en esta pieza. "Agregar al pedido" las suma al cambio que lee Claude.
  function pintarNotas(p) {
    var notas = Equipo.revisar(p, ahoraChile()).filter(function (n) { return n.experto !== 'Gerencia'; });
    var ul = $('pieza-notas');
    ul.textContent = '';
    $('pieza-equipo').hidden = !notas.length;
    notas.forEach(function (n) {
      var b = el('button', { type: 'button', class: 'btn-link', text: 'Agregar al pedido' });
      b.hidden = !sePuedePedir(p);
      b.addEventListener('click', function () {
        var c = $('pieza-comentario'), linea = n.experto + ': ' + n.nota;
        if (c.value.indexOf(linea) < 0) c.value = (c.value.trim() ? c.value.trim() + '\n' : '') + linea;
        respaldo.guardar('comentario_' + p.id, c.value);
        b.textContent = 'Agregado';
        b.disabled = true;
        mensaje('pieza-msg', 'Quedó escrito en el paso 1. Presiona “Pedir cambios” para enviarlo.');
        pintarAprobar();
      });
      ul.appendChild(el('li', null, [el('span', null, [el('strong', { text: n.experto + ': ' }), n.nota]), b]));
    });
  }
  // Se puede pedir un cambio mientras la pieza no haya salido ni esté saliendo.
  function sePuedePedir(p) { return (p.estado === 'borrador' || p.estado === 'aprobada') && ['preparando', 'enviando'].indexOf(p.ig_estado) < 0; }
  // Opciones del paso 1: al tocarlas se escribe el comienzo del pedido y queda por detallar.
  var OPCIONES = [
    ['Cambiar color', 'Di qué color quieres y en qué parte. Ej.: “fondo blanco y título azul”.'],
    ['Cambiar texto', 'Escribe qué dice hoy y qué debe decir.'],
    ['Agregar', 'Di qué quieres sumar y dónde. Ej.: “el logo más grande, arriba”.'],
    ['Eliminar', 'Di qué quieres sacar.'],
    ['Cambiar imagen', 'Describe la imagen que quieres. Si ya la tienes, súbela tú con “Editar”.'],
    ['Cambiar fecha', '']
  ];
  // Anota también la lámina o el segundo del video que se está mirando.
  function dondeEstoy() {
    var v = $('ig-medio').querySelector('video');
    if (v) return v.currentTime >= 1 ? 'Segundo ' + Math.floor(v.currentTime) : '';
    return actual.medios.length > 1 ? (actual.tipo === 'historia' ? 'Historia ' : 'Lámina ') + (lamina + 1) : '';
  }
  OPCIONES.forEach(function (o) {
    var b = el('button', { type: 'button', class: 'chip', text: o[0] });
    b.addEventListener('click', function () {
      if (o[0] === 'Cambiar fecha') { editar(); formPieza.fecha.focus(); return; }
      var c = $('pieza-comentario'), donde = dondeEstoy();
      var linea = (donde ? donde + ', ' + o[0].toLowerCase() : o[0]) + ': ';
      if (c.value.slice(-linea.length) !== linea) c.value = (c.value.trim() ? c.value.trim() + '\n' : '') + linea;
      $('cambio-ayuda').textContent = o[1];
      respaldo.guardar('comentario_' + actual.id, c.value);
      pintarAprobar();
      c.focus();
      c.setSelectionRange(c.value.length, c.value.length);
    });
    $('cambio-opciones').appendChild(b);
  });
  function figura(titulo, url, video) {
    return el('figure', null, [el('figcaption', { text: titulo }), video ? el('video', { src: url, controls: '', playsinline: '', preload: 'metadata' }) : el('img', { src: url, alt: titulo, loading: 'lazy' })]);
  }
  function pintarPasos(p) {
    var activa = p.estado === 'borrador' || p.estado === 'aprobada', en = paso(p), hecho = listo(p), saliendo = !sePuedePedir(p);
    var ol = $('pieza-pasos');
    ol.textContent = '';
    ol.hidden = !activa;
    ['Solicita los cambios', 'Revisa el cambio', 'Acepta y publica'].forEach(function (t, i) {
      var b = el('button', { type: 'button' }, [el('span', { class: 'paso-n', text: String(i + 1) }), el('span', { text: t })]);
      b.addEventListener('click', function () { if (!$('paso-' + (i + 1)).hidden) $('paso-' + (i + 1)).scrollIntoView({ block: 'start' }); });
      var li = el('li', { class: i + 1 < en || p.estado === 'aprobada' ? 'hecho' : i + 1 === en ? 'actual' : '' }, [b]);
      if (i + 1 === en) li.setAttribute('aria-current', 'step');
      ol.appendChild(li);
    });
    // Paso 1
    $('paso-1').hidden = !activa || saliendo;
    $('paso-1-guia').textContent = (p.medios.length > 1 ? 'Arriba, ve hasta la ' + (p.tipo === 'historia' ? 'historia' : 'lámina') + ' que quieres cambiar y toca una opción.' : 'Toca una opción y cuenta el detalle.') + (en === 1 ? ' Si te gusta como está, ve directo al paso 3.' : '');
    $('cambio-ayuda').textContent = '';
    $('cambio-tuyo').textContent = p.tipo === 'historia' ? 'La fecha y la hora las cambias tú, al instante:' : 'El texto que acompaña la publicación, la fecha y la hora los cambias tú, al instante:';
    $('btn-editar').textContent = p.tipo === 'historia' ? 'Editar fecha y hora' : 'Editar texto y fecha';
    $('pieza-comentario').value = p.comentario;
    $('pieza-comentario').readOnly = false;
    $('btn-quitar-pedido').hidden = !p.comentario;
    // Paso 2
    $('paso-2').hidden = !activa || p.estado === 'aprobada';
    $('paso-2-nada').hidden = en !== 1;
    $('pieza-pedido').hidden = !(p.estado === 'borrador' && pedido(p));
    $('cambio-listo').hidden = !hecho;
    $('listo-antes').textContent = '';
    if (hecho) {
      $('listo-pediste').textContent = hecho.pediste || 'Un cambio en esta pieza.';
      $('listo-cambiamos').textContent = hecho.cambiamos || 'Revisa el diseño arriba.';
      hecho.antes.forEach(function (a) {
        var ahora = p.medios[a.n - 1];
        if (!ahora || ahora.url === a.url) return;
        var cual = p.medios.length > 1 ? ', ' + (p.tipo === 'historia' ? 'historia ' : 'lámina ') + a.n : '';
        $('listo-antes').appendChild(el('div', { class: 'antes-ahora' }, [figura('Antes' + cual, a.url, /\.(mp4|mov)$/i.test(a.url)), figura('Ahora' + cual, ahora.url, ahora.tipo === 'video')]));
      });
    }
    // Paso 3
    var publica = esPublicable(p), manual = p.ig_estado === 'manual', sola = publica && !manual && automatica;
    var sinHora = publica && !manual && (!p.fecha || p.fecha + ' ' + hora(p) <= ahoraChile());
    $('paso-3').hidden = !activa || saliendo;
    $('paso-3-nombre').textContent = p.estado === 'aprobada' ? 'Aceptada' : publica ? 'Acepta y publica' : 'Acepta';
    $('paso-3-que').textContent = p.estado === 'aprobada' ? textoSalida(p)[0] || 'Ya la aceptaste.'
      : !publica ? 'Al aceptar queda aprobada. No se publica nada.'
      : manual ? 'Al aceptar queda aprobada, y la publicas tú a mano.'
      : sinHora ? (p.fecha ? 'Su hora ya pasó. ' : 'Todavía no tiene fecha. ') + 'Elige cuándo debe salir:'
      : sola ? 'Al aceptar se guarda la pieza y sale sola en Instagram el ' + dia(p.fecha) + ' a las ' + hora(p) + '. No sale antes.'
      : 'Al aceptar queda aprobada para el ' + dia(p.fecha) + ' a las ' + hora(p) + ', pero no saldrá sola: la publicación automática está apagada.';
    $('paso-fecha').hidden = !(sinHora && p.estado === 'borrador');
    $('nueva-fecha').min = hoy();
    $('nueva-fecha').value = '';
    $('nueva-hora').value = hora(p);
    $('btn-aprobar').hidden = p.estado !== 'borrador';
    $('btn-aprobar').textContent = sola ? 'Aceptar y publicar' : 'Aceptar';
    document.querySelectorAll('#pieza-lectura .paso button').forEach(function (b) { b.disabled = false; }); // quedaron bloqueados al guardar
    pintarAprobar();
  }
  // Trae la pieza de nuevo. Devuelve false si cambió mientras estaba abierta, para no aceptar algo que no se vio.
  async function vigente() {
    var antes = actual;
    mensaje('pieza-msg', 'Guardando…');
    bloquear(true);
    var r = await conReintento(function () { return db.from('marketing_piezas').select('*').eq('id', antes.id).single(); }, function () { mensaje('pieza-msg', 'Se cortó la conexión. Reintentando…'); });
    if (actual !== antes) return false;
    if (r.error) { bloquear(false); mensaje('pieza-msg', textoError(r.error) + ' No se guardó.', 'error'); return false; }
    if (r.data.updated_at === antes.updated_at) return true;
    piezas = piezas.map(function (x) { return x.id === antes.id ? r.data : x; });
    actual = r.data;
    repintar();
    pintarDetalle();
    $('dlg-pieza').scrollTop = 0;
    mensaje('pieza-msg', 'Esta pieza cambió mientras la mirabas. Ya tienes la versión nueva: revísala antes de aceptar.', 'error');
    return false;
  }
  async function aceptar() {
    var cambios = { estado: 'aprobada', comentario: '' };
    if (!$('paso-fecha').hidden) {
      cambios.fecha = $('nueva-fecha').value;
      cambios.hora = $('nueva-hora').value;
      if (!cambios.fecha || !cambios.hora) { mensaje('pieza-msg', 'Elige la fecha y la hora en que debe salir.', 'error'); return; }
      if (cambios.fecha + ' ' + cambios.hora <= ahoraChile()) { mensaje('pieza-msg', 'Esa hora ya pasó. Elige una más adelante.', 'error'); return; }
    }
    if (!(await vigente())) return;
    cambios.desarrollo = Equipo.sinCambio(actual.desarrollo);
    if (actual.ig_estado !== 'manual') Object.assign(cambios, LIMPIA);
    if (await guardar(cambios, 'Aceptada y guardada.')) mensaje('pieza-msg', 'Aceptada y guardada. ' + textoSalida(actual)[0], 'ok');
  }
  function pintarDetalle() {
    var p = actual;
    formPieza.hidden = true;
    $('pieza-lectura').hidden = false;
    $('pieza-tipo').textContent = TIPOS[p.tipo];
    $('pieza-estado').hidden = false;
    $('pieza-estado').textContent = badgeDe(p).textContent;
    $('pieza-estado').className = 'badge m-' + p.estado;
    $('pieza-titulo').textContent = p.titulo;
    $('pieza-meta').textContent = [p.fecha ? dia(p.fecha) + (esPublicable(p) ? ', ' + hora(p) : '') : 'Sin fecha', p.formato, p.pilar, p.objetivo].filter(Boolean).join(' · ');
    var salida = textoSalida(p);
    $('pieza-salida').textContent = salida[0];
    $('pieza-salida').className = 'aviso-salida ' + salida[1];
    $('pieza-salida').hidden = !salida[0];
    if (p.ig_link) $('pieza-salida').appendChild(el('a', { href: p.ig_link, target: '_blank', rel: 'noopener', text: ' Ver publicación' }));
    pintarMedios(p);
    pintarNotas(p);
    var detalle = Equipo.separar(p.desarrollo).resto;
    pintarProsa($('pieza-desarrollo'), detalle);
    $('pieza-texto-caja').hidden = !p.texto && (!esPublicable(p) || p.tipo === 'historia'); // las historias no llevan texto
    $('pieza-detalles').open = !esPublicable(p);
    $('pieza-detalles').hidden = !detalle;
    $('pieza-texto').textContent = p.texto;
    pintarPasos(p);

    var cont = $('pieza-acciones');
    cont.textContent = '';
    function boton(texto, clase, accion) {
      var b = el('button', { type: 'button', class: clase, text: texto });
      b.addEventListener('click', accion);
      cont.appendChild(b);
      return b;
    }
    var publicable = esPublicable(p);
    if (p.estado === 'aprobada' && p.ig_estado === 'error') boton('Reintentar ahora', 'btn btn-sm', reintentar);
    if (p.estado === 'aprobada' && publicable) boton('Ya la publiqué yo', 'btn-link', function () { cambiarEstado('publicada'); });
    if (p.estado !== 'borrador') boton(p.estado === 'aprobada' ? 'Quitar la aprobación' : 'Volver a “Por revisar”', 'btn-link', function () { cambiarEstado('borrador'); });
    if (!sePuedePedir(p)) boton('Editar', 'btn-link', editar);
    if (p.estado === 'borrador' || p.estado === 'aprobada') boton('Descartar', 'btn-link btn-peligro', function () { cambiarEstado('descartada'); });
    if (p.estado === 'descartada') boton('Eliminar', 'btn-link btn-peligro', eliminar);
  }
  $('pieza-comentario').addEventListener('input', function () { respaldo.guardar('comentario_' + actual.id, this.value); mensaje('pieza-msg', ''); pintarAprobar(); });
  $('btn-editar').addEventListener('click', editar);
  $('btn-aprobar').addEventListener('click', aceptar);
  $('btn-otro').addEventListener('click', function () { $('paso-1').scrollIntoView({ block: 'start' }); $('pieza-comentario').focus({ preventScroll: true }); });
  // Pedir un cambio siempre quita la aprobación, para que la pieza no salga sin él.
  $('btn-pedir').addEventListener('click', function () {
    var texto = $('pieza-comentario').value.trim();
    if (!texto) { mensaje('pieza-msg', 'Escribe primero qué quieres cambiar.', 'error'); $('pieza-comentario').focus(); return; }
    var vacia = texto.split('\n').filter(function (l) { return /^((Lámina|Historia|Segundo) \d+, )?(cambiar (color|texto|imagen)|agregar|eliminar):$/i.test(l.trim()); })[0];
    if (vacia) { mensaje('pieza-msg', 'Falta el detalle de “' + vacia.trim().slice(0, -1) + '”.', 'error'); $('pieza-comentario').focus(); return; }
    var cambios = { estado: 'borrador', comentario: texto };
    if (actual.ig_estado !== 'manual') Object.assign(cambios, LIMPIA);
    guardar(cambios, 'Tu pedido quedó registrado.', true);
  });
  $('btn-quitar-pedido').addEventListener('click', function () { guardar({ comentario: '' }, 'Pedido quitado.'); });
  $('btn-copiar-aviso').addEventListener('click', async function () {
    try { await navigator.clipboard.writeText($('aviso-chat').textContent); mensaje('pieza-msg', 'Copiado. Pégalo en el chat del proyecto.', 'ok'); }
    catch (e) { mensaje('pieza-msg', 'No se pudo copiar. Selecciona el texto y cópialo a mano.', 'error'); }
  });
  function bloquear(si) {
    $('pieza-comentario').readOnly = si;
    document.querySelectorAll('#pieza-acciones button, #pieza-lectura .paso button').forEach(function (b) { b.disabled = si; });
    if (!si) pintarAprobar();
  }
  // siNoSale: no guarda si la pieza ya empezó a publicarse mientras estaba abierta.
  async function guardar(cambios, aviso, siNoSale) {
    var id = actual.id;
    var enPantalla = function () { return actual && actual.id === id; };
    mensaje('pieza-msg', 'Guardando…');
    bloquear(true);
    var r = await conReintento(function () {
      var q = db.from('marketing_piezas').update(cambios).eq('id', id);
      if (siNoSale) q = q.neq('ig_estado', 'preparando').neq('ig_estado', 'enviando').neq('estado', 'publicada');
      return q.select().single();
    }, function () { if (enPantalla()) mensaje('pieza-msg', 'Se cortó la conexión. Reintentando…'); });
    if (r.error && siNoSale && r.error.code === 'PGRST116') {
      if (enPantalla()) { bloquear(false); mensaje('pieza-msg', 'Esta pieza ya se está publicando, así que el cambio no se pidió. Recarga la página para ver cómo quedó.', 'error'); }
      return false;
    }
    if (r.error) {
      if (enPantalla()) { bloquear(false); mensaje('pieza-msg', textoError(r.error) + ' No se guardó, pero lo que escribiste sigue aquí.', 'error'); }
      return false;
    }
    if ('comentario' in cambios) respaldo.borrar('comentario_' + id);
    piezas = piezas.map(function (x) { return x.id === id ? r.data : x; });
    repintar();
    if (enPantalla()) { actual = r.data; pintarDetalle(); mensaje('pieza-msg', aviso, 'ok'); }
    return true;
  }
  function cambiarEstado(estado) {
    // Conserva lo escrito en comentarios aunque no se haya guardado aparte.
    var cambios = { estado: estado, comentario: $('pieza-comentario').value.trim() };
    // Al volver a revisión se limpia el intento anterior, para que pueda salir de nuevo.
    if (estado === 'borrador' && ['manual', 'publicada'].indexOf(actual.ig_estado) < 0) Object.assign(cambios, LIMPIA);
    return guardar(cambios, 'Quedó como “' + ESTADOS[estado] + '”.');
  }
  var LIMPIA = { ig_estado: 'pendiente', ig_error: '', ig_intentos: 0, ig_contenedor: null, ig_turno: null };
  async function reintentar() {
    if (!(await confirmar('Revisa primero que “' + actual.titulo + '” no esté ya en @hitozero_ia. Si no está, se publicará en los próximos minutos.', 'Publicar'))) return;
    var t = ahoraChile().split(' ');
    guardar(Object.assign({ fecha: t[0], hora: t[1] }, LIMPIA), 'Se publicará en los próximos minutos.');
  }
  async function eliminar() {
    if (!(await confirmar('Se eliminará “' + actual.titulo + '”. No se puede deshacer.', 'Eliminar'))) return;
    var id = actual.id;
    var r = await db.from('marketing_piezas').delete().eq('id', id);
    if (r.error) { mensaje('pieza-msg', textoError(r.error), 'error'); return; }
    piezas = piezas.filter(function (x) { return x.id !== id; });
    $('dlg-pieza').close();
    repintar();
  }
  function claveForm() { return 'edicion_' + (actual.id || 'nueva'); }
  formPieza.addEventListener('input', function () { respaldo.guardar(claveForm(), Object.fromEntries(Array.from(new FormData(formPieza)).filter(function (x) { return typeof x[1] === 'string'; }))); });
  function pintarNotaArchivos() {
    var reel = formPieza.tipo.value === 'reel';
    $('archivos-titulo').textContent = (actual.medios || []).length ? 'Reemplazar ' + (reel ? 'el video' : 'las imágenes') : reel ? 'Subir el video' : 'Subir imágenes';
    formPieza.texto.closest('label').hidden = formPieza.tipo.value === 'historia'; // las historias no llevan texto
    $('archivos-nota').textContent = reel ? 'Un video vertical MP4 o MOV, de hasta 50 MB. Si quieres, agrega también una imagen de portada.' : 'Hasta 10 imágenes, en el orden de su nombre.';
  }
  formPieza.tipo.addEventListener('change', pintarNotaArchivos);

  // Instagram solo acepta JPEG de hasta 1440 px de ancho: se convierte aquí.
  async function aJpeg(archivo) {
    var img = await createImageBitmap(archivo);
    var escala = Math.min(1, 1440 / img.width);
    var c = document.createElement('canvas');
    c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
    var x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    return new Promise(function (listo) { c.toBlob(listo, 'image/jpeg', 0.92); });
  }
  // Sube los archivos elegidos y devuelve los campos que cambian en la pieza.
  async function subirArchivos(lista, tipo) {
    var videos = lista.filter(function (a) { return a.type.indexOf('video/') === 0; });
    var fotos = lista.filter(function (a) { return a.type.indexOf('image/') === 0; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'es', { numeric: true }); });
    if (tipo === 'reel' ? videos.length > 1 || fotos.length > 1 : videos.length || fotos.length > 10) throw new Error(tipo === 'reel' ? 'Elige un solo video y, si quieres, una portada.' : 'Elige hasta 10 imágenes, sin videos.');
    if (videos[0] && videos[0].size > 52428800) throw new Error('El video pesa más de 50 MB. Expórtalo con menor calidad e inténtalo de nuevo.');
    var carpeta = new Date().toISOString().slice(0, 10) + '/' + crypto.randomUUID() + '/';
    async function subir(cuerpo, nombre, mime) {
      var r = await db.storage.from('marketing').upload(carpeta + nombre, cuerpo, { contentType: mime });
      if (r.error) throw new Error('No se pudo subir el archivo: ' + r.error.message);
      return db.storage.from('marketing').getPublicUrl(r.data.path).data.publicUrl;
    }
    var fotosUrl = [];
    for (var i = 0; i < fotos.length; i++) fotosUrl.push(await subir(await aJpeg(fotos[i]), (i + 1) + '.jpg', 'image/jpeg'));
    if (tipo !== 'reel') return { medios: fotosUrl.map(function (u) { return { url: u, tipo: 'imagen' }; }) };
    var cambios = {};
    if (videos[0]) cambios.medios = [{ url: await subir(videos[0], videos[0].type === 'video/quicktime' ? 'video.mov' : 'video.mp4', videos[0].type), tipo: 'video' }];
    if (fotosUrl[0]) cambios.portada = fotosUrl[0];
    return cambios;
  }
  function editar() {
    if (actual.id) actual.comentario = $('pieza-comentario').value.trim();
    ['titulo', 'tipo', 'fecha', 'formato', 'pilar', 'objetivo', 'desarrollo', 'texto'].forEach(function (k) { formPieza[k].value = actual[k] || ''; });
    formPieza.hora.value = hora(actual);
    formPieza.manual.checked = actual.ig_estado === 'manual';
    formPieza.archivos.value = '';
    pintarNotaArchivos();
    var pendiente = respaldo.leer(claveForm());
    if (pendiente) Object.keys(pendiente).forEach(function (k) { if (formPieza[k] && ['archivos', 'manual'].indexOf(k) < 0) formPieza[k].value = pendiente[k]; });
    $('pieza-lectura').hidden = true;
    formPieza.hidden = false;
    mensaje('pieza-msg', pendiente ? 'Recuperamos cambios que no se habían guardado. Presiona “Guardar” para conservarlos o “Cancelar” para descartarlos.' : '');
    formPieza.titulo.focus();
  }
  $('btn-nueva').addEventListener('click', function () {
    actual = { tipo: 'publicacion', comentario: '', medios: [], portada: '' };
    $('pieza-tipo').textContent = 'Nueva pieza';
    $('pieza-estado').hidden = true;
    $('pieza-titulo').textContent = '';
    $('dlg-pieza').showModal();
    editar();
  });
  formPieza.addEventListener('submit', async function (e) {
    e.preventDefault();
    var datos = { fecha: formPieza.fecha.value || null, tipo: formPieza.tipo.value };
    ['titulo', 'formato', 'pilar', 'objetivo', 'desarrollo', 'texto'].forEach(function (k) { datos[k] = formPieza[k].value.trim(); });
    if (!datos.titulo) { mensaje('pieza-msg', 'Escribe un título.', 'error'); return; }
    var boton = formPieza.querySelector('[type=submit]');
    var clave = claveForm();
    boton.disabled = true;
    datos.hora = formPieza.hora.value || '09:00';
    if (formPieza.manual.checked) datos.ig_estado = 'manual';
    else if (actual.ig_estado === 'manual') Object.assign(datos, LIMPIA);
    var archivos = Array.from(formPieza.archivos.files);
    if (archivos.length && esPublicable(datos)) {
      mensaje('pieza-msg', 'Subiendo archivos…');
      try { Object.assign(datos, await subirArchivos(archivos, datos.tipo)); }
      catch (err) { mensaje('pieza-msg', textoError({ message: err.message }).replace('No se pudo completar: ', ''), 'error'); boton.disabled = false; return; }
    }
    if (actual.id) {
      datos.comentario = actual.comentario;
      if (await guardar(datos, 'Cambios guardados.')) respaldo.borrar(clave);
    } else {
      var r = await db.from('marketing_piezas').insert(datos).select().single();
      if (r.error) mensaje('pieza-msg', textoError(r.error), 'error');
      else { respaldo.borrar(clave); piezas.push(r.data); actual = r.data; repintar(); pintarDetalle(); mensaje('pieza-msg', 'Pieza creada.', 'ok'); }
    }
    boton.disabled = false;
  });
  $('btn-cancelar-edicion').addEventListener('click', function () {
    respaldo.borrar(claveForm());
    if (actual.id) { pintarDetalle(); mensaje('pieza-msg', ''); } else $('dlg-pieza').close();
  });
  $('pieza-cerrar').addEventListener('click', function () { $('dlg-pieza').close(); });
  $('dlg-pieza').addEventListener('close', function () { $('ig-medio').textContent = ''; }); // detiene el video
  $('btn-copiar').addEventListener('click', async function () {
    try { await navigator.clipboard.writeText(actual.texto); mensaje('pieza-msg', 'Texto copiado.', 'ok'); }
    catch (e) { mensaje('pieza-msg', 'No se pudo copiar. Selecciona el texto y cópialo a mano.', 'error'); }
  });
  $('filtro-tipo').addEventListener('change', pintarPiezas);

  // ---------- Skills ----------
  var formSkill = $('form-skill');
  function pintarSkills() {
    var ul = $('lista-skills');
    ul.textContent = '';
    if (!skills.length) ul.appendChild(el('li', { class: 'muted', text: 'Aún no hay skills.' }));
    skills.forEach(function (s) {
      var b = el('button', { type: 'button', class: 'skill-item' }, [el('strong', { text: s.nombre }), s.activa ? null : el('span', { class: 'muted', text: ' · apagada' }), el('p', { class: 'muted', text: s.descripcion })]);
      b.addEventListener('click', function () { elegirSkill(s); });
      ul.appendChild(el('li', { class: skillActual && skillActual.id === s.id ? 'elegida' : '' }, [b]));
    });
  }
  function elegirSkill(s) {
    skillActual = s;
    $('skill-vacia').hidden = true;
    formSkill.hidden = false;
    $('skill-titulo').textContent = s.id ? s.nombre : 'Nueva skill';
    formSkill.nombre.value = s.nombre;
    formSkill.descripcion.value = s.descripcion;
    formSkill.contenido.value = s.contenido;
    formSkill.activa.checked = s.activa;
    formSkill.querySelectorAll('[name=uso]').forEach(function (c) { c.checked = s.aplica_a.indexOf(c.value) >= 0; });
    $('btn-restaurar').hidden = !s.contenido_original;
    $('btn-skill-eliminar').hidden = !s.id || !!s.contenido_original;
    mensaje('skill-msg', '');
    pintarSkills();
  }
  $('btn-skill-nueva').addEventListener('click', function () {
    elegirSkill({ nombre: '', descripcion: '', contenido: '', activa: true, aplica_a: USOS });
    formSkill.nombre.focus();
  });
  $('btn-restaurar').addEventListener('click', function () {
    formSkill.contenido.value = skillActual.contenido_original;
    mensaje('skill-msg', 'Texto original cargado. Presiona Guardar para confirmarlo.');
  });
  formSkill.addEventListener('submit', async function (e) {
    e.preventDefault();
    var datos = {
      nombre: formSkill.nombre.value.trim(), descripcion: formSkill.descripcion.value.trim(),
      contenido: formSkill.contenido.value.trim(), activa: formSkill.activa.checked,
      aplica_a: Array.from(formSkill.querySelectorAll('[name=uso]:checked')).map(function (c) { return c.value; })
    };
    if (!datos.nombre || !datos.contenido) { mensaje('skill-msg', 'Completa el nombre y las instrucciones.', 'error'); return; }
    if (!datos.aplica_a.length) { mensaje('skill-msg', 'Elige al menos un uso.', 'error'); return; }
    var id = skillActual.id, boton = formSkill.querySelector('[type=submit]');
    boton.disabled = true;
    var t = db.from('marketing_skills');
    var r = await (id ? t.update(datos).eq('id', id) : t.insert(datos)).select().single();
    boton.disabled = false;
    if (r.error) { mensaje('skill-msg', textoError(r.error), 'error'); return; }
    skills = id ? skills.map(function (s) { return s.id === id ? r.data : s; }) : skills.concat(r.data);
    elegirSkill(r.data);
    mensaje('skill-msg', 'Guardado. Se aplica desde el próximo contenido.', 'ok');
  });
  $('btn-skill-eliminar').addEventListener('click', async function () {
    if (!(await confirmar('Se eliminará la skill “' + skillActual.nombre + '”. No se puede deshacer.', 'Eliminar'))) return;
    var id = skillActual.id;
    var r = await db.from('marketing_skills').delete().eq('id', id);
    if (r.error) { mensaje('skill-msg', textoError(r.error), 'error'); return; }
    skills = skills.filter(function (s) { return s.id !== id; });
    skillActual = null;
    formSkill.hidden = true;
    $('skill-vacia').hidden = false;
    pintarSkills();
  });

  // ---------- Metas ----------
  $('form-metas').addEventListener('submit', async function (e) {
    e.preventDefault();
    var f = e.target;
    if (!f.checkValidity()) { mensaje('metas-msg', 'Publicaciones: entre 1 y 21. Presupuesto: en múltiplos de $1.000, desde 0.', 'error'); return; }
    var num = function (v) { return v === '' ? null : Number(v); };
    var r = await db.from('marketing_config').update({
      publicaciones_semana: num(f.publicaciones_semana.value), presupuesto_anuncios_clp: num(f.presupuesto_anuncios_clp.value)
    }).eq('id', 1).select().single();
    mensaje('metas-msg', r.error ? textoError(r.error) : 'Guardado.', r.error ? 'error' : 'ok');
  });

  // ---------- Publicación automática ----------
  async function revisarConexion(token) {
    var nota = $('auto-conexion'), j = null;
    try { j = await (await fetch('/api/publicar', { headers: { Authorization: 'Bearer ' + token } })).json(); } catch (e) {}
    var ok = !!(j && j.conectada);
    nota.textContent = ok ? 'Conectada con @' + j.cuenta + '.' : (j && (j.motivo || j.error)) || 'No se pudo revisar la conexión con Instagram.';
    $('auto-activa').disabled = !ok && !automatica; // siempre se puede apagar
  }
  $('auto-activa').addEventListener('change', async function () {
    var caja = this, valor = caja.checked;
    if (valor && !(await confirmar('Desde ahora, las piezas aprobadas saldrán solas en @hitozero_ia en su fecha y hora.', 'Encender'))) { caja.checked = false; return; }
    caja.disabled = true;
    var r = await conReintento(function () { return db.from('marketing_config').update({ publicacion_automatica: valor }).eq('id', 1).select().single(); }, function () {});
    caja.disabled = false;
    if (r.error) { caja.checked = !valor; mensaje('auto-msg', textoError(r.error), 'error'); return; }
    automatica = valor;
    pintarHoy();
    pintarEquipo();
    mensaje('auto-msg', valor ? 'Encendida.' : 'Apagada. Nada saldrá solo.', 'ok');
  });

  // ---------- Inicio ----------
  async function iniciar() {
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) { location.replace('/panel/'); return; }
    var admin = await db.from('administradores').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (admin.error || !admin.data) { location.replace('/panel/'); return; }
    $('usuario').textContent = session.user.email;
    try { localStorage.setItem('hz_no_contar', '1'); } catch (e) {}

    Object.keys(TIPOS).forEach(function (t) {
      $('filtro-tipo').appendChild(el('option', { value: t, text: TIPOS[t] }));
      formPieza.tipo.appendChild(el('option', { value: t, text: TIPOS[t] }));
      if (USOS.indexOf(t) >= 0) $('skill-usos').appendChild(el('label', { class: 'check uso' }, [el('input', { type: 'checkbox', name: 'uso', value: t }), TIPOS[t]]));
    });
    $('cargando').hidden = true;
    $('vista-mkt').hidden = false;
    enrutar();

    var rs = await Promise.all([
      db.from('marketing_piezas').select('*').order('created_at', { ascending: false }).limit(1000),
      db.from('marketing_skills').select('*').order('orden').order('created_at'),
      db.from('marketing_config').select('*').eq('id', 1).maybeSingle()
    ]);
    var error = rs[0].error || rs[1].error || rs[2].error;
    if (error) { mensaje('mkt-msg', textoError(error), 'error'); return; }
    piezas = rs[0].data;
    skills = rs[1].data;
    var c = rs[2].data || {}, f = $('form-metas');
    f.publicaciones_semana.value = c.publicaciones_semana == null ? '' : c.publicaciones_semana;
    f.presupuesto_anuncios_clp.value = c.presupuesto_anuncios_clp == null ? '' : c.presupuesto_anuncios_clp;
    automatica = !!c.publicacion_automatica;
    $('auto-activa').checked = automatica;
    repintar();
    pintarSkills();
    revisarConexion(session.access_token);
    window.PlanMarketing.iniciar(db, session.access_token);
  }

  $('btn-salir').addEventListener('click', async function () { await db.auth.signOut(); location.replace('/panel/'); });
  db.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') location.replace('/panel/'); });

  iniciar().catch(function (e) {
    $('cargando').hidden = true;
    $('vista-mkt').hidden = false;
    mensaje('mkt-msg', 'Error al cargar: ' + e.message, 'error');
  });
})();
