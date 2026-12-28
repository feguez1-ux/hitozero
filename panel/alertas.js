// Alertas comerciales (hitozero.cl/panel/alertas.html).
// Las calcula la base (función alertas_activas, migración 0018), y /api/alertas suma las reuniones
// creadas directamente en Google Calendar: aquí solo se muestran,
// se registran, se posponen o se resuelven. Misma sesión y control de acceso que el resto del panel.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TZ = 'America/Santiago';
  var DIA = 86400000;

  // Orden de urgencia en pantalla.
  var TIPOS = [
    { id: 'whatsapp', titulo: 'WhatsApp sin responder', ayuda: 'El cliente escribió y nadie le ha contestado. Respóndele desde su ficha.' },
    { id: 'reunion_proxima', titulo: 'Reuniones próximas', ayuda: 'Las de tu Google Calendar y las de tus clientes. Si tiene ficha, revísala antes de entrar.' },
    { id: 'seguimiento', titulo: 'Seguimientos vencidos o para hoy', ayuda: 'Los agendaste tú, o quedaron agendados al registrar un contacto.' },
    { id: 'retomar', titulo: 'Clientes por retomar', ayuda: 'No tienen próxima acción agendada y pasó el plazo de su etapa.' },
    { id: 'cobro_vencido', titulo: 'Cobros vencidos', ayuda: 'Pasó la fecha y queda saldo. Abre el proyecto para registrar el pago o preparar el recordatorio.' },
    { id: 'cobro_por_vencer', titulo: 'Cobros por vencer', ayuda: 'Vencen en los próximos días.' },
    { id: 'entrega', titulo: 'Entregas de proyectos', ayuda: 'Atrasadas o con fecha comprometida cerca.' },
    { id: 'ganado_sin_proyecto', titulo: 'Ganados sin proyecto', ayuda: 'Pásalos a cliente para llevar sus entregas y cobros.' },
    { id: 'reunion_sin_resultado', titulo: 'Reuniones sin resultado', ayuda: 'Ya pasaron: indica si se realizaron.' }
  ];
  // Avisos que se resuelven en Clientes. La clave de los tres primeros es "tipo:proyecto:…".
  var DE_PROYECTO = ['cobro_vencido', 'cobro_por_vencer', 'entrega'];
  function enlace(a) {
    if (!a.lead_id) return a.enlace; // reunión de Google sin ficha: abre el Meet o el calendario
    if (DE_PROYECTO.indexOf(a.tipo) >= 0) return '/panel/clientes.html#/proyecto/' + a.clave.split(':')[1];
    if (a.tipo === 'ganado_sin_proyecto') return '/panel/clientes.html#/lead/' + a.lead_id;
    return '/panel/#/lead/' + a.lead_id;
  }
  var CAMPOS_CONFIG = ['dias_nuevo', 'dias_contactado', 'dias_reunion_agendada', 'dias_diagnostico', 'dias_propuesta', 'dias_negociacion', 'horas_reunion', 'dias_entrega', 'dias_cobro'];

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var fmtFecha = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium' });
  var fmtFechaHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });
  var consulta = 0;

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
  var seguimiento = window.crearSeguimiento(db, el);
  function mensaje(id, t, tipo) { var m = $(id); m.textContent = t || ''; m.className = 'msg' + (tipo ? ' ' + tipo : ''); }
  function ymd(f) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(f); }
  function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }

  // "hace 3 días", "hace 5 horas", "en 40 minutos"
  function relativo(fecha) {
    var ms = Date.now() - fecha, abs = Math.abs(ms), t;
    if (abs < 3600000) t = plural(Math.max(1, Math.round(abs / 60000)), 'minuto', 'minutos');
    else if (abs < 2 * DIA) t = plural(Math.floor(abs / 3600000), 'hora', 'horas');
    else t = plural(Math.floor(abs / DIA), 'día', 'días');
    return (ms >= 0 ? 'hace ' : 'en ') + t;
  }
  function cuando(a) {
    var f = new Date(a.fecha);
    if (a.tipo === 'seguimiento') return ymd(f) === ymd(new Date()) ? 'Para hoy' : 'Venció el ' + fmtFecha.format(f);
    if (DE_PROYECTO.indexOf(a.tipo) >= 0) {
      var dia = ymd(f), hoy = ymd(new Date());
      return (dia < hoy ? 'Venció el ' : dia === hoy ? 'Hoy, ' : 'Para el ') + fmtFecha.format(f);
    }
    if (a.tipo === 'ganado_sin_proyecto') return '';
    if (a.tipo === 'reunion_proxima') return fmtFechaHora.format(f) + ' (' + relativo(f) + ')';
    if (a.tipo === 'retomar' || a.tipo === 'whatsapp') return ''; // lo dice la situación
    return fmtFechaHora.format(f);
  }

  // ---------- Acciones ----------
  // Ejecuta un cambio, y si resulta recarga la lista.
  async function ejecutar(boton, promesa, exito) {
    boton.disabled = true;
    mensaje('al-msg', '');
    var r = await promesa;
    if (r.error) {
      boton.disabled = false;
      mensaje('al-msg', 'No se pudo guardar: ' + r.error.message, 'error');
      return;
    }
    await cargar();
    mensaje('al-msg', exito, 'ok');
  }

  function botonAccion(texto, hacer, exito) {
    var b = el('button', { type: 'button', class: 'al-accion', text: texto });
    b.addEventListener('click', function () { ejecutar(b, hacer(), exito); });
    return b;
  }

  function acciones(a) {
    var lista = [];
    if (a.tipo === 'reunion_sin_resultado') {
      lista.push(el('a', { class: 'al-accion', href: '/panel/#/lead/' + a.lead_id + '/reunion', text: 'Anotar qué se acordó' }));
      [['realizada', 'Se realizó'], ['no_asistio', 'No asistió']].forEach(function (e) {
        lista.push(botonAccion(e[1], function () {
          return db.from('reuniones').update({ estado: e[0] }).eq('id', a.reunion_id);
        }, 'Reunión con ' + a.nombre + ' marcada: ' + e[1].toLowerCase() + '.'));
      });
    }
    if (DE_PROYECTO.indexOf(a.tipo) >= 0 || a.tipo === 'ganado_sin_proyecto') {
      lista.push(botonAccion('Recordar en 3 días', function () {
        return db.from('alertas_pospuestas').upsert({ clave: a.clave, hasta: new Date(Date.now() + 3 * DIA).toISOString() });
      }, 'Te lo recordaremos en 3 días.'));
    }
    return lista;
  }

  // ---------- Lista ----------
  function item(a, botones) {
    var partes = [cuando(a), a.detalle].filter(Boolean);
    return el('li', { class: 'al-item' }, [
      el('div', { class: 'al-texto' }, [
        el('a', Object.assign({ href: enlace(a) }, a.lead_id ? {} : { target: '_blank', rel: 'noopener' }, { text: a.nombre + (a.empresa ? ' · ' + a.empresa : '') })),
        partes.length ? el('p', { text: partes.join(' · ') }) : null,
        // Las alertas de un lead traen situación, sugerencia y acciones; las de reuniones, solo botones.
        a.situacion && !a.pospuesta_hasta ? seguimiento.bloque(a, confirmar) : null
      ]),
      botones.length ? el('div', { class: 'al-acciones' }, botones) : null
    ]);
  }
  function confirmar(texto) { cargar().then(function () { mensaje('al-msg', texto, 'ok'); }); }

  // Reuniones creadas directamente en Google Calendar. null si no se pudieron leer.
  async function reunionesGoogle() {
    try {
      var s = await db.auth.getSession();
      var r = await fetch('/api/alertas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.data.session.access_token },
        body: JSON.stringify({ accion: 'reuniones_google' })
      });
      var d = await r.json();
      return d.ok ? d.alertas : null;
    } catch (e) { return null; }
  }

  async function cargar() {
    var id = ++consulta;
    var rs = await Promise.all([db.rpc('alertas_activas'), reunionesGoogle()]);
    var r = rs[0], google = rs[1];
    if (id !== consulta) return;
    if (r.error) {
      $('al-resumen').textContent = 'No se pudieron cargar las alertas.';
      mensaje('al-msg', r.error.message, 'error');
      return;
    }
    var activas = r.data.filter(function (a) { return !a.pospuesta_hasta; }).concat(google || [])
      .sort(function (a, b) { return new Date(a.fecha) - new Date(b.fecha); });
    var pospuestas = r.data.filter(function (a) { return a.pospuesta_hasta; });
    window.dispatchEvent(new CustomEvent('hz-alertas', { detail: activas.length }));
    $('al-resumen').textContent = (activas.length ? plural(activas.length, 'pendiente', 'pendientes') : 'Sin pendientes') +
      ' · actualizado ' + fmtFechaHora.format(new Date());

    $('al-calendario').hidden = !!google;

    var cont = $('grupos');
    cont.textContent = '';
    if (!activas.length) {
      cont.appendChild(el('section', { class: 'card al-vacio' }, [
        el('h2', { text: 'Todo al día' }),
        el('p', { class: 'muted', text: 'No tienes nada pendiente. Las alertas aparecen aquí solas.' })
      ]));
    }
    TIPOS.forEach(function (t) {
      var grupo = activas.filter(function (a) { return a.tipo === t.id; });
      if (!grupo.length) return;
      cont.appendChild(el('section', { class: 'card' }, [
        el('h2', { text: t.titulo + ' (' + grupo.length + ')' }),
        el('p', { class: 'muted', text: t.ayuda }),
        el('ul', { class: 'lista' }, grupo.map(function (a) { return item(a, acciones(a)); }))
      ]));
    });

    $('pospuestas').hidden = !pospuestas.length;
    $('pospuestas-titulo').textContent = 'Pospuestas (' + pospuestas.length + ')';
    var lp = $('lista-pospuestas');
    lp.textContent = '';
    pospuestas.forEach(function (a) {
      lp.appendChild(item(a, [
        el('span', { class: 'muted', text: 'Vuelve el ' + fmtFecha.format(new Date(a.pospuesta_hasta)) }),
        botonAccion('Mostrar ahora', function () { return db.from('alertas_pospuestas').delete().eq('clave', a.clave); }, 'Alerta de ' + a.nombre + ' activa otra vez.')
      ]));
    });
  }

  // ---------- Configuración ----------
  var formConfig = $('form-config');
  async function cargarConfig() {
    var r = await db.from('alertas_config').select('*').eq('id', 1).single();
    if (r.error) { mensaje('config-msg', 'No se pudo cargar: ' + r.error.message, 'error'); return; }
    CAMPOS_CONFIG.forEach(function (c) { formConfig[c].value = r.data[c]; });
    formConfig.correo_diario.checked = r.data.correo_diario;
    $('al-cierre').hidden = !('cierre_hora' in r.data);
    formConfig.cierre_hora.value = (r.data.cierre_hora || '').slice(0, 5);
    formConfig.querySelector('button').disabled = false;
  }
  formConfig.addEventListener('submit', async function (e) {
    e.preventDefault();
    var datos = { correo_diario: formConfig.correo_diario.checked };
    CAMPOS_CONFIG.forEach(function (c) { datos[c] = Number(formConfig[c].value); });
    if (!$('al-cierre').hidden) datos.cierre_hora = formConfig.cierre_hora.value || null;
    var boton = formConfig.querySelector('button');
    boton.disabled = true;
    mensaje('config-msg', 'Guardando…');
    var r = await db.from('alertas_config').update(datos).eq('id', 1);
    boton.disabled = false;
    if (r.error) { mensaje('config-msg', 'No se pudo guardar: ' + r.error.message, 'error'); return; }
    mensaje('config-msg', 'Guardado.', 'ok');
    cargar();
  });

  // ---------- Respaldo ----------
  async function cargarRespaldo() {
    var r = await db.rpc('respaldo_estado');
    var p = $('al-respaldo');
    p.classList.remove('al-atrasado');
    if (r.error) { p.textContent = 'No se pudo consultar el estado del respaldo.'; return; }
    var e = r.data;
    if (!e.configurado) p.textContent = 'Todavía no está activado: hoy tus datos no tienen copia.';
    else if (e.atrasado) p.textContent = e.ultima ? 'Atrasado. La última copia es del ' + fmtFechaHora.format(new Date(e.ultima)) : 'Atrasado. Aún no llega la primera copia.';
    else p.textContent = e.ultima ? 'Al día. Última copia: ' + fmtFechaHora.format(new Date(e.ultima)) : 'Activado. Falta la primera copia.';
    p.classList.toggle('al-atrasado', !e.configurado || e.atrasado);
  }

  // ---------- Inicio ----------
  async function iniciar() {
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) { location.replace('/panel/'); return; }
    var admin = await db.from('administradores').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (admin.error || !admin.data) { location.replace('/panel/'); return; }
    $('usuario').textContent = session.user.email;
    $('cargando').hidden = true;
    $('vista-alertas').hidden = false;
    var avisos = window.crearAvisos(db);
    await avisos.sincronizar();
    await Promise.all([cargar(), cargarConfig(), cargarRespaldo(), avisos.tarjeta(el)]);
  }

  $('btn-actualizar').addEventListener('click', function () { mensaje('al-msg', ''); cargar(); });
  $('btn-salir').addEventListener('click', async function () { await db.auth.signOut(); location.replace('/panel/'); });
  db.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') location.replace('/panel/'); });

  iniciar().catch(function (e) {
    $('cargando').hidden = true;
    $('vista-alertas').hidden = false;
    mensaje('al-msg', 'Error al cargar: ' + e.message, 'error');
  });
})();
