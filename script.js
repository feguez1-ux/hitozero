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
  var WHATSAPP_NUMBER = ''; // formato internacional sin signos, ej.: '56912345678'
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
    // Anuncios sin UTM: identificadores de clic de Meta y Google.
    if (!v.utm_source && q.get('fbclid')) { v.utm_source = 'facebook'; v.utm_medium = v.utm_medium || 'paid'; }
    if (!v.utm_source && q.get('gclid')) { v.utm_source = 'google'; v.utm_medium = v.utm_medium || 'cpc'; }
    if (v.utm_source) { guardarUtm(v); return; }
    // Sin UTM: si viene de otro sitio (Instagram, Google, etc.) se registra como referencia.
    var actual = leerUtm();
    if (actual.utm_source) return; // no pisar una campaña ya registrada
    try {
      var ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
      if (ref && ref !== window.location.hostname.replace(/^www\./, '')) {
        guardarUtm({ utm_source: ref, utm_medium: 'referral' });
      }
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
    wa.href = 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent('Hola, quiero agendar una consultoría gratuita.');
    wa.target = '_blank'; wa.rel = 'noopener';
    wa.textContent = 'Escríbenos por WhatsApp';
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
