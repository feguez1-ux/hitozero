(function () {
  document.getElementById('year').textContent = new Date().getFullYear();

  // Menú móvil
  var btn = document.querySelector('.menu-btn');
  var menu = document.getElementById('menu');
  function toggle(open) {
    menu.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
  }
  btn.addEventListener('click', function () { toggle(!menu.classList.contains('open')); });
  menu.addEventListener('click', function (e) { if (e.target.tagName === 'A') toggle(false); });

  // Formulario de contacto.
  var CONTACT_EMAIL = 'contacto@hitozero.cl';
  var WHATSAPP_NUMBER = '56921890707'; // +56 9 2189 0707, formato internacional sin signos
  var INSTAGRAM_URL = ''; // el enlace a Instagram ya está fijo en index.html   // ej.: 'https://www.instagram.com/hitozero'
  // Origen de la visita (UTM). Se guarda 30 días en el navegador para que el lead
  // conserve la campaña aunque la persona vuelva otro día a completar el formulario.
  var UTM_CLAVES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  var UTM_DIAS = 30;
  function leerUtm() {
    try {
      var g = JSON.parse(localStorage.getItem('hz_utm') || 'null');
      if (g && g.ts && Date.now() - g.ts < UTM_DIAS * 864e5) return g.v || {};
    } catch (e) {}
    return {};
  }
  function guardarUtm(v) {
    try { localStorage.setItem('hz_utm', JSON.stringify({ ts: Date.now(), v: v })); } catch (e) {}
  }
  (function capturarUtm() {
    var q = new URLSearchParams(window.location.search);
    var v = {};
    UTM_CLAVES.forEach(function (k) { var x = q.get(k); if (x) v[k] = x.slice(0, 150); });
    // Anuncios de Google sin UTM. Los de Meta se reconocen por sus UTM (utm_medium=paid y utm_campaign).
    if (!v.utm_source && q.get('gclid')) { v.utm_source = 'google'; v.utm_medium = v.utm_medium || 'cpc'; }
    if (v.utm_source) { guardarUtm(v); return; }
    // Sin UTM: si viene de otro sitio (Instagram, Google, etc.) se registra como referencia.
    var actual = leerUtm();
    if (actual.utm_source) return; // no pisar una campaña ya registrada
    // Instagram y Facebook. El fbclid lo llevan todos sus enlaces, pagados o no: no indica un anuncio.
    if (/Instagram/.test(navigator.userAgent) || /\/\/([^/]+\.)?instagram\.com/.test(document.referrer)) {
      guardarUtm({ utm_source: 'instagram', utm_medium: 'social' });
      return;
    }
    if (q.get('fbclid')) { guardarUtm({ utm_source: 'facebook', utm_medium: 'social' }); return; }
    try {
      var ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
      if (ref && ref !== window.location.hostname.replace(/^www\./, '')) {
        guardarUtm({ utm_source: ref, utm_medium: 'referral' });
      }
    } catch (e) {}
  })();

  // Envío de eventos a /api/evento sin bloquear la navegación.
  function enviarEvento(datos) {
    var cuerpo = JSON.stringify(datos);
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/evento', new Blob([cuerpo], { type: 'application/json' }));
      } else {
        fetch('/api/evento', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpo, keepalive: true });
      }
    } catch (e) {}
  }

  // Contador de visitas propio (Fase 8.3): sin cookies ni identificadores.
  // Cuenta una visita por página y pestaña; "nueva" = primera del navegador en 30 días.
  // No cuenta robots ni los navegadores donde Felipe usa el panel (marca hz_no_contar).
  (function contarVisita() {
    try {
      if (navigator.webdriver || localStorage.getItem('hz_no_contar')) return;
      var clave = 'hz_visita:' + window.location.pathname;
      if (sessionStorage.getItem(clave)) return;
      sessionStorage.setItem(clave, '1');
      var ultima = +localStorage.getItem('hz_ultima_visita') || 0;
      localStorage.setItem('hz_ultima_visita', String(Date.now()));
      enviarEvento({
        tipo: 'visita',
        pagina: window.location.pathname,
        referencia: document.referrer || '',
        utm: leerUtm(),
        nueva: Date.now() - ultima > UTM_DIAS * 864e5,
        dispositivo: window.matchMedia('(max-width: 820px)').matches ? 'movil' : 'escritorio'
      });
    } catch (e) {}
  })();

  var formEl = document.getElementById('form-contacto');
  var cargaPagina = Date.now(); // anti-spam: los bots envían al instante
  if (formEl) formEl.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    var status = document.getElementById('form-status');
    var boton = f.querySelector('button[type="submit"]');
    var datos = {
      nombre: f.nombre.value, empresa: f.empresa.value, correo: f.correo.value,
      telefono: f.telefono ? f.telefono.value : '',
      mensaje: f.mensaje.value, sitio: f.sitio ? f.sitio.value : '',
      t: Date.now() - cargaPagina,
      utm: leerUtm()
    };
    function respaldoMailto() {
      var cuerpo = 'Nombre: ' + datos.nombre + '\nEmpresa: ' + datos.empresa +
        '\nCorreo: ' + datos.correo +
        (datos.telefono ? '\nTeléfono: ' + datos.telefono : '') + '\n\n' + datos.mensaje;
      window.location.href = 'mailto:' + CONTACT_EMAIL + '?subject=' +
        encodeURIComponent('Consultoría gratuita - ' + datos.nombre) +
        '&body=' + encodeURIComponent(cuerpo);
    }
    boton.disabled = true;
    status.textContent = 'Enviando…';
    fetch('/api/contacto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok && j.ok, status: r.status, j: j }; });
    }).then(function (res) {
      if (res.ok) {
        f.reset();
        status.textContent = '¡Gracias! Recibimos tu mensaje y te contactaremos pronto para agendar tu consultoría gratuita.';
      } else if (res.status === 400) {
        status.textContent = res.j.error || 'Revisa los datos del formulario.';
      } else {
        status.textContent = 'No pudimos enviar desde aquí. Abriremos tu correo para que nos escribas a ' + CONTACT_EMAIL + '.';
        respaldoMailto();
      }
    }).catch(function () {
      status.textContent = 'No pudimos enviar desde aquí. Abriremos tu correo para que nos escribas a ' + CONTACT_EMAIL + '.';
      respaldoMailto();
    }).then(function () { boton.disabled = false; });
  });

  // Canales opcionales: aparecen solo cuando se completan arriba
  if (WHATSAPP_NUMBER) {
    var wa = document.createElement('a');
    wa.className = 'wa-float';
    // api/whatsapp.js reconoce estas frases para saber de dónde vino la persona: cambiarlas en ambos lados.
    var deInstagram = /^ig$|instagram/i.test(leerUtm().utm_source || '');
    wa.href = 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(
      deInstagram ? 'Hola, vengo de Instagram y quiero agendar una consultoría gratuita.' : 'Hola, quiero agendar una consultoría gratuita.');
    wa.target = '_blank'; wa.rel = 'noopener';
    wa.setAttribute('aria-label', 'Escríbenos por WhatsApp');
    wa.innerHTML = '<svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16 3C8.8 3 3 8.7 3 15.8c0 2.5.7 4.9 2 7L3 29l6.4-2c2 1.1 4.3 1.7 6.6 1.7 7.2 0 13-5.7 13-12.8S23.2 3 16 3zm0 23.4c-2.1 0-4.1-.6-5.9-1.7l-.4-.3-3.8 1.2 1.2-3.7-.3-.4c-1.2-1.8-1.8-3.8-1.8-5.9C5 9.9 9.9 5.2 16 5.2s11 4.7 11 10.6-4.9 10.6-11 10.6zm6-7.9c-.3-.2-2-1-2.3-1.1-.3-.1-.5-.2-.8.2-.2.3-.9 1.1-1.1 1.3-.2.2-.4.3-.7.1-.3-.2-1.4-.5-2.7-1.7-1-.9-1.7-2-1.9-2.3-.2-.3 0-.5.1-.7l.5-.6c.2-.2.2-.3.3-.6.1-.2 0-.4 0-.6l-1.1-2.6c-.3-.7-.6-.6-.8-.6h-.7c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8s1.2 3.2 1.4 3.4c.2.2 2.4 3.6 5.8 5 .8.3 1.4.5 1.9.7.8.3 1.5.2 2.1.1.6-.1 2-.8 2.2-1.6.3-.8.3-1.4.2-1.6-.1-.1-.3-.2-.6-.4z"/></svg><span>Escríbenos por WhatsApp</span>';
    // Registro del clic (no bloquea la apertura de WhatsApp).
    wa.addEventListener('click', function () {
      enviarEvento({
        tipo: 'whatsapp_click',
        pagina: window.location.pathname + window.location.hash,
        referencia: document.referrer || '',
        utm: leerUtm()
      });
    });
    document.body.appendChild(wa);
  }
  var social = document.getElementById('social');
  if (social && INSTAGRAM_URL) {
    var ig = document.createElement('a');
    ig.href = INSTAGRAM_URL; ig.target = '_blank'; ig.rel = 'noopener'; ig.textContent = 'Instagram';
    social.appendChild(ig);
  }

  // Aparición suave al hacer scroll
  var items = document.querySelectorAll('.card, .highlight, .free-band, .road li, .faq details, .steps li, .tags li, .stats li, .contact-panel, .about > div, .section-lead');
  items.forEach(function (el) { el.classList.add('reveal'); });
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: 0.12 });
    items.forEach(function (el) { io.observe(el); });
  } else {
    items.forEach(function (el) { el.classList.add('in'); });
  }
})();
