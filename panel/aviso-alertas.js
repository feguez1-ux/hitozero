// Contador de alertas en el menú del panel (junto a "Alertas"). Se carga en todas las páginas.
// Lee la sesión que ya guardó supabase-js en este navegador; sin sesión no muestra nada.
(function () {
  'use strict';

  var URL_API = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var LLAVE = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var SESION = 'sb-oyrveduzpclurohzqfsp-auth-token';
  var CADA_MS = 120000;
  var ultima = 0, sesionPrevia = null, deGoogle = 0;

  var enlace = document.querySelector('.top-nav a[href="/panel/alertas.html"]');
  if (!enlace) return;
  var globo = document.createElement('span');
  globo.hidden = true;
  globo.style.cssText = 'display:inline-block;margin-left:6px;min-width:18px;padding:0 5px;border-radius:999px;background:#c62828;color:#fff;font-size:11.5px;line-height:18px;text-align:center';
  enlace.appendChild(globo);

  function pintar(n) {
    globo.hidden = !n;
    globo.style.display = n ? 'inline-block' : 'none';
    globo.textContent = n > 99 ? '99+' : String(n);
    globo.setAttribute('aria-label', n + (n === 1 ? ' pendiente' : ' pendientes'));
  }

  function token() {
    try {
      var s = JSON.parse(localStorage.getItem(SESION) || 'null');
      return s && s.access_token && s.expires_at * 1000 > Date.now() ? s.access_token : null;
    } catch (e) { return null; }
  }

  async function revisar(forzar) {
    var t = token();
    if (!t) { sesionPrevia = null; if (!localStorage.getItem(SESION)) pintar(0); return; }
    if (!forzar && t === sesionPrevia && Date.now() - ultima < CADA_MS) return;
    sesionPrevia = t;
    ultima = Date.now();
    try {
      var rs = await Promise.all([
        fetch(URL_API + '/rest/v1/rpc/alertas_activas', {
          method: 'POST',
          headers: { apikey: LLAVE, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
          body: '{}'
        }),
        // Reuniones creadas directamente en Google Calendar; si no responde, vale el último número.
        fetch('/api/alertas', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
          body: JSON.stringify({ accion: 'reuniones_google' })
        }).then(function (g) { return g.json(); }).catch(function () { return {}; })
      ]);
      if (!rs[0].ok) return;
      if (rs[1].ok) deGoogle = rs[1].alertas.length;
      pintar((await rs[0].json()).filter(function (a) { return !a.pospuesta_hasta; }).length + deGoogle);
    } catch (e) { /* sin conexión: se reintenta después */ }
  }

  // La página de Alertas entrega su propio total para no consultar dos veces.
  window.addEventListener('hz-alertas', function (e) { ultima = Date.now(); sesionPrevia = token(); pintar(e.detail); });
  window.addEventListener('hz-alertas-cambio', function () { revisar(true); }); // al registrar un contacto
  window.addEventListener('hashchange', function () { revisar(true); });
  window.addEventListener('focus', function () { revisar(false); });
  setInterval(function () { if (!document.hidden) revisar(false); }, 5000); // detecta el ingreso; consulta cada 2 min
  if (location.pathname !== '/panel/alertas.html') revisar(true);
})();
