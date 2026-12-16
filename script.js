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
  // Cuando exista el correo definitivo, escribirlo aquí (ej.: 'contacto@hitozero.cl').
  var CONTACT_EMAIL = '';
  var WHATSAPP_NUMBER = ''; // formato internacional sin signos, ej.: '56912345678'
  var INSTAGRAM_URL = '';   // ej.: 'https://www.instagram.com/hitozero'
  var formEl = document.getElementById('form-contacto');
  if (formEl) formEl.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    var status = document.getElementById('form-status');
    if (!CONTACT_EMAIL) {
      status.textContent = 'Estamos habilitando nuestro canal de contacto. Muy pronto podrás escribirnos desde aquí.';
      return;
    }
    var cuerpo = 'Nombre: ' + f.nombre.value + '\nEmpresa: ' + f.empresa.value +
      '\nCorreo: ' + f.correo.value + '\n\n' + f.mensaje.value;
    window.location.href = 'mailto:' + CONTACT_EMAIL + '?subject=' +
      encodeURIComponent('Consultoría gratuita - ' + f.nombre.value) +
      '&body=' + encodeURIComponent(cuerpo);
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
