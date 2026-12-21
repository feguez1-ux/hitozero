// Marketing (hitozero.cl/panel/marketing.html).
// Revisa, edita y aprueba las piezas que prepara Claude (tabla marketing_piezas), las muestra en
// un calendario y permite editar las skills y metas que sigue el agente.
// No publica en Instagram ni gasta en anuncios.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TIPOS = { publicacion: 'Publicación', reel: 'Reel', campana: 'Campaña', plan: 'Plan' };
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
  function dia(f) { return fmtDia.format(new Date(f + 'T00:00:00Z')); }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function badge(estado) { return el('span', { class: 'badge m-' + estado, text: ESTADOS[estado] }); }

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
  function enrutar() {
    var v = location.hash.replace('#/', '');
    if (['piezas', 'calendario', 'skills'].indexOf(v) < 0) v = 'piezas';
    ['piezas', 'calendario', 'skills'].forEach(function (x) { $('v-' + x).hidden = x !== v; });
    document.querySelectorAll('.pestanas a').forEach(function (a) {
      var si = a.dataset.vista === v;
      a.classList.toggle('activo', si);
      if (si) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', enrutar);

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
    lista.forEach(function (p) {
      var b = el('button', { type: 'button', class: 'pieza' }, [
        el('span', { class: 'pieza-fila' }, [el('span', { class: 'muted', text: TIPOS[p.tipo] + (p.formato ? ' · ' + p.formato : '') }), badge(p.estado)]),
        el('strong', { text: p.titulo }),
        el('span', { class: 'pieza-resumen', text: p.texto || p.objetivo }),
        el('span', { class: 'pieza-fila muted' }, [el('span', { text: p.fecha ? dia(p.fecha) : 'Sin fecha' }), p.comentario ? el('span', { text: 'Con comentarios' }) : null])
      ]);
      b.addEventListener('click', function () { abrir(p); });
      cont.appendChild(b);
    });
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

  function repintar() { ordenar(); pintarPiezas(); pintarCalendario(); }

  // ---------- Detalle ----------
  var formPieza = $('form-pieza');
  function abrir(p) {
    actual = p;
    mensaje('pieza-msg', '');
    pintarDetalle();
    var pendiente = respaldo.leer('comentario_' + p.id);
    if (pendiente != null && pendiente !== p.comentario) {
      $('pieza-comentario').value = pendiente;
      mensaje('pieza-msg', 'Recuperamos un comentario que no se había guardado. Presiona “Guardar comentario”.');
    }
    if (!$('dlg-pieza').open) $('dlg-pieza').showModal();
    $('dlg-pieza').scrollTop = 0;
  }
  function pintarDetalle() {
    var p = actual;
    formPieza.hidden = true;
    $('pieza-lectura').hidden = false;
    $('pieza-tipo').textContent = TIPOS[p.tipo];
    $('pieza-estado').hidden = false;
    $('pieza-estado').textContent = ESTADOS[p.estado];
    $('pieza-estado').className = 'badge m-' + p.estado;
    $('pieza-titulo').textContent = p.titulo;
    $('pieza-meta').textContent = [p.fecha ? dia(p.fecha) : 'Sin fecha', p.formato, p.pilar, p.objetivo].filter(Boolean).join(' · ');
    pintarProsa($('pieza-desarrollo'), p.desarrollo);
    $('pieza-texto-caja').hidden = !p.texto;
    $('pieza-texto').textContent = p.texto;
    $('pieza-comentario').value = p.comentario;
    $('pieza-comentario').readOnly = false;

    var cont = $('pieza-acciones');
    cont.textContent = '';
    function boton(texto, clase, accion) {
      var b = el('button', { type: 'button', class: clase, text: texto });
      b.addEventListener('click', accion);
      cont.appendChild(b);
    }
    var publicable = p.tipo === 'publicacion' || p.tipo === 'reel';
    if (p.estado === 'borrador') boton('Aprobar', 'btn btn-sm', function () { cambiarEstado('aprobada'); });
    if (p.estado === 'aprobada' && publicable) boton('Marcar como publicada', 'btn btn-sm', function () { cambiarEstado('publicada'); });
    if (p.estado !== 'borrador') boton('Volver a “Por revisar”', 'btn-link', function () { cambiarEstado('borrador'); });
    boton('Guardar comentario', 'btn-link', function () { guardar({ comentario: $('pieza-comentario').value.trim() }, 'Comentario guardado. Pídele a Claude que aplique tus comentarios.'); });
    boton('Editar', 'btn-link', editar);
    if (p.estado === 'borrador' || p.estado === 'aprobada') boton('Descartar', 'btn-link btn-peligro', function () { cambiarEstado('descartada'); });
    if (p.estado === 'descartada') boton('Eliminar', 'btn-link btn-peligro', eliminar);
  }
  $('pieza-comentario').addEventListener('input', function () { respaldo.guardar('comentario_' + actual.id, this.value); });
  function bloquear(si) {
    $('pieza-comentario').readOnly = si;
    $('pieza-acciones').querySelectorAll('button').forEach(function (b) { b.disabled = si; });
  }
  async function guardar(cambios, aviso) {
    var id = actual.id;
    var enPantalla = function () { return actual && actual.id === id; };
    mensaje('pieza-msg', 'Guardando…');
    bloquear(true);
    var r = await conReintento(function () {
      return db.from('marketing_piezas').update(cambios).eq('id', id).select().single();
    }, function () { if (enPantalla()) mensaje('pieza-msg', 'Se cortó la conexión. Reintentando…'); });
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
    return guardar({ estado: estado, comentario: $('pieza-comentario').value.trim() }, 'Quedó como “' + ESTADOS[estado] + '”.');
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
  formPieza.addEventListener('input', function () { respaldo.guardar(claveForm(), Object.fromEntries(new FormData(formPieza))); });
  function editar() {
    if (actual.id) actual.comentario = $('pieza-comentario').value.trim();
    ['titulo', 'tipo', 'fecha', 'formato', 'pilar', 'objetivo', 'desarrollo', 'texto'].forEach(function (k) { formPieza[k].value = actual[k] || ''; });
    var pendiente = respaldo.leer(claveForm());
    if (pendiente) Object.keys(pendiente).forEach(function (k) { if (formPieza[k]) formPieza[k].value = pendiente[k]; });
    $('pieza-lectura').hidden = true;
    formPieza.hidden = false;
    mensaje('pieza-msg', pendiente ? 'Recuperamos cambios que no se habían guardado. Presiona “Guardar” para conservarlos o “Cancelar” para descartarlos.' : '');
    formPieza.titulo.focus();
  }
  $('btn-nueva').addEventListener('click', function () {
    actual = { tipo: 'publicacion', comentario: '' };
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
    elegirSkill({ nombre: '', descripcion: '', contenido: '', activa: true, aplica_a: Object.keys(TIPOS) });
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
      $('skill-usos').appendChild(el('label', { class: 'check uso' }, [el('input', { type: 'checkbox', name: 'uso', value: t }), TIPOS[t]]));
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
    repintar();
    pintarSkills();
  }

  $('btn-salir').addEventListener('click', async function () { await db.auth.signOut(); location.replace('/panel/'); });
  db.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') location.replace('/panel/'); });

  iniciar().catch(function (e) {
    $('cargando').hidden = true;
    $('vista-mkt').hidden = false;
    mensaje('mkt-msg', 'Error al cargar: ' + e.message, 'error');
  });
})();
