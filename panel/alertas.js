// Alertas comerciales (hitozero.cl/panel/alertas.html).
// Las calcula la base (función alertas_activas, migración 0011): aquí solo se muestran,
// se posponen o se resuelven. Misma sesión y control de acceso que el resto del panel.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TZ = 'America/Santiago';
  var DIA = 86400000;

  // Orden de urgencia en pantalla.
  var TIPOS = [
    { id: 'whatsapp', titulo: 'WhatsApp sin responder', ayuda: 'El cliente escribió y nadie le ha contestado. Respóndele desde su ficha.' },
    { id: 'reunion_proxima', titulo: 'Reuniones próximas', ayuda: 'Revisa la ficha del cliente antes de entrar.' },
    { id: 'seguimiento', titulo: 'Seguimientos vencidos o para hoy', ayuda: 'Al terminar, cambia la fecha de próxima acción en la ficha y la alerta desaparece.' },
    { id: 'sin_contactar', titulo: 'Leads sin contactar', ayuda: 'Siguen en etapa "Nuevo".' },
    { id: 'cotizacion', titulo: 'Cotizaciones sin respuesta', ayuda: 'Sin movimiento en el historial desde el envío.' },
    { id: 'reunion_sin_resultado', titulo: 'Reuniones sin resultado', ayuda: 'Ya pasaron: indica si se realizaron.' }
  ];
  var CAMPOS_CONFIG = ['horas_sin_contactar', 'dias_cotizacion', 'horas_reunion'];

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
    if (a.tipo === 'reunion_proxima') return fmtFechaHora.format(f) + ' (' + relativo(f) + ')';
    if (a.tipo === 'sin_contactar') return 'Ingresó ' + relativo(f);
    if (a.tipo === 'cotizacion') return 'Sin movimiento ' + relativo(f);
    if (a.tipo === 'whatsapp') return 'Escribió ' + relativo(f);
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
    if (a.tipo === 'sin_contactar') {
      lista.push(botonAccion('Ya lo contacté', function () {
        return db.from('leads').update({ estado: 'contactado' }).eq('id', a.lead_id).eq('estado', 'nuevo');
      }, a.nombre + ' pasó a la etapa Contactado.'));
    }
    if (a.tipo === 'reunion_sin_resultado') {
      [['realizada', 'Se realizó'], ['no_asistio', 'No asistió']].forEach(function (e) {
        lista.push(botonAccion(e[1], function () {
          return db.from('reuniones').update({ estado: e[0] }).eq('id', a.reunion_id);
        }, 'Reunión con ' + a.nombre + ' marcada: ' + e[1].toLowerCase() + '.'));
      });
    }
    if (a.tipo === 'cotizacion') {
      lista.push(el('a', { href: '/panel/documentos.html?lead=' + a.lead_id, text: 'Enviar seguimiento' }));
    }
    if (a.tipo !== 'reunion_proxima') {
      var sel = el('select', { 'aria-label': 'Posponer la alerta de ' + a.nombre }, [
        el('option', { value: '', text: 'Posponer…' }),
        el('option', { value: '1', text: '1 día' }),
        el('option', { value: '3', text: '3 días' }),
        el('option', { value: '7', text: '1 semana' })
      ]);
      sel.addEventListener('change', function () {
        if (!sel.value) return;
        // Vuelve antes del correo de las 8:30 del día elegido.
        var hasta = new Date(Date.now() + (+sel.value) * DIA);
        ejecutar(sel, db.from('alertas_pospuestas').upsert({ clave: a.clave, hasta: inicioDelDia(hasta) }),
          'Alerta de ' + a.nombre + ' pospuesta hasta el ' + fmtFecha.format(hasta) + '.');
      });
      lista.push(sel);
    }
    return lista;
  }

  // Medianoche de Santiago del día de f, como instante ISO.
  function inicioDelDia(f) {
    var dia = ymd(f);
    var offset = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
      .formatToParts(f).find(function (x) { return x.type === 'timeZoneName'; }).value.replace('GMT', '') || '+00:00';
    return new Date(dia + 'T00:00:00' + offset).toISOString();
  }

  // ---------- Lista ----------
  function item(a, botones) {
    return el('li', { class: 'al-item' }, [
      el('div', { class: 'al-texto' }, [
        el('a', { href: '/panel/#/lead/' + a.lead_id, text: a.nombre + (a.empresa ? ' · ' + a.empresa : '') }),
        el('p', null, [el('strong', { text: cuando(a) }), a.detalle ? ' · ' + a.detalle : ''])
      ]),
      el('div', { class: 'al-acciones' }, botones)
    ]);
  }

  async function cargar() {
    var id = ++consulta;
    var r = await db.rpc('alertas_activas');
    if (id !== consulta) return;
    if (r.error) {
      $('al-resumen').textContent = 'No se pudieron cargar las alertas.';
      mensaje('al-msg', r.error.message, 'error');
      return;
    }
    var activas = r.data.filter(function (a) { return !a.pospuesta_hasta; });
    var pospuestas = r.data.filter(function (a) { return a.pospuesta_hasta; });
    window.dispatchEvent(new CustomEvent('hz-alertas', { detail: activas.length }));
    $('al-resumen').textContent = (activas.length ? plural(activas.length, 'pendiente', 'pendientes') : 'Sin pendientes') +
      ' · actualizado ' + fmtFechaHora.format(new Date());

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
    formConfig.querySelector('button').disabled = false;
  }
  formConfig.addEventListener('submit', async function (e) {
    e.preventDefault();
    var datos = { correo_diario: formConfig.correo_diario.checked };
    CAMPOS_CONFIG.forEach(function (c) { datos[c] = Number(formConfig[c].value); });
    var boton = formConfig.querySelector('button');
    boton.disabled = true;
    mensaje('config-msg', 'Guardando…');
    var r = await db.from('alertas_config').update(datos).eq('id', 1);
    boton.disabled = false;
    if (r.error) { mensaje('config-msg', 'No se pudo guardar: ' + r.error.message, 'error'); return; }
    mensaje('config-msg', 'Guardado.', 'ok');
    cargar();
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
    $('vista-alertas').hidden = false;
    await Promise.all([cargar(), cargarConfig()]);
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
