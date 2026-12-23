// Respaldo de datos (hitozero.cl/panel/respaldo.html): activar, ver estado, comprobar y recuperar copias.
// La lógica de cifrado está en respaldo-nucleo.js y la de la base en la migración 0026.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var nucleo = window.HZRespaldo;
  // Nombres para las tablas que Felipe reconoce; las demás se muestran con su nombre técnico.
  var NOMBRES = {
    leads: 'Leads', clientes: 'Clientes', proyectos: 'Proyectos', entregas: 'Entregas', cobros: 'Cobros', abonos: 'Abonos', actividades: 'Historial de actividades', reuniones: 'Reuniones',
    whatsapp_mensajes: 'Mensajes de WhatsApp', whatsapp_conversacion: 'Conversaciones de WhatsApp',
    documentos_enviados: 'Documentos enviados', marketing_piezas: 'Publicaciones de marketing',
    marketing_contactos: 'Contactos de marketing', cargos: 'Costos', suscripciones: 'Suscripciones',
    eventos_web: 'Clics de la web', administradores: 'Usuarios del panel'
  };

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var fmt = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', dateStyle: 'medium', timeStyle: 'short' });
  var codigo = null, abierta = null, desde = null;

  function mensaje(id, t, tipo) { var m = $(id); m.textContent = t || ''; m.className = 'msg' + (tipo ? ' ' + tipo : ''); }
  function celda(contenido, clase) {
    var td = document.createElement('td');
    if (clase) td.className = clase;
    td.append(contenido);
    return td;
  }

  // ---------- Estado ----------
  async function cargarEstado() {
    var r = await db.rpc('respaldo_estado');
    if (r.error) throw new Error(r.error.message);
    var e = r.data, p = $('rp-estado');
    if (!e.configurado) p.textContent = 'Todavía no está activado: hoy tus datos no tienen copia.';
    else if (!e.ultima) p.textContent = 'Clave creada. Falta la primera copia.';
    else p.textContent = (e.atrasado ? 'Atrasado. ' : 'Al día. ') + 'Última copia: ' + fmt.format(new Date(e.ultima)) + ', con ' + e.filas + ' registros. Se hace cada noche.';
    if (e.archivos_fuera) p.textContent += ' Hay ' + e.archivos_fuera + ' archivos adjuntos que no entran en la copia: avísale a Claude.';
    p.classList.toggle('rp-alerta', !e.configurado || e.atrasado || !!e.archivos_fuera);
    return e;
  }

  // ---------- Activación ----------
  var formClave = $('form-clave');
  function mostrarActivacion() {
    $('rp-activar').hidden = false;
    $('rp-cambiar').hidden = true;
    formClave.clave.value = nucleo.claveSegura();
  }
  $('btn-cambiar').addEventListener('click', function () {
    mostrarActivacion();
    mensaje('clave-msg', 'Las copias que ya tienes se siguen abriendo con la clave anterior: no la borres.');
  });
  $('btn-generar').addEventListener('click', function () {
    formClave.clave.value = nucleo.claveSegura();
    formClave.guardada.checked = false;
  });

  formClave.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var boton = formClave.querySelector('[type=submit]');
    boton.disabled = true;
    mensaje('clave-msg', 'Creando llaves…');
    try {
      var clave = formClave.clave.value.trim(); // al abrir también se quitan los espacios
      var plantilla = await fetch('/panel/respaldo-drive.txt?v=1');
      if (!plantilla.ok) throw new Error('no se pudo cargar el código de Google Drive');
      plantilla = await plantilla.text();
      if (clave.length < 16) throw new Error('la clave debe tener al menos 16 caracteres');
      var ll = await nucleo.crearLlaves(clave);
      var r = await db.rpc('respaldo_configurar', { p_publica: ll.publica, p_privada: ll.privada, p_token_hash: ll.tokenHash });
      if (r.error) throw new Error(r.error.message);
      desde = Date.now();
      codigo = plantilla.replace('__API__', SUPABASE_URL).replace('__LLAVE__', SUPABASE_KEY).replace('__TOKEN__', ll.token);
      // Como contraseña, para que el navegador ofrezca guardarla.
      formClave.clave.type = 'password';
      formClave.clave.readOnly = true;
      $('btn-generar').hidden = true;
      ['paso-codigo', 'paso-google', 'paso-ejecutar'].forEach(function (id) { $(id).classList.remove('rp-espera'); });
      $('btn-copiar').disabled = $('btn-comprobar').disabled = false;
      mensaje('clave-msg', 'Clave lista. Sigue con el paso 2.', 'ok');
      cargarEstado().catch(function () { /* el estado se vuelve a leer en el paso 4 */ });
    } catch (e) {
      boton.disabled = false;
      mensaje('clave-msg', 'No se pudo activar: ' + e.message, 'error');
    }
  });

  $('btn-copiar').addEventListener('click', async function () {
    try {
      await navigator.clipboard.writeText(codigo);
      mensaje('copiar-msg', 'Copiado. Pégalo en Google.', 'ok');
    } catch (e) { mensaje('copiar-msg', 'El navegador no permitió copiar. Vuelve a presionar el botón.', 'error'); }
  });

  $('btn-comprobar').addEventListener('click', async function () {
    try {
      var e = await cargarEstado();
      if (e.ultima && new Date(e.ultima).getTime() > desde - 60000) mensaje('comprobar-msg', 'Llegó. Ahora ábrela abajo para comprobar tu clave.', 'ok');
      else mensaje('comprobar-msg', 'Aún no llega. Si Google mostró un error, cópiaselo a Claude.', 'error');
    } catch (err) { mensaje('comprobar-msg', err.message, 'error'); }
  });

  // Evita perder el código a mitad de camino.
  window.addEventListener('beforeunload', function (ev) {
    if (codigo && !$('comprobar-msg').classList.contains('ok')) ev.preventDefault();
  });

  // ---------- Abrir una copia ----------
  var formAbrir = $('form-abrir');
  formAbrir.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var boton = formAbrir.querySelector('button');
    boton.disabled = true;
    $('rp-contenido').hidden = true;
    abierta = null;
    mensaje('abrir-msg', 'Abriendo…');
    try {
      var datos = await nucleo.abrir(await formAbrir.archivo.files[0].text(), formAbrir.clave.value.trim());
      var r = await db.rpc('respaldo_conteo');
      if (r.error) throw new Error(r.error.message);
      mostrarContenido(datos, r.data);
      abierta = datos;
      formAbrir.clave.value = '';
      mensaje('abrir-msg', 'La copia se abrió bien y tu clave funciona.', 'ok');
    } catch (e) { mensaje('abrir-msg', e.message, 'error'); }
    boton.disabled = false;
  });

  // Primero lo que Felipe reconoce, en el orden de NOMBRES.
  function orden(t) { var i = Object.keys(NOMBRES).indexOf(t); return i < 0 ? 99 : i; }

  function mostrarContenido(datos, hoy) {
    var cuerpo = $('rp-filas');
    cuerpo.textContent = '';
    var tablas = Object.keys(datos.tablas).sort(function (a, b) {
      return orden(a) - orden(b) || a.localeCompare(b);
    });
    tablas.forEach(function (t) {
      var n = datos.tablas[t].filas.length, ahora = t in hoy ? hoy[t] : null;
      var c = document.createElement('input');
      c.type = 'checkbox'; c.value = t; c.checked = true;
      c.setAttribute('aria-label', 'Recuperar ' + (NOMBRES[t] || t));
      var tr = document.createElement('tr');
      tr.append(celda(c), celda(NOMBRES[t] || t), celda(String(n), 'num'),
        celda(ahora === null ? 'No existe' : String(ahora), 'num' + (ahora === null || ahora < n ? ' falta' : '')));
      cuerpo.append(tr);
    });
    $('rp-resumen').textContent = 'Copia del ' + fmt.format(new Date(datos.generado_en)) + '\nEn rojo, lo que hoy tiene menos registros que en la copia.';
    $('rp-contenido').hidden = false;
  }

  $('form-sql').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var tablas = Array.from(document.querySelectorAll('#rp-filas input:checked'), function (c) { return c.value; });
    if (!abierta || !tablas.length) { mensaje('sql-msg', 'Elige al menos un tipo de datos.', 'error'); return; }
    var url = URL.createObjectURL(new Blob([nucleo.armarSql(abierta, tablas, this.modo.value)], { type: 'text/plain' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = 'recuperar-hitozero-' + abierta.generado_en.slice(0, 10) + '.sql.txt';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    mensaje('sql-msg', 'Descargado.', 'ok');
  });

  // ---------- Inicio ----------
  async function iniciar() {
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) { location.replace('/panel/'); return; }
    var admin = await db.from('administradores').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (admin.error || !admin.data) { location.replace('/panel/'); return; }
    $('usuario').textContent = session.user.email;
    $('cargando').hidden = true;
    $('vista-respaldo').hidden = false;
    var e = await cargarEstado();
    if (e.ultima) $('rp-cambiar').hidden = false; else mostrarActivacion();
  }

  $('btn-salir').addEventListener('click', async function () { await db.auth.signOut(); location.replace('/panel/'); });
  db.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') location.replace('/panel/'); });

  iniciar().catch(function (e) {
    $('cargando').hidden = true;
    $('vista-respaldo').hidden = false;
    $('rp-estado').textContent = '';
    mensaje('rp-msg', 'Error al cargar: ' + e.message, 'error');
  });
})();
