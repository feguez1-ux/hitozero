// Avisos en este equipo cuando un cliente escribe por WhatsApp (tarjeta en Alertas).
// crearAvisos(db) → { sincronizar, tarjeta }. El envío está en api/_lib/avisos.js.
var avisosInstalar = null; // Chrome puede ofrecer la instalación antes de que cargue la tarjeta
window.addEventListener('beforeinstallprompt', function (e) {
  var b = document.getElementById('avisos-instalar');
  if (!b) return;
  e.preventDefault();
  avisosInstalar = e;
  b.hidden = false;
});

window.crearAvisos = function (db) {
  'use strict';

  var ACTIVO = 'hz-avisos'; // marca local: en este equipo se activaron los avisos
  var compatible = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  function nombreEquipo() {
    var ua = navigator.userAgent;
    var so = /Android/.test(ua) ? 'Celular Android' : /iPhone|iPad/.test(ua) ? 'iPhone o iPad' :
      /Windows/.test(ua) ? 'Computador Windows' : /Mac/.test(ua) ? 'Mac' : 'Equipo';
    var nav = /Edg/.test(ua) ? 'Edge' : /OPR/.test(ua) ? 'Opera' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'navegador';
    return so + ' · ' + nav;
  }

  async function api(datos) {
    var s = await db.auth.getSession();
    var r = await fetch('/api/alertas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (s.data.session ? s.data.session.access_token : '') },
      body: JSON.stringify(datos)
    });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok || !j.ok) throw new Error(j.error || 'Error ' + r.status);
    return j;
  }

  async function suscripcion() {
    var reg = await navigator.serviceWorker.getRegistration('/panel/');
    return reg ? reg.pushManager.getSubscription() : null;
  }

  function bytes(clave) {
    var b = atob(clave.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(b, function (c) { return c.charCodeAt(0); });
  }

  async function suscribir() {
    await navigator.serviceWorker.register('/panel/sw.js', { scope: '/panel/' });
    var reg = await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes((await api({ accion: 'avisos_clave' })).clave) });
    var k = sub.toJSON().keys;
    var r = await db.from('avisos_dispositivos').insert({ nombre: nombreEquipo(), endpoint: sub.endpoint, p256dh: k.p256dh, auth: k.auth });
    if (r.error && r.error.code !== '23505') { // 23505: ya estaba registrado
      await sub.unsubscribe();
      throw new Error(r.error.message);
    }
    localStorage.setItem(ACTIVO, '1');
  }

  async function apagarAqui() {
    var sub = await suscripcion();
    if (sub) await sub.unsubscribe();
    localStorage.removeItem(ACTIVO);
  }

  // Mantiene de acuerdo este equipo con la lista guardada. Se llama al abrir el panel.
  async function sincronizar() {
    if (!compatible || !localStorage.getItem(ACTIVO)) return;
    try {
      if (Notification.permission !== 'granted') { localStorage.removeItem(ACTIVO); return; }
      var sub = await suscripcion();
      if (!sub) { await suscribir(); return; } // el navegador renovó o perdió el registro
      var r = await db.from('avisos_dispositivos').select('id').eq('endpoint', sub.endpoint).maybeSingle();
      if (!r.error && !r.data) await apagarAqui(); // lo quitaron desde otro equipo
    } catch (e) { console.warn('Avisos:', e); }
  }

  // ---------- Tarjeta en Alertas ----------
  function tarjeta(el) {
    var $ = function (id) { return document.getElementById(id); };
    var boton = $('avisos-boton'), estado = $('avisos-estado'), lista = $('avisos-equipos');
    var actual = null; // fila de este equipo, si está activo

    function decir(t, tipo) { var m = $('avisos-msg'); m.textContent = t || ''; m.className = 'msg' + (tipo ? ' ' + tipo : ''); }

    async function hacer(b, tarea, exito) {
      b.disabled = true;
      decir('');
      try { await tarea(); await pintar(); decir(exito, 'ok'); }
      catch (e) { decir('No se pudo: ' + e.message, 'error'); }
      b.disabled = false;
    }

    async function quitar(fila) {
      var r = await db.from('avisos_dispositivos').delete().eq('id', fila.id);
      if (r.error) throw new Error(r.error.message);
      if (actual && actual.id === fila.id) await apagarAqui();
    }

    async function pintar() {
      var r = await db.from('avisos_dispositivos').select('id,nombre,endpoint,created_at').order('created_at');
      if (r.error) throw new Error(r.error.message);
      var sub = compatible ? await suscripcion() : null;
      actual = sub ? r.data.find(function (f) { return f.endpoint === sub.endpoint; }) || null : null;
      var bloqueado = compatible && Notification.permission === 'denied';
      estado.textContent = !compatible ? 'Este navegador no permite avisos. Abre el panel en Chrome.' :
        actual ? 'Activados en este equipo.' :
        bloqueado ? 'Los avisos están bloqueados en este navegador. Toca el ícono a la izquierda de la dirección, entra a Permisos, permite Notificaciones y recarga la página.' :
        'Apagados en este equipo.';
      boton.hidden = !compatible || (bloqueado && !actual);
      boton.textContent = actual ? 'Apagar en este equipo' : 'Activar en este equipo';
      $('avisos-probar').hidden = !actual;
      lista.textContent = '';
      r.data.filter(function (f) { return !actual || f.id !== actual.id; }).forEach(function (f) {
        var b = el('button', { type: 'button', class: 'al-accion', text: 'Quitar' });
        b.addEventListener('click', function () { hacer(b, function () { return quitar(f); }, 'Ese equipo ya no recibirá avisos.'); });
        lista.appendChild(el('li', { class: 'al-item' }, [el('span', { class: 'al-texto', text: 'También activos en: ' + f.nombre }), b]));
      });
    }

    boton.addEventListener('click', function () {
      if (actual) { hacer(boton, function () { return quitar(actual); }, 'Avisos apagados en este equipo.'); return; }
      hacer(boton, async function () {
        if (await Notification.requestPermission() !== 'granted') throw new Error('falta que permitas las notificaciones cuando el navegador lo pregunte.');
        await suscribir();
      }, 'Listo. Toca "Enviar aviso de prueba" para comprobarlo.');
    });
    $('avisos-probar').addEventListener('click', function () {
      hacer(this, function () { return api({ accion: 'avisos_probar', id: actual.id }); }, 'Enviado. Debería aparecer en unos segundos.');
    });

    // Chrome ofrece dejar el panel como una aplicación en la pantalla de inicio.
    window.addEventListener('appinstalled', function () { $('avisos-instalar').hidden = true; });
    $('avisos-instalar').addEventListener('click', async function () {
      this.hidden = true;
      await avisosInstalar.prompt();
    });

    return pintar().catch(function (e) { estado.textContent = 'No se pudo revisar el estado de los avisos.'; decir(e.message, 'error'); });
  }

  return { sincronizar: sincronizar, tarjeta: tarjeta };
};
