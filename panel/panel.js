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
    ['web', 'Web'], ['whatsapp', 'WhatsApp'], ['instagram', 'Instagram'], ['meta_lead_ads', 'Meta Lead Ads'],
    ['referido', 'Referido'], ['contacto_directo', 'Contacto directo'], ['otro', 'Otro']
  ];
  var SIN_ORIGEN = 'sin_registrar'; // solo en el panel: en la base el origen queda vacío
  function nombreOrigen(o) { return o ? etiqueta(ORIGENES, o) : 'Sin registrar'; }
  function filtrarOrigen(q, valor) {
    if (!valor) return q;
    return valor === SIN_ORIGEN ? q.is('origen', null) : q.eq('origen', valor);
  }
  // Tamaño según ventas anuales sin IVA (Ley 20.416, art. 2, y SII). Los límites oficiales están en UF;
  // los pesos son una referencia redondeada a decenas de millones. Para actualizarlos basta con cambiar UF_REF.
  var UF_REF = { valor: 41606.18, fecha: '2026-12-22' }; // sii.cl/valores_y_fechas/uf/uf2026.htm
  var LIMITES_UF = { micro: 2400, pequena: 25000, mediana: 100000 };
  function millones(uf) {
    return (Math.round(uf * UF_REF.valor / 1e7) * 10).toLocaleString('es-CL', { useGrouping: 'always' });
  }
  var TAMANOS = [
    ['', 'Sin definir'],
    ['micro', 'Micro: hasta $' + millones(LIMITES_UF.micro) + ' millones'],
    ['pequena', 'Pequeña: $' + millones(LIMITES_UF.micro) + ' a $' + millones(LIMITES_UF.pequena) + ' millones'],
    ['mediana', 'Mediana: $' + millones(LIMITES_UF.pequena) + ' a $' + millones(LIMITES_UF.mediana) + ' millones'],
    ['grande', 'Grande: más de $' + millones(LIMITES_UF.mediana) + ' millones']
  ];
  // Probabilidad de cierre: se elige por nivel y se guarda un porcentaje, que pondera los montos del embudo y del Resumen.
  var PROBABILIDADES = [['', 'Sin definir'], ['80', 'Alta'], ['50', 'Media'], ['20', 'Baja']];
  // Valor de la lista que corresponde a un porcentaje guardado (los antiguos pueden ser cualquiera de 0 a 100).
  function nivelProbabilidad(p) {
    if (p == null) return '';
    return p >= 65 ? '80' : p >= 35 ? '50' : '20';
  }
  var TIPOS_ACTIVIDAD = {
    nota: 'Nota', llamada: 'Llamada', correo: 'Correo', whatsapp: 'WhatsApp',
    reunion: 'Reunión', cambio_estado: 'Cambio de estado', sistema: 'Sistema'
  };
  var CAMPOS_LEAD = ['nombre', 'empresa', 'telefono', 'correo', 'industria', 'tamano_empresa', 'comuna', 'ciudad',
    'estado', 'origen', 'monto_estimado', 'probabilidad', 'proxima_accion', 'fecha_proxima_accion',
    'motivo_perdida', 'mensaje', 'notas'];
  var CAMPOS_NUMERICOS = { monto_estimado: true, probabilidad: true };
  var AUTORES_CHAT = { cliente: 'Cliente', agente: 'Asistente IA', felipe: 'Felipe', sistema: 'Automático' };

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true }
  });

  var usuario = null;     // usuario autenticado y administrador
  var leadActual = null;  // lead abierto en la ficha
  var modoNuevo = false;  // la ficha está en modo alta de lead (Paso 3.5)
  var duplicadoConfirmado = false;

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
    if (m.indexOf('clientes_lead_id_fkey') >= 0) return 'Este lead ya es cliente y no se puede eliminar. Si fue un error, quítalo primero en la sección Clientes.';
    if (m.indexOf('leads_contacto_minimo') >= 0) return 'El lead debe tener al menos teléfono o correo.';
    if (error.code === '23514') return 'Hay un dato fuera de rango o con formato inválido.';
    if (error.code === '42501' || error.status === 401 || error.status === 403) return 'Tu sesión no tiene permiso. Vuelve a ingresar.';
    return 'No se pudo completar: ' + m;
  }
  function mostrar(vista) {
    ['vista-login', 'vista-panel', 'vista-lista', 'vista-ficha', 'vista-embudo', 'vista-asistente'].forEach(function (v) { $(v).hidden = true; });
    if (vista === 'login') { $('vista-login').hidden = false; return; }
    $('vista-panel').hidden = false;
    $('vista-' + vista).hidden = false;
    $('nav-lista').classList.toggle('activo', vista === 'lista');
    $('nav-embudo').classList.toggle('activo', vista === 'embudo');
    $('nav-asistente').classList.toggle('activo', vista === 'asistente');
    var volver = document.querySelector('#vista-ficha .volver');
    if (vista === 'ficha') {
      var desdeEmbudo = sessionStorage.getItem('hz-origen') === 'embudo';
      volver.href = desdeEmbudo ? '#/embudo' : '#/';
      volver.textContent = desdeEmbudo ? '← Volver al embudo' : '← Volver al listado';
    } else {
      sessionStorage.setItem('hz-origen', vista);
    }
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
    window.crearAvisos(db).sincronizar();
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
    var m = location.hash.match(/^#\/lead\/([0-9a-f-]{36})(\/whatsapp|\/reunion)?$/i);
    if (m && m[2]) {
      // Abre la ficha en su WhatsApp o en el resumen de su reunión. La dirección vuelve a la de la ficha para que el enlace sirva otra vez.
      history.replaceState(null, '', '#/lead/' + m[1]);
      var abierta = leadActual && leadActual.id === m[1] && !$('vista-ficha').hidden;
      if (!abierta) mostrar('ficha');
      (abierta ? Promise.resolve() : cargarFicha(m[1])).then(function () {
        if (!leadActual || leadActual.id !== m[1]) return;
        if (m[2] === '/reunion') reuniones.abrir();
        else $('card-whatsapp').scrollIntoView({ block: 'start' });
      });
    }
    else if (m) { mostrar('ficha'); cargarFicha(m[1]); }
    else if (location.hash === '#/nuevo') { mostrar('ficha'); prepararNuevo(); }
    else if (location.hash === '#/embudo') { mostrar('embudo'); cargarEmbudo(); }
    else if (location.hash === '#/asistente') { mostrar('asistente'); cargarAsistente(); }
    else { mostrar('lista'); cargarLista(); }
  }
  window.addEventListener('hashchange', enrutar);

  // ---------- Listado ----------
  var filtros = $('filtros');
  opciones(filtros.estado, ESTADOS);
  opciones(filtros.origen, ORIGENES.concat([[SIN_ORIGEN, 'Sin registrar']]));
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
    q = filtrarOrigen(q, filtros.origen.value);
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
        el('td', { text: nombreOrigen(l.origen) }),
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
  opciones(formLead.origen, [['', '¿Cómo llegó?']].concat(ORIGENES, [[SIN_ORIGEN, 'No lo sé']]));
  opciones(formLead.tamano_empresa, TAMANOS);
  opciones(formLead.probabilidad, PROBABILIDADES);
  $('tamano-uf').textContent = 'Pesos aproximados con la UF del ' + fechaSimple(UF_REF.fecha) + ' (' + fmtPesos.format(UF_REF.valor) + ').';

  // ---------- Socios u otras personas de la empresa (opcional) ----------
  var MAX_SOCIOS = 3;
  var RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function filasSocios() { return Array.prototype.slice.call($('socios').children); }
  function actualizarBotonSocio() { $('btn-socio').hidden = filasSocios().length >= MAX_SOCIOS; }
  // Si cambian los contactos después del aviso de duplicados, hay que revisar de nuevo.
  function reiniciarDuplicados() {
    if (!modoNuevo || !duplicadoConfirmado) return;
    duplicadoConfirmado = false;
    var dup = $('duplicados');
    if (dup) dup.remove();
    formLead.querySelector('button[type="submit"]').textContent = 'Crear lead';
  }
  function agregarSocio(s) {
    var nombre = el('input', { maxlength: '120', 'data-campo': 'nombre', autocomplete: 'off' });
    var correo = el('input', { type: 'email', maxlength: '200', 'data-campo': 'correo', autocomplete: 'off' });
    nombre.value = (s && s.nombre) || '';
    correo.value = (s && s.correo) || '';
    var quitar = el('button', { type: 'button', class: 'btn-link', text: 'Quitar', 'aria-label': 'Quitar a esta persona' });
    var fila = el('div', { class: 'socio' }, [el('label', null, ['Nombre del socio', nombre]), el('label', null, ['Correo del socio', correo]), quitar]);
    quitar.addEventListener('click', function () { fila.remove(); actualizarBotonSocio(); reiniciarDuplicados(); $('btn-socio').focus(); });
    correo.addEventListener('input', reiniciarDuplicados);
    $('socios').appendChild(fila);
    actualizarBotonSocio();
    return nombre;
  }
  function pintarSocios(lista) {
    $('socios').textContent = '';
    (lista || []).forEach(agregarSocio);
    actualizarBotonSocio();
  }
  // Lee las filas (las vacías se ignoran). Devuelve { lista } o { error, campo }.
  function leerSocios(correoPrincipal) {
    var lista = [], vistos = {}, filas = filasSocios();
    if (correoPrincipal) vistos[correoPrincipal.toLowerCase()] = true;
    for (var i = 0; i < filas.length; i++) {
      var n = filas[i].querySelector('[data-campo="nombre"]'), c = filas[i].querySelector('[data-campo="correo"]');
      var nombre = n.value.trim(), correo = c.value.trim().toLowerCase();
      if (!nombre && !correo) continue;
      if (!nombre) return { error: 'Escribe el nombre del socio: se usa en el saludo del correo.', campo: n };
      if (!RE_CORREO.test(correo)) return { error: 'Revisa el correo de ' + nombre + '.', campo: c };
      if (vistos[correo]) return { error: 'El correo de ' + nombre + ' está repetido.', campo: c };
      vistos[correo] = true;
      lista.push({ nombre: nombre, correo: correo });
    }
    return { lista: lista };
  }
  $('btn-socio').addEventListener('click', function () { agregarSocio().focus(); });

  function actualizarMotivo() {
    $('campo-motivo').hidden = formLead.estado.value !== 'perdido';
  }
  formLead.estado.addEventListener('change', actualizarMotivo);
  ['correo', 'telefono'].forEach(function (c) {
    formLead[c].addEventListener('input', reiniciarDuplicados);
  });

  function modoFicha(nuevo) {
    $('ficha-seguimiento').hidden = true;
    reuniones.ocultar();
    modoNuevo = nuevo;
    duplicadoConfirmado = false;
    $('ficha-lateral').hidden = nuevo;
    $('btn-eliminar').hidden = nuevo;
    document.querySelector('#vista-ficha .ficha').classList.toggle('sola', nuevo);
    formLead.querySelector('button[type="submit"]').textContent = nuevo ? 'Crear lead' : 'Guardar cambios';
    var dup = $('duplicados');
    if (dup) dup.remove();
  }

  function prepararNuevo() {
    leadActual = null;
    modoFicha(true);
    formLead.reset();
    pintarSocios([]);
    $('ficha-titulo').textContent = 'Nuevo lead';
    var b = $('ficha-estado');
    b.className = 'badge e-nuevo';
    b.textContent = 'Nuevo';
    $('ficha-sub').textContent = 'Para referidos y contactos directos. Obligatorio: nombre y al menos teléfono o correo.';
    $('ficha-utm').textContent = '';
    formLead.estado.value = 'nuevo';
    formLead.origen.value = '';
    formLead.tamano_empresa.value = '';
    actualizarMotivo();
    mensaje('lead-msg', '');
    formLead.nombre.focus();
  }

  // Busca leads existentes con el mismo teléfono o alguno de los correos (principal o de un socio).
  async function buscarDuplicados(correos, telefono) {
    var encontrados = {};
    var consultas = [];
    correos.forEach(function (correo) {
      consultas.push(db.from('leads').select('id,nombre,empresa,estado').ilike('correo', correo.replace(/[%_\\]/g, '\\$&')).limit(5));
      consultas.push(db.from('leads').select('id,nombre,empresa,estado').contains('contactos_adicionales', JSON.stringify([{ correo: correo.toLowerCase() }])).limit(5));
    });
    if (telefono) consultas.push(db.from('leads').select('id,nombre,empresa,estado').eq('telefono', telefono).limit(5));
    var rs = await Promise.all(consultas);
    rs.forEach(function (r) { (r.data || []).forEach(function (l) { encontrados[l.id] = l; }); });
    return Object.keys(encontrados).map(function (k) { return encontrados[k]; });
  }

  function mostrarDuplicados(lista) {
    var dup = el('div', { class: 'duplicados', id: 'duplicados', role: 'alert' }, [
      el('strong', { text: 'Ya existe un lead con el mismo correo o teléfono:' }),
      el('ul', null, lista.map(function (l) {
        return el('li', null, [el('a', { href: '#/lead/' + l.id, text: l.nombre + (l.empresa ? ' · ' + l.empresa : '') }), ' (' + etiqueta(ESTADOS, l.estado) + ')']);
      })),
      el('div', { class: 'muted', text: 'Abre el existente para actualizarlo, o presiona otra vez para crearlo de todas formas.' })
    ]);
    formLead.querySelector('.acciones').before(dup);
  }

  async function cargarFicha(id) {
    leadActual = null;
    modoFicha(false);
    $('ficha-titulo').textContent = 'Cargando…';
    $('ficha-sub').textContent = '';
    $('ficha-estado').textContent = '';
    ['lead-msg', 'seguimiento-msg', 'actividad-msg', 'responder-msg', 'cotizacion-msg'].forEach(function (m) { mensaje(m, ''); });
    $('chat').textContent = '';
    var r = await db.from('leads').select('*').eq('id', id).maybeSingle();
    if (r.error || !r.data) {
      $('ficha-titulo').textContent = r.error ? textoError(r.error) : 'Lead no encontrado';
      return;
    }
    leadActual = r.data;
    pintarLead();
    cargarHistorial();
    var reunionesListas = reuniones.cargar(leadActual);
    cargarCotizaciones();
    plantillaLead = null;
    $('form-plantilla').hidden = true;
    return Promise.all([cargarWhatsapp(), cargarSeguimientoFicha(), reunionesListas]);
  }

  // "WhatsApp (vino desde Instagram)": cuando el dato automático dice de dónde venía.
  function canalPreciso(l) {
    var c = window.CanalesLeads.canalDe(l);
    return (l.origen === 'web' || l.origen === 'whatsapp') && c !== l.origen ? ' (vino desde ' + window.CanalesLeads.NOMBRES[c] + ')' : '';
  }

  function pintarLead() {
    var l = leadActual;
    $('ficha-titulo').textContent = l.nombre + (l.empresa ? ' · ' + l.empresa : '');
    var b = $('ficha-estado');
    b.className = 'badge e-' + l.estado;
    b.textContent = etiqueta(ESTADOS, l.estado);
    $('ficha-sub').textContent = 'Ingresó el ' + fechaHora(l.created_at) + ' · origen ' + nombreOrigen(l.origen) + canalPreciso(l) +
      ' · última modificación ' + fechaHora(l.updated_at);
    CAMPOS_LEAD.forEach(function (c) {
      var v = l[c];
      formLead[c].value = v == null ? '' : String(v);
    });
    formLead.probabilidad.value = nivelProbabilidad(l.probabilidad);
    formLead.origen.value = l.origen || SIN_ORIGEN;
    $('ficha-cliente').hidden = l.estado !== 'ganado';
    $('enlace-cliente').href = '/panel/clientes.html#/lead/' + l.id;
    actualizarMotivo();
    pintarSocios(l.contactos_adicionales);
    var utm = $('ficha-utm');
    utm.textContent = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) {
      if (l[k]) { utm.appendChild(el('dt', { text: k })); utm.appendChild(el('dd', { text: l[k] })); }
    });
  }

  formLead.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!leadActual && !modoNuevo) return;
    var datos = {};
    CAMPOS_LEAD.forEach(function (c) {
      var v = formLead[c].value.trim();
      if (v === '') datos[c] = null;
      else if (CAMPOS_NUMERICOS[c]) datos[c] = Number(v);
      else datos[c] = v;
    });
    // Si no se cambió el nivel, se conserva el porcentaje exacto que ya tenía el lead.
    if (!modoNuevo && formLead.probabilidad.value === nivelProbabilidad(leadActual.probabilidad)) datos.probabilidad = leadActual.probabilidad;
    if (!datos.nombre) { mensaje('lead-msg', 'El nombre es obligatorio.', 'error'); return; }
    if (!datos.telefono && !datos.correo) { mensaje('lead-msg', 'Ingresa al menos teléfono o correo.', 'error'); return; }
    if (!datos.origen) { mensaje('lead-msg', 'Elige cómo llegó este lead. Si no lo sabes, marca "No lo sé".', 'error'); formLead.origen.focus(); return; }
    if (datos.origen === SIN_ORIGEN) datos.origen = null;
    var socios = leerSocios(datos.correo);
    if (socios.error) { mensaje('lead-msg', socios.error, 'error'); socios.campo.focus(); return; }
    datos.contactos_adicionales = socios.lista;
    if (datos.estado === 'perdido' && !datos.motivo_perdida) { mensaje('lead-msg', 'Indica el motivo de pérdida.', 'error'); formLead.motivo_perdida.focus(); return; }
    if (datos.estado !== 'perdido') datos.motivo_perdida = null;
    var boton = formLead.querySelector('button[type="submit"]');
    boton.disabled = true;
    if (modoNuevo) {
      if (!duplicadoConfirmado) {
        mensaje('lead-msg', 'Revisando duplicados…');
        var dups = await buscarDuplicados((datos.correo ? [datos.correo] : []).concat(socios.lista.map(function (s) { return s.correo; })), datos.telefono);
        if (dups.length) {
          duplicadoConfirmado = true;
          if (!$('duplicados')) mostrarDuplicados(dups);
          boton.textContent = 'Crear de todas formas';
          boton.disabled = false;
          mensaje('lead-msg', '');
          return;
        }
      }
      mensaje('lead-msg', 'Creando…');
      datos.responsable = usuario.id;
      var nuevo = await db.from('leads').insert(datos).select('id').single();
      boton.disabled = false;
      if (nuevo.error) { mensaje('lead-msg', textoError(nuevo.error), 'error'); return; }
      location.hash = '#/lead/' + nuevo.data.id;
      return;
    }
    mensaje('lead-msg', 'Guardando…');
    var r = await db.from('leads').update(datos).eq('id', leadActual.id).select('*').single();
    boton.disabled = false;
    if (r.error) { mensaje('lead-msg', textoError(r.error), 'error'); return; }
    var cambioEstado = r.data.estado !== leadActual.estado;
    leadActual = r.data;
    pintarLead();
    mensaje('lead-msg', 'Cambios guardados.', 'ok');
    if (cambioEstado) cargarHistorial();
    cargarSeguimientoFicha();
    plantillaLead = null; // pudo cambiar el teléfono, el nombre o la etapa
    cargarWhatsapp();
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

  // ---------- Reuniones (resumen, compromisos e historial; ver panel/reuniones.js) ----------
  var reuniones = window.crearReuniones({
    db: db, el: el, fechaHora: fechaHora, fechaSimple: fechaSimple, hoyYMD: hoyYMD, textoError: textoError,
    usuario: function () { return usuario; },
    // Actualiza la ficha sin tocar lo que haya a medio escribir en ella.
    alGuardar: function (cambios) {
      Object.keys(cambios || {}).forEach(function (c) {
        if (leadActual[c] === cambios[c]) return;
        leadActual[c] = cambios[c];
        formLead[c].value = cambios[c];
      });
      $('ficha-estado').className = 'badge e-' + leadActual.estado;
      $('ficha-estado').textContent = etiqueta(ESTADOS, leadActual.estado);
      cargarHistorial();
      cargarSeguimientoFicha();
    }
  });

  // ---------- Seguimiento (avisos y sugerencias; ver panel/seguimiento.js) ----------
  var seguimiento = window.crearSeguimiento(db, el);

  async function cargarSeguimientoFicha() {
    var id = leadActual.id, caja = $('ficha-seguimiento');
    caja.hidden = true;
    var filas = await seguimiento.leer();
    if (!leadActual || leadActual.id !== id || !filas || !filas[id] || leadActual.estado === 'ganado') return;
    var cuerpo = $('seguimiento-cuerpo');
    cuerpo.textContent = '';
    cuerpo.appendChild(seguimiento.bloque(filas[id], function (texto) {
      cargarFicha(id).then(function () { mensaje('seguimiento-msg', texto, 'ok'); });
    }));
    caja.hidden = false;
  }

  // ---------- Cotizaciones enviadas (el cliente las ve y acepta en /cotizacion/) ----------
  var ESTADOS_COTIZACION = {
    vigente: ['Vigente', 'e-contactado'], aceptada: ['Aceptada', 'e-ganado'], vencida: ['Vencida', 'e-diagnostico'],
    reemplazada: ['Reemplazada', 'e-perdido'], anulada: ['Anulada', 'e-perdido']
  };
  async function cargarCotizaciones() {
    var id = leadActual.id;
    $('card-cotizaciones').hidden = true;
    var r = await db.from('cotizaciones_estado')
      .select('id,created_at,numero,monto,vence,token,estado,aperturas,primera_apertura,ultima_apertura,aceptada_at,aceptada_por')
      .eq('lead_id', id).order('correlativo', { ascending: false });
    if (!leadActual || leadActual.id !== id) return;
    var lista = $('cotizaciones');
    lista.textContent = '';
    if (r.error) lista.appendChild(el('li', { text: textoError(r.error) }));
    else r.data.forEach(function (c) { lista.appendChild(filaCotizacion(c)); });
    $('card-cotizaciones').hidden = !r.error && !r.data.length;
  }

  function filaCotizacion(c) {
    var e = ESTADOS_COTIZACION[c.estado];
    var enlace = location.origin + '/cotizacion/?c=' + c.token;
    var abierta = !c.aperturas ? 'Sin abrir todavía'
      : 'Abierta el ' + fechaHora(c.primera_apertura) + (c.aperturas > 1 ? ' · ' + c.aperturas + ' veces, la última el ' + fechaHora(c.ultima_apertura) : '');
    var acciones = [el('a', { class: 'sg-accion', href: enlace + '&vista=1', target: '_blank', rel: 'noopener', text: 'Ver como el cliente' })];
    if (c.estado === 'vigente') {
      var copiar = el('button', { type: 'button', class: 'btn-link', text: 'Copiar enlace' });
      copiar.addEventListener('click', function () {
        navigator.clipboard.writeText(enlace).then(
          function () { mensaje('cotizacion-msg', 'Enlace copiado. Quien lo tenga puede ver y aceptar la cotización.', 'ok'); },
          function () { mensaje('cotizacion-msg', 'No se pudo copiar. El enlace es: ' + enlace, 'error'); });
      });
      acciones.push(copiar);
    }
    if (c.estado === 'vigente' || c.estado === 'vencida') {
      var anular = el('button', { type: 'button', class: 'btn-link btn-peligro', text: 'Anular' });
      anular.addEventListener('click', function () { anularCotizacion(c); });
      acciones.push(anular);
    }
    return el('li', null, [
      el('div', { class: 'card-head' }, [el('strong', { text: 'N° ' + c.numero }), el('span', { class: 'badge ' + e[1], text: e[0] })]),
      el('p', { text: fmtPesos.format(c.monto) }),
      c.estado === 'aceptada' ? el('p', null, [el('b', { text: 'Aceptada por ' + c.aceptada_por }), ' el ' + fechaHora(c.aceptada_at)]) : null,
      el('p', { text: abierta }),
      el('p', { class: 'muted', text: 'Enviada el ' + fechaHora(c.created_at) + ' · ' + (c.estado === 'vencida' ? 'venció' : 'válida hasta') + ' el ' + fechaSimple(c.vence) }),
      el('div', { class: 'sg-acciones' }, acciones)
    ]);
  }

  function anularCotizacion(c) {
    var dlg = $('dlg-anular');
    $('anular-texto').textContent = 'El cliente ya no podrá aceptar la cotización N° ' + c.numero + '. No se puede deshacer, pero puedes enviar una nueva.';
    dlg.returnValue = '';
    dlg.addEventListener('close', async function () {
      if (dlg.returnValue !== 'ok') return;
      var r = await db.from('cotizaciones').update({ anulada_at: new Date().toISOString() }).eq('id', c.id);
      mensaje('cotizacion-msg', r.error ? textoError(r.error) : 'Cotización N° ' + c.numero + ' anulada.', r.error ? 'error' : 'ok');
      if (!leadActual) return;
      cargarCotizaciones();
      cargarSeguimientoFicha();
    }, { once: true });
    dlg.showModal();
  }

  // ---------- Embudo (kanban) ----------
  var filtrosEmbudo = $('filtros-embudo');
  opciones(filtrosEmbudo.origen, ORIGENES.concat([[SIN_ORIGEN, 'Sin registrar']]));
  var leadsEmbudo = [], seguimientoEmbudo = null, consultaEmbudo = 0, tBusquedaEmbudo = null;

  filtrosEmbudo.addEventListener('input', function (e) {
    clearTimeout(tBusquedaEmbudo);
    tBusquedaEmbudo = setTimeout(e.target.name === 'q' ? pintarEmbudo : cargarEmbudo, e.target.name === 'q' ? 150 : 0);
  });
  filtrosEmbudo.addEventListener('submit', function (e) { e.preventDefault(); });

  async function cargarEmbudo() {
    var id = ++consultaEmbudo;
    var q = db.from('leads')
      .select('id,nombre,empresa,estado,origen,monto_estimado,probabilidad,proxima_accion,fecha_proxima_accion,updated_at')
      .order('updated_at', { ascending: false })
      .limit(1000);
    q = filtrarOrigen(q, filtrosEmbudo.origen.value);
    if (!filtrosEmbudo.cerrados.checked) {
      var limite = new Date(Date.now() - 90 * 864e5).toISOString();
      q = q.or('estado.not.in.(ganado,perdido),updated_at.gte.' + limite);
    }
    $('resumen-embudo').textContent = 'Cargando…';
    var rs = await Promise.all([q, seguimiento.leer()]), r = rs[0];
    if (id !== consultaEmbudo) return;
    if (r.error) { $('resumen-embudo').textContent = textoError(r.error); return; }
    leadsEmbudo = r.data;
    seguimientoEmbudo = rs[1]; // null si falló: el embudo se muestra igual, sin avisos
    pintarEmbudo();
  }

  function normalizar(t) { return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

  function pintarEmbudo() {
    var tablero = $('kanban');
    tablero.textContent = '';
    var abiertos = 0, pipeline = 0, ponderado = 0, hoy = hoyYMD();
    var texto = normalizar(filtrosEmbudo.q.value.trim());
    var visibles = !texto ? leadsEmbudo : leadsEmbudo.filter(function (l) {
      return normalizar(l.nombre + ' ' + (l.empresa || '')).indexOf(texto) >= 0;
    });
    ESTADOS.forEach(function (e) {
      var estado = e[0];
      var items = visibles.filter(function (l) { return l.estado === estado; });
      var suma = items.reduce(function (t, l) { return t + (Number(l.monto_estimado) || 0); }, 0);
      if (estado !== 'ganado' && estado !== 'perdido') {
        abiertos += items.length;
        pipeline += suma;
        items.forEach(function (l) { ponderado += (Number(l.monto_estimado) || 0) * (l.probabilidad == null ? 0 : l.probabilidad) / 100; });
      }
      var col = el('section', { class: 'columna', 'data-estado': estado, 'aria-label': e[1] }, [
        el('div', { class: 'col-head' }, [
          badge(estado),
          el('span', { class: 'col-totales', text: items.length + (items.length === 1 ? ' lead' : ' leads') + (suma ? ' · ' + fmtPesos.format(suma) : '') })
        ])
      ]);
      items.forEach(function (l) { col.appendChild(tarjeta(l, hoy)); });
      col.addEventListener('dragover', function (ev) { ev.preventDefault(); col.classList.add('sobre'); });
      col.addEventListener('dragleave', function (ev) { if (!col.contains(ev.relatedTarget)) col.classList.remove('sobre'); });
      col.addEventListener('drop', function (ev) {
        ev.preventDefault();
        col.classList.remove('sobre');
        var leadId = ev.dataTransfer.getData('text/plain');
        if (leadId) moverLead(leadId, estado);
      });
      tablero.appendChild(col);
    });
    $('resumen-embudo').textContent = abiertos + (abiertos === 1 ? ' lead abierto' : ' leads abiertos') +
      ' · embudo ' + fmtPesos.format(pipeline) + ' · ponderado por probabilidad ' + fmtPesos.format(Math.round(ponderado));
    var pendientes = visibles.filter(function (l) {
      var s = seguimientoEmbudo && seguimientoEmbudo[l.id];
      return s && s.tipo && !s.pospuesta_hasta && l.estado !== 'ganado' && l.estado !== 'perdido';
    }).length;
    if (pendientes) $('resumen-embudo').textContent += ' · ' + pendientes + ' por contactar';
  }

  // Con algo pendiente: aviso, sugerencia y acciones. Sin pendientes: solo una línea con la situación.
  function avisoTarjeta(l) {
    var s = seguimientoEmbudo && seguimientoEmbudo[l.id];
    if (!s || l.estado === 'ganado' || l.estado === 'perdido') return null;
    if (!s.tipo || s.pospuesta_hasta) return el('div', { class: 'muted sg-quieto', text: s.situacion });
    return seguimiento.bloque(s, function (texto) {
      cargarEmbudo().then(function () { mensaje('embudo-msg', texto, 'ok'); });
    });
  }

  function tarjeta(l, hoy) {
    var vencida = l.fecha_proxima_accion && l.fecha_proxima_accion < hoy && l.estado !== 'ganado' && l.estado !== 'perdido';
    var sel = el('select', { 'aria-label': 'Mover ' + l.nombre + ' a otra etapa' });
    opciones(sel, ESTADOS);
    sel.value = l.estado;
    sel.addEventListener('change', function () { moverLead(l.id, sel.value); });
    var card = el('article', { class: 'tarjeta', draggable: 'true', 'data-id': l.id }, [
      el('a', { href: '#/lead/' + l.id, text: l.nombre }),
      l.empresa ? el('div', { class: 'muted', text: l.empresa }) : null,
      l.monto_estimado != null ? el('div', { class: 'monto', text: fmtPesos.format(l.monto_estimado) + (l.probabilidad != null ? ' · prob. ' + etiqueta(PROBABILIDADES, nivelProbabilidad(l.probabilidad)).toLowerCase() : '') }) : null,
      l.proxima_accion || l.fecha_proxima_accion
        ? el('div', { class: vencida ? 'vencida' : 'muted', text: (l.proxima_accion || 'Próxima acción') + (l.fecha_proxima_accion ? ' · ' + fechaSimple(l.fecha_proxima_accion) : '') })
        : null,
      avisoTarjeta(l),
      sel
    ]);
    card.addEventListener('dragstart', function (ev) {
      ev.dataTransfer.setData('text/plain', l.id);
      ev.dataTransfer.effectAllowed = 'move';
      card.classList.add('arrastrando');
    });
    card.addEventListener('dragend', function () { card.classList.remove('arrastrando'); });
    return card;
  }

  function pedirMotivo(lead) {
    return new Promise(function (resolve) {
      var dlg = $('dlg-perdido'), f = $('form-perdido');
      $('perdido-lead').textContent = lead.nombre + (lead.empresa ? ' · ' + lead.empresa : '');
      f.motivo.value = '';
      dlg.returnValue = '';
      dlg.addEventListener('close', function cerrar() {
        dlg.removeEventListener('close', cerrar);
        var motivo = f.motivo.value.trim();
        resolve(dlg.returnValue === 'ok' && motivo ? motivo : null);
      });
      dlg.showModal();
      f.motivo.focus();
    });
  }

  async function moverLead(id, estado) {
    var lead = leadsEmbudo.find(function (l) { return l.id === id; });
    if (!lead || lead.estado === estado) return;
    var cambios = { estado: estado };
    if (estado === 'perdido') {
      var motivo = await pedirMotivo(lead);
      if (!motivo) { pintarEmbudo(); return; }
      cambios.motivo_perdida = motivo;
    } else if (lead.estado === 'perdido') {
      cambios.motivo_perdida = null;
    }
    var anterior = lead.estado;
    lead.estado = estado;
    pintarEmbudo();
    var r = await db.from('leads').update(cambios).eq('id', id).select('id,estado,updated_at').single();
    if (r.error) {
      lead.estado = anterior;
      pintarEmbudo();
      $('resumen-embudo').textContent = textoError(r.error);
      return;
    }
    lead.updated_at = r.data.updated_at;
    // La sugerencia y el plazo dependen de la etapa.
    var nuevos = await seguimiento.leer();
    if (nuevos) { seguimientoEmbudo = nuevos; pintarEmbudo(); }
  }

  // ---------- Arranque ----------
  db.auth.getSession().then(function (r) { iniciar(r.data.session); });
  // ---------- WhatsApp en la ficha (agente IA) ----------
  async function cargarWhatsapp() {
    if (!leadActual) return;
    var id = leadActual.id;
    var r = await db.from('whatsapp_conversacion').select('created_at,autor,texto,plantilla')
      .eq('lead_id', id).order('created_at', { ascending: false }).limit(100);
    if (!leadActual || leadActual.id !== id) return;
    var chat = $('chat');
    chat.textContent = '';
    if (r.error) { chat.appendChild(el('p', { class: 'muted', text: textoError(r.error) })); }
    else if (!r.data.length) { chat.appendChild(el('p', { class: 'muted', text: 'Sin mensajes de WhatsApp todavía.' })); }
    else {
      r.data.slice().reverse().forEach(function (m) {
        chat.appendChild(el('div', { class: 'burbuja b-' + m.autor }, [
          el('div', { class: 'burbuja-meta', text: (AUTORES_CHAT[m.autor] || m.autor) + ' · ' + fechaHora(m.created_at) }),
          el('div', { class: 'burbuja-texto', text: m.texto || '' })
        ]));
      });
      chat.scrollTop = chat.scrollHeight;
    }
    var ultimoCliente = (r.data || []).find(function (m) { return m.autor === 'cliente'; });
    var abierta = ultimoCliente && (Date.now() - new Date(ultimoCliente.created_at).getTime() < 24 * 3600 * 1000);
    $('form-responder').hidden = !abierta;
    pintarAgente(abierta, !!ultimoCliente);
    $('form-plantilla').hidden = !!abierta;
    if (!abierta) await cargarPlantilla();
  }

  // Sin mensajes del cliente en 24 h, Meta solo permite el mensaje de seguimiento aprobado.
  // Si no se puede enviar, se explica por qué y se ofrece llamar o enviar un correo.
  var plantillaLead = null, plantillaTexto = '';
  async function cargarPlantilla() {
    var lead = leadActual;
    if (plantillaLead === lead.id) return; // ya consultada en esta ficha
    plantillaLead = lead.id;
    $('plantilla-envio').hidden = true;
    $('plantilla-info').textContent = 'Revisando si se le puede escribir…';
    var alt = $('plantilla-alternativas');
    alt.textContent = '';
    if (lead.telefono) alt.appendChild(el('a', { class: 'sg-accion', href: 'tel:' + lead.telefono.replace(/[^+\d]/g, ''), text: 'Llamar' }));
    if (lead.correo) alt.appendChild(el('a', { class: 'sg-accion', href: '/panel/documentos.html?lead=' + lead.id + '&plantilla=seguimiento', text: 'Preparar correo' }));
    var p, falla;
    try { p = await llamarResponder({ accion: 'consultar', lead_id: lead.id }); } catch (err) { falla = err.message; }
    if (!leadActual || leadActual.id !== lead.id) return;
    var puede = p && p.numero && (p.estado === 'APPROVED' || p.estado === 'DESCONOCIDO');
    var info;
    if (falla) { info = 'No se pudo revisar si se le puede escribir por WhatsApp: ' + falla; plantillaLead = null; }
    else if (!p.numero) info = 'Falta su teléfono o está incompleto. Corrígelo en la ficha para escribirle por WhatsApp.';
    else if (p.estado === 'APPROVED') info = 'Puedes enviarle este mensaje, aprobado por Meta. Cuando responda, podrás escribirle libremente.';
    else if (p.estado === 'DESCONOCIDO') info = 'No pudimos confirmar si Meta ya aprobó este mensaje. Puedes intentar el envío: si no sale, te avisamos aquí.';
    else if (p.estado === 'PENDING' || p.estado === 'NO_EXISTE') info = 'Todavía no se le puede escribir por WhatsApp: Meta debe aprobar antes el mensaje de seguimiento. Mientras tanto:';
    else info = 'Meta no permite enviar el mensaje de seguimiento por ahora (estado: ' + p.estado + '). Mientras tanto:';
    $('plantilla-info').textContent = info;
    $('plantilla-envio').hidden = !puede;
    if (puede) {
      plantillaTexto = p.texto;
      $('form-plantilla').tema.value = p.tema;
      pintarPrevia();
    }
  }
  function pintarPrevia() {
    $('plantilla-previa').textContent = plantillaTexto.split('{{2}}').join($('form-plantilla').tema.value.trim().replace(/[.\s]+$/, '') || '…');
  }
  $('form-plantilla').tema.addEventListener('input', pintarPrevia);

  async function llamarResponder(cuerpo) {
    var s = await db.auth.getSession();
    var token = s.data.session && s.data.session.access_token;
    var resp = await fetch('/api/responder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(cuerpo)
    });
    var datos = await resp.json().catch(function () { return {}; });
    if (!resp.ok || !datos.ok) throw new Error(datos.error || ('Error ' + resp.status));
    return datos;
  }

  // Envía y actualiza la ficha sin tocar lo que Felipe tenga a medio escribir en ella.
  async function enviarWhatsapp(boton, cuerpo, alEnviar) {
    var lead = leadActual;
    boton.disabled = true;
    mensaje('responder-msg', 'Enviando…');
    try {
      var d = await llamarResponder(Object.assign({ lead_id: lead.id }, cuerpo));
      window.dispatchEvent(new Event('hz-alertas-cambio'));
      if (!leadActual || leadActual.id !== lead.id) return;
      lead = leadActual;
      if (d.proxima) {
        lead.fecha_proxima_accion = d.proxima;
        $('form-lead').fecha_proxima_accion.value = d.proxima;
      }
      alEnviar(lead);
      mensaje('responder-msg', 'Enviado desde el número de Hito Zero.' + (d.aviso ? ' ' + d.aviso : ''), 'ok');
      cargarWhatsapp();
      cargarHistorial();
      cargarSeguimientoFicha();
    } catch (err) {
      if (leadActual && leadActual.id === lead.id) mensaje('responder-msg', 'No se pudo enviar: ' + err.message, 'error');
    } finally {
      boton.disabled = false;
    }
  }

  $('form-plantilla').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, tema = f.tema.value.trim();
    if (!leadActual || $('plantilla-envio').hidden) return;
    if (!tema) { mensaje('responder-msg', 'Escribe sobre qué le escribes.', 'error'); return; }
    enviarWhatsapp(f.querySelector('button'), { accion: 'plantilla', tema: tema }, function () {
      $('plantilla-envio').hidden = true;
      $('plantilla-info').textContent = 'Mensaje enviado. Cuando responda, podrás escribirle libremente.';
    });
  });

  function pintarAgente(abierta, hayMensajes) {
    var activo = leadActual.agente_activo !== false;
    $('btn-agente').textContent = activo ? 'Pausar asistente' : 'Reactivar asistente';
    var t = activo ? 'La asistente IA responde a este cliente.' : 'Asistente pausada en este cliente' +
      (leadActual.agente_motivo ? ': ' + leadActual.agente_motivo : '') + '. Respondes tú.';
    if (hayMensajes && !abierta) t += ' Pasaron más de 24 h desde su último mensaje: hasta que vuelva a escribir, WhatsApp solo permite el mensaje de seguimiento.';
    $('agente-estado').textContent = t;
  }

  $('btn-agente').addEventListener('click', async function () {
    if (!leadActual) return;
    var activar = leadActual.agente_activo === false;
    var cambios = { agente_activo: activar, agente_motivo: activar ? null : 'Pausada por Felipe desde el panel' };
    this.disabled = true;
    var r = await db.from('leads').update(cambios).eq('id', leadActual.id).select().maybeSingle();
    this.disabled = false;
    if (r.error) { mensaje('responder-msg', textoError(r.error), 'error'); return; }
    leadActual = r.data;
    cargarWhatsapp();
  });

  $('form-responder').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!leadActual) return;
    var f = e.target, texto = f.texto.value.trim(), pausar = f.pausar.checked;
    if (!texto) { mensaje('responder-msg', 'Escribe el mensaje.', 'error'); return; }
    enviarWhatsapp(f.querySelector('button'), { texto: texto, pausar: pausar }, function (lead) {
      f.texto.value = '';
      if (pausar) { lead.agente_activo = false; lead.agente_motivo = 'Felipe respondió personalmente'; }
    });
  });

  // La conversación se actualiza sola mientras la ficha está abierta.
  setInterval(function () {
    if (leadActual && !modoNuevo && !$('vista-ficha').hidden && document.visibilityState === 'visible') cargarWhatsapp();
  }, 15000);

  // ---------- Eliminar lead (con confirmación) ----------
  $('btn-eliminar').addEventListener('click', function () {
    if (!leadActual) return;
    var lead = leadActual, dlg = $('dlg-eliminar');
    $('eliminar-lead').textContent = '¿Eliminar a ' + lead.nombre + (lead.empresa ? ' (' + lead.empresa + ')' : '') + '?';
    dlg.returnValue = '';
    dlg.addEventListener('close', async function cerrar() {
      dlg.removeEventListener('close', cerrar);
      if (dlg.returnValue !== 'ok') return;
      mensaje('lead-msg', 'Eliminando…');
      var r = await db.from('leads').delete().eq('id', lead.id);
      if (r.error) { mensaje('lead-msg', textoError(r.error), 'error'); return; }
      leadActual = null;
      location.hash = '#/';
    });
    dlg.showModal();
  });

  // ---------- Vista Asistente: gasto y controles ----------
  var fmtUsd = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var formAsis = $('form-asistente');

  async function cargarAsistente() {
    mensaje('asistente-msg', '');
    var rs = await Promise.all([
      db.from('agente_config').select('*').eq('id', 1).maybeSingle(),
      db.rpc('agente_gasto_mes'),
      db.from('agente_uso').select('lead_id', { count: 'exact', head: true }).gte('created_at', inicioMesIso()),
      db.from('reuniones').select('id,fecha,tipo,meet_url,confirmada,agendada_por,leads(id,nombre,empresa)')
        .eq('estado', 'agendada').gte('fecha', new Date(Date.now() - 3600000).toISOString()).order('fecha').limit(10),
      db.from('whatsapp_conversacion').select('lead_id,created_at,autor,texto,leads(nombre,empresa,agente_activo)')
        .order('created_at', { ascending: false }).limit(200)
    ]);
    var cfg = rs[0], gasto = rs[1];
    if (cfg.error || !cfg.data) { mensaje('asistente-msg', cfg.error ? textoError(cfg.error) : 'Falta la configuración.', 'error'); return; }
    var c = cfg.data;
    formAsis.activo.checked = !!c.activo;
    formAsis.tope_mensual_usd.value = c.tope_mensual_usd;
    formAsis.modelo.value = c.modelo;
    var badgeEl = $('asis-estado');
    badgeEl.textContent = c.activo ? 'Encendida' : 'Apagada';
    badgeEl.className = 'badge ' + (c.activo ? 'e-ganado' : 'e-perdido');

    var usado = gasto.error ? null : Number(gasto.data || 0);
    var tope = Number(c.tope_mensual_usd);
    var pct = usado == null ? 0 : Math.min(100, Math.round(usado / tope * 100));
    $('asis-gasto').textContent = usado == null ? '—' : fmtUsd.format(usado);
    $('asis-gasto-sub').textContent = ' de ' + fmtUsd.format(tope) + ' este mes (' + pct + '%)';
    $('asis-barra').setAttribute('aria-valuenow', pct);
    $('asis-barra-fill').style.width = pct + '%';
    $('asis-barra-fill').className = pct >= 80 ? 'alto' : '';
    $('asis-detalle').textContent = (rs[2].count || 0) + ' llamadas a Claude este mes. Se reinicia el día 1 (hora de Chile).';

    var lr = $('asis-reuniones');
    lr.textContent = '';
    if (rs[3].error) lr.appendChild(el('li', { text: textoError(rs[3].error) }));
    else if (!rs[3].data.length) lr.appendChild(el('li', { class: 'muted', text: 'No hay reuniones agendadas.' }));
    else rs[3].data.forEach(function (m) {
      lr.appendChild(el('li', null, [
        el('div', null, [el('strong', { text: fechaHora(m.fecha) }), el('span', { class: 'muted', text: (m.confirmada ? ' · confirmada' : ' · sin confirmar') })]),
        m.leads ? el('p', null, [el('a', { href: '#/lead/' + m.leads.id, text: m.leads.nombre + (m.leads.empresa ? ' · ' + m.leads.empresa : '') })]) : null,
        m.meet_url ? el('p', null, [el('a', { href: m.meet_url, target: '_blank', rel: 'noopener', text: 'Google Meet' })]) : null
      ]));
    });

    var lc = $('asis-conversaciones');
    lc.textContent = '';
    if (rs[4].error) { lc.appendChild(el('li', { text: textoError(rs[4].error) })); return; }
    var vistos = {}, n = 0;
    rs[4].data.forEach(function (m) {
      if (vistos[m.lead_id] || n >= 12 || !m.leads) return;
      vistos[m.lead_id] = true; n++;
      lc.appendChild(el('li', null, [
        el('div', null, [
          el('a', { href: '#/lead/' + m.lead_id, text: m.leads.nombre + (m.leads.empresa ? ' · ' + m.leads.empresa : '') }),
          el('span', { class: 'muted', text: ' · ' + fechaHora(m.created_at) + (m.leads.agente_activo === false ? ' · pausada' : '') })
        ]),
        el('p', { class: 'muted', text: (AUTORES_CHAT[m.autor] || m.autor) + ': ' + String(m.texto || '').slice(0, 140) })
      ]));
    });
    if (!n) lc.appendChild(el('li', { class: 'muted', text: 'Sin conversaciones todavía.' }));
  }

  function inicioMesIso() {
    var hoy = hoyYMD();
    return inicioDia(hoy.slice(0, 8) + '01', 0);
  }

  // ---------- Simulador de la asistente (no envía nada por WhatsApp) ----------
  var simHistorial = [];
  function pintarSim() {
    var chat = $('sim-chat');
    chat.textContent = '';
    if (!simHistorial.length) chat.appendChild(el('p', { class: 'muted', text: 'Escribe el primer mensaje del cliente.' }));
    simHistorial.forEach(function (m) {
      var hijos = [el('div', { class: 'burbuja-meta', text: m.autor === 'cliente' ? 'Cliente (tú)' : 'Asistente' }),
        el('div', { class: 'burbuja-texto', text: m.texto })];
      if (m.opciones && m.opciones.length) {
        // Así se ve la lista para tocar en WhatsApp: cada opción se puede elegir.
        hijos.push(el('div', { class: 'sim-opciones' }, m.opciones.map(function (t) {
          return el('button', { type: 'button', class: 'sim-opcion', text: '○ ' + t, 'data-opcion': t });
        })));
      }
      if (m.herramientas && m.herramientas.length) {
        hijos.push(el('div', { class: 'burbuja-meta', text: 'Usó: ' + m.herramientas.map(function (h) { return h.nombre; }).join(', ') }));
      }
      chat.appendChild(el('div', { class: 'burbuja ' + (m.autor === 'cliente' ? 'b-cliente' : 'b-agente') }, hijos));
    });
    chat.scrollTop = chat.scrollHeight;
  }
  pintarSim();
  $('sim-chat').addEventListener('click', function (e) {
    var b = e.target.closest('.sim-opcion');
    if (!b) return;
    var f = $('form-simular');
    f.texto.value = b.getAttribute('data-opcion');
    f.requestSubmit();
  });
  $('sim-reiniciar').addEventListener('click', function () { simHistorial = []; pintarSim(); mensaje('sim-msg', ''); });

  $('form-simular').addEventListener('submit', async function (e) {
    e.preventDefault();
    var f = e.target, texto = f.texto.value.trim();
    if (!texto) { mensaje('sim-msg', 'Escribe el mensaje.', 'error'); return; }
    var boton = f.querySelector('button');
    boton.disabled = true;
    simHistorial.push({ autor: 'cliente', texto: texto });
    f.texto.value = '';
    pintarSim();
    mensaje('sim-msg', 'La asistente está escribiendo…');
    try {
      var s = await db.auth.getSession();
      var token = s.data.session && s.data.session.access_token;
      var resp = await fetch('/api/simular', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ mensajes: simHistorial.map(function (m) { return { autor: m.autor, texto: m.texto }; }) })
      });
      var datos = await resp.json().catch(function () { return {}; });
      if (!resp.ok || !datos.ok) throw new Error(datos.error || ('Error ' + resp.status));
      simHistorial.push({ autor: 'agente', texto: datos.respuesta, opciones: datos.opciones, herramientas: datos.herramientas });
      pintarSim();
      mensaje('sim-msg', 'Costo de esta respuesta: ' + fmtUsd.format(datos.costo) + ' · ' + datos.modelo, 'ok');
    } catch (err) {
      simHistorial.pop();
      f.texto.value = texto;
      pintarSim();
      mensaje('sim-msg', err.message, 'error');
    } finally {
      boton.disabled = false;
    }
  });

  formAsis.addEventListener('submit', async function (e) {
    e.preventDefault();
    var tope = Number(formAsis.tope_mensual_usd.value);
    if (!(tope >= 1 && tope <= 500)) { mensaje('asistente-msg', 'El tope debe estar entre US$1 y US$500.', 'error'); return; }
    var boton = formAsis.querySelector('button');
    boton.disabled = true;
    var r = await db.from('agente_config').update({
      activo: formAsis.activo.checked, tope_mensual_usd: tope, modelo: formAsis.modelo.value
    }).eq('id', 1);
    boton.disabled = false;
    if (r.error) { mensaje('asistente-msg', textoError(r.error), 'error'); return; }
    await cargarAsistente();
    mensaje('asistente-msg', 'Guardado.', 'ok');
  });
})();
