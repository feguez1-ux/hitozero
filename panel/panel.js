// Panel de leads de Hito Zero (hitozero.cl/panel).
// La llave publicable de Supabase puede estar en el navegador: el acceso a los
// datos lo controla RLS en la base (solo usuarios de public.administradores).
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TZ = 'America/Santiago';

  var ESTADOS = [
    ['nuevo', 'Nuevo'], ['contactado', 'Contactado'], ['reunion_agendada', 'Reunión agendada'],
    ['diagnostico', 'Diagnóstico'], ['propuesta', 'Propuesta'], ['negociacion', 'Negociación'],
    ['ganado', 'Ganado'], ['perdido', 'Perdido']
  ];
  var ORIGENES = [
    ['web', 'Web'], ['whatsapp', 'WhatsApp'], ['meta_lead_ads', 'Meta Lead Ads'],
    ['referido', 'Referido'], ['contacto_directo', 'Contacto directo'], ['otro', 'Otro']
  ];
  var TAMANOS = [['', 'Sin definir'], ['micro', 'Micro'], ['pequena', 'Pequeña'], ['mediana', 'Mediana'], ['grande', 'Grande']];
  var TIPOS_ACTIVIDAD = {
    nota: 'Nota', llamada: 'Llamada', correo: 'Correo', whatsapp: 'WhatsApp',
    reunion: 'Reunión', cambio_estado: 'Cambio de estado', sistema: 'Sistema'
  };
  var CAMPOS_LEAD = ['nombre', 'empresa', 'telefono', 'correo', 'industria', 'tamano_empresa', 'comuna', 'ciudad',
    'estado', 'origen', 'monto_estimado', 'probabilidad', 'proxima_accion', 'fecha_proxima_accion', 'campana',
    'motivo_perdida', 'mensaje', 'notas'];
  var CAMPOS_NUMERICOS = { monto_estimado: true, probabilidad: true };

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true }
  });

  var usuario = null;     // usuario autenticado y administrador
  var leadActual = null;  // lead abierto en la ficha

  // ---------- Utilidades ----------
  var $ = function (id) { return document.getElementById(id); };
  var etiqueta = function (lista, valor) {
    for (var i = 0; i < lista.length; i++) if (lista[i][0] === valor) return lista[i][1];
    return valor || '—';
  };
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
  function opciones(select, lista) {
    lista.forEach(function (o) { select.appendChild(el('option', { value: o[0], text: o[1] })); });
  }
  function badge(estado) {
    return el('span', { class: 'badge e-' + estado, text: etiqueta(ESTADOS, estado) });
  }
  var fmtFechaHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });
  var fmtFecha = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium' });
  var fmtPesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
  function fechaHora(iso) { return iso ? fmtFechaHora.format(new Date(iso)) : '—'; }
  // Fechas sin hora (YYYY-MM-DD) se muestran tal cual, sin correr por zona horaria.
  function fechaSimple(ymd) {
    if (!ymd) return '';
    var p = ymd.split('-');
    return fmtFecha.format(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12)));
  }
  function hoyYMD() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  }
  function mensaje(id, texto, tipo) {
    var n = $(id);
    n.textContent = texto || '';
    n.className = 'msg' + (tipo ? ' ' + tipo : '');
  }
  function textoError(error) {
    if (!error) return '';
    var m = error.message || '';
    if (m.indexOf('leads_motivo_perdida') >= 0) return 'Para marcarlo como perdido, indica el motivo de pérdida.';
    if (m.indexOf('leads_contacto_minimo') >= 0) return 'El lead debe tener al menos teléfono o correo.';
    if (error.code === '23514') return 'Hay un dato fuera de rango o con formato inválido.';
    if (error.code === '42501' || error.status === 401 || error.status === 403) return 'Tu sesión no tiene permiso. Vuelve a ingresar.';
    return 'No se pudo completar: ' + m;
  }
  function mostrar(vista) {
    ['vista-login', 'vista-panel', 'vista-lista', 'vista-ficha'].forEach(function (v) { $(v).hidden = true; });
    if (vista === 'login') { $('vista-login').hidden = false; return; }
    $('vista-panel').hidden = false;
    $(vista === 'ficha' ? 'vista-ficha' : 'vista-lista').hidden = false;
  }

  // ---------- Sesión ----------
  async function verificarAdmin(user) {
    var r = await db.from('administradores').select('user_id').eq('user_id', user.id).maybeSingle();
    return !r.error && !!r.data;
  }

  async function iniciar(session) {
    if (!session) { usuario = null; mostrar('login'); return; }
    if (usuario && usuario.id === session.user.id) return;
    if (!(await verificarAdmin(session.user))) {
      await db.auth.signOut();
      mostrar('login');
      mensaje('login-msg', 'Esta cuenta no tiene acceso al panel.', 'error');
      return;
    }
    usuario = session.user;
    $('usuario').textContent = usuario.email;
    enrutar();
  }

  $('form-login').addEventListener('submit', async function (e) {
    e.preventDefault();
    var f = e.target, boton = f.querySelector('button');
    var correo = f.correo.value.trim(), clave = f.clave.value;
    if (!correo || !clave) { mensaje('login-msg', 'Ingresa tu correo y tu clave.', 'error'); return; }
    boton.disabled = true;
    mensaje('login-msg', 'Ingresando…');
    var r = await db.auth.signInWithPassword({ email: correo, password: clave });
    boton.disabled = false;
    if (r.error) { mensaje('login-msg', 'Correo o clave incorrectos.', 'error'); return; }
    f.clave.value = '';
    mensaje('login-msg', '');
    await iniciar(r.data.session);
  });

  $('btn-salir').addEventListener('click', async function () {
    await db.auth.signOut();
    usuario = null;
    location.hash = '#/';
    mostrar('login');
  });

  db.auth.onAuthStateChange(function (evento, session) {
    if (evento === 'SIGNED_OUT') { usuario = null; mostrar('login'); }
    else if (evento === 'TOKEN_REFRESHED' && !session) { usuario = null; mostrar('login'); }
  });

  // ---------- Rutas ----------
  function enrutar() {
    if (!usuario) return;
    var m = location.hash.match(/^#\/lead\/([0-9a-f-]{36})$/i);
    if (m) { mostrar('ficha'); cargarFicha(m[1]); }
    else { mostrar('lista'); cargarLista(); }
  }
  window.addEventListener('hashchange', enrutar);

  // ---------- Listado ----------
  var filtros = $('filtros');
  opciones(filtros.estado, ESTADOS);
  opciones(filtros.origen, ORIGENES);
  var tBusqueda = null, consulta = 0;

  filtros.addEventListener('input', function (e) {
    clearTimeout(tBusqueda);
    tBusqueda = setTimeout(cargarLista, e.target.name === 'q' ? 300 : 0);
  });
  filtros.addEventListener('reset', function () { setTimeout(cargarLista, 0); });
  filtros.addEventListener('submit', function (e) { e.preventDefault(); });

  // Inicio del día (hora de Chile) como instante ISO, para filtrar por fecha de ingreso.
  function inicioDia(ymd, sumarDias) {
    var p = ymd.split('-');
    var base = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + (sumarDias || 0), 12));
    var offset = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
      .formatToParts(base).find(function (x) { return x.type === 'timeZoneName'; }).value.replace('GMT', '') || '+00:00';
    var y = base.getUTCFullYear(), mo = String(base.getUTCMonth() + 1).padStart(2, '0'), d = String(base.getUTCDate()).padStart(2, '0');
    return new Date(y + '-' + mo + '-' + d + 'T00:00:00' + offset).toISOString();
  }

  async function cargarLista() {
    var id = ++consulta;
    var q = db.from('leads')
      .select('id,created_at,nombre,empresa,correo,telefono,origen,estado,monto_estimado,proxima_accion,fecha_proxima_accion', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(500);
    if (filtros.estado.value) q = q.eq('estado', filtros.estado.value);
    if (filtros.origen.value) q = q.eq('origen', filtros.origen.value);
    if (filtros.desde.value) q = q.gte('created_at', inicioDia(filtros.desde.value));
    if (filtros.hasta.value) q = q.lt('created_at', inicioDia(filtros.hasta.value, 1));
    var texto = filtros.q.value.replace(/[,()*%\\:"']/g, ' ').trim();
    if (texto) {
      var t = '*' + texto + '*';
      q = q.or(['nombre', 'empresa', 'correo', 'telefono'].map(function (c) { return c + '.ilike.' + t; }).join(','));
    }
    $('resumen').textContent = 'Cargando…';
    var r = await q;
    if (id !== consulta) return; // llegó una consulta más nueva
    var tbody = $('filas');
    tbody.textContent = '';
    if (r.error) { $('resumen').textContent = textoError(r.error); return; }
    var total = r.count == null ? r.data.length : r.count;
    $('resumen').textContent = total === 1 ? '1 lead' : total + ' leads' + (total > r.data.length ? ' (mostrando ' + r.data.length + ')' : '');
    if (!r.data.length) {
      tbody.appendChild(el('tr', null, [el('td', { class: 'vacio', colspan: '7', text: 'No hay leads con estos filtros.' })]));
      return;
    }
    var hoy = hoyYMD();
    r.data.forEach(function (l) {
      var vencida = l.fecha_proxima_accion && l.fecha_proxima_accion < hoy && l.estado !== 'ganado' && l.estado !== 'perdido';
      var proxima = l.proxima_accion || l.fecha_proxima_accion
        ? el('div', null, [
            el('div', { text: l.proxima_accion || '' }),
            l.fecha_proxima_accion ? el('div', { class: vencida ? 'vencida' : 'muted', text: fechaSimple(l.fecha_proxima_accion) + (vencida ? ' · vencida' : '') }) : null
          ])
        : el('span', { class: 'muted', text: '—' });
      var tr = el('tr', { tabindex: '0', 'data-id': l.id }, [
        el('td', { class: 'muted', text: fechaHora(l.created_at) }),
        el('td', null, [el('div', { class: 'nombre', text: l.nombre }), el('div', { class: 'muted', text: l.correo || l.telefono || '' })]),
        el('td', { text: l.empresa || '—' }),
        el('td', { text: etiqueta(ORIGENES, l.origen) }),
        el('td', null, [badge(l.estado)]),
        el('td', { class: 'num', text: l.monto_estimado != null ? fmtPesos.format(l.monto_estimado) : '—' }),
        el('td', null, [proxima])
      ]);
      tbody.appendChild(tr);
    });
  }

  function abrirFila(e) {
    var tr = e.target.closest('tr[data-id]');
    if (tr) location.hash = '#/lead/' + tr.getAttribute('data-id');
  }
  $('filas').addEventListener('click', abrirFila);
  $('filas').addEventListener('keydown', function (e) { if (e.key === 'Enter') abrirFila(e); });

  // ---------- Ficha ----------
  var formLead = $('form-lead');
  opciones(formLead.estado, ESTADOS);
  opciones(formLead.origen, ORIGENES);
  opciones(formLead.tamano_empresa, TAMANOS);

  function actualizarMotivo() {
    $('campo-motivo').hidden = formLead.estado.value !== 'perdido';
  }
  formLead.estado.addEventListener('change', actualizarMotivo);

  async function cargarFicha(id) {
    leadActual = null;
    $('ficha-titulo').textContent = 'Cargando…';
    $('ficha-sub').textContent = '';
    $('ficha-estado').textContent = '';
    ['lead-msg', 'actividad-msg', 'reunion-msg'].forEach(function (m) { mensaje(m, ''); });
    var r = await db.from('leads').select('*').eq('id', id).maybeSingle();
    if (r.error || !r.data) {
      $('ficha-titulo').textContent = r.error ? textoError(r.error) : 'Lead no encontrado';
      return;
    }
    leadActual = r.data;
    pintarLead();
    cargarHistorial();
    cargarReuniones();
  }

  function pintarLead() {
    var l = leadActual;
    $('ficha-titulo').textContent = l.nombre + (l.empresa ? ' · ' + l.empresa : '');
    var b = $('ficha-estado');
    b.className = 'badge e-' + l.estado;
    b.textContent = etiqueta(ESTADOS, l.estado);
    $('ficha-sub').textContent = 'Ingresó el ' + fechaHora(l.created_at) + ' · origen ' + etiqueta(ORIGENES, l.origen) +
      ' · última modificación ' + fechaHora(l.updated_at);
    CAMPOS_LEAD.forEach(function (c) {
      var v = l[c];
      formLead[c].value = v == null ? '' : String(v);
    });
    actualizarMotivo();
    var utm = $('ficha-utm');
    utm.textContent = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) {
      if (l[k]) { utm.appendChild(el('dt', { text: k })); utm.appendChild(el('dd', { text: l[k] })); }
    });
  }

  formLead.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!leadActual) return;
    var datos = {};
    CAMPOS_LEAD.forEach(function (c) {
      var v = formLead[c].value.trim();
      if (v === '') datos[c] = null;
      else if (CAMPOS_NUMERICOS[c]) datos[c] = Number(v);
      else datos[c] = v;
    });
    if (!datos.nombre) { mensaje('lead-msg', 'El nombre es obligatorio.', 'error'); return; }
    if (!datos.telefono && !datos.correo) { mensaje('lead-msg', 'Ingresa al menos teléfono o correo.', 'error'); return; }
    if (datos.estado === 'perdido' && !datos.motivo_perdida) { mensaje('lead-msg', 'Indica el motivo de pérdida.', 'error'); formLead.motivo_perdida.focus(); return; }
    if (datos.estado !== 'perdido') datos.motivo_perdida = null;
    var boton = formLead.querySelector('button[type="submit"]');
    boton.disabled = true;
    mensaje('lead-msg', 'Guardando…');
    var r = await db.from('leads').update(datos).eq('id', leadActual.id).select('*').single();
    boton.disabled = false;
    if (r.error) { mensaje('lead-msg', textoError(r.error), 'error'); return; }
    var cambioEstado = r.data.estado !== leadActual.estado;
    leadActual = r.data;
    pintarLead();
    mensaje('lead-msg', 'Cambios guardados.', 'ok');
    if (cambioEstado) cargarHistorial();
  });

  async function cargarHistorial() {
    var lista = $('historial');
    lista.textContent = '';
    var r = await db.from('actividades').select('*').eq('lead_id', leadActual.id).order('created_at', { ascending: false }).limit(200);
    if (r.error) { lista.appendChild(el('li', { text: textoError(r.error) })); return; }
    if (!r.data.length) { lista.appendChild(el('li', { class: 'muted', text: 'Sin actividad registrada.' })); return; }
    r.data.forEach(function (a) {
      var titulo = TIPOS_ACTIVIDAD[a.tipo] || a.tipo;
      var detalle = a.tipo === 'cambio_estado'
        ? etiqueta(ESTADOS, a.estado_anterior) + ' → ' + etiqueta(ESTADOS, a.estado_nuevo)
        : (a.descripcion || '');
      lista.appendChild(el('li', null, [
        el('div', null, [el('strong', { text: titulo }), el('span', { class: 'muted', text: ' · ' + fechaHora(a.created_at) })]),
        detalle ? el('p', { text: detalle }) : null
      ]));
    });
  }

  $('form-actividad').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!leadActual) return;
    var f = e.target, desc = f.descripcion.value.trim();
    if (!desc) { mensaje('actividad-msg', 'Escribe el detalle.', 'error'); return; }
    var boton = f.querySelector('button');
    boton.disabled = true;
    var r = await db.from('actividades').insert({ lead_id: leadActual.id, tipo: f.tipo.value, descripcion: desc, autor: usuario.id });
    boton.disabled = false;
    if (r.error) { mensaje('actividad-msg', textoError(r.error), 'error'); return; }
    f.descripcion.value = '';
    mensaje('actividad-msg', 'Agregado.', 'ok');
    cargarHistorial();
  });

  async function cargarReuniones() {
    var lista = $('reuniones');
    lista.textContent = '';
    var r = await db.from('reuniones').select('*').eq('lead_id', leadActual.id).order('fecha', { ascending: false });
    if (r.error) { lista.appendChild(el('li', { text: textoError(r.error) })); return; }
    r.data.forEach(function (m) {
      var partes = [
        el('div', null, [el('strong', { text: fechaHora(m.fecha) }), el('span', { class: 'muted', text: ' · ' + (m.tipo === 'online' ? 'Online' : 'Presencial') })])
      ];
      if (m.resultado) partes.push(el('p', null, [el('b', { text: 'Resultado: ' }), m.resultado]));
      if (m.acuerdos) partes.push(el('p', null, [el('b', { text: 'Acuerdos: ' }), m.acuerdos]));
      if (m.siguiente_paso) partes.push(el('p', null, [el('b', { text: 'Siguiente paso: ' }), m.siguiente_paso]));
      lista.appendChild(el('li', null, partes));
    });
  }

  $('form-reunion').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!leadActual) return;
    var f = e.target;
    if (!f.fecha.value) { mensaje('reunion-msg', 'Indica la fecha y hora.', 'error'); return; }
    var datos = {
      lead_id: leadActual.id,
      fecha: new Date(f.fecha.value).toISOString(),
      tipo: f.tipo.value,
      resultado: f.resultado.value.trim() || null,
      acuerdos: f.acuerdos.value.trim() || null,
      siguiente_paso: f.siguiente_paso.value.trim() || null,
      autor: usuario.id
    };
    var boton = f.querySelector('button');
    boton.disabled = true;
    var r = await db.from('reuniones').insert(datos);
    boton.disabled = false;
    if (r.error) { mensaje('reunion-msg', textoError(r.error), 'error'); return; }
    f.reset();
    mensaje('reunion-msg', 'Reunión registrada.', 'ok');
    cargarReuniones();
    cargarHistorial();
  });

  // ---------- Arranque ----------
  db.auth.getSession().then(function (r) { iniciar(r.data.session); });
})();
