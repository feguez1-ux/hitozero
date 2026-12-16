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
  document.getElementById('form-contacto').addEventListener('submit', function (e) {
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

  // Aparición suave al hacer scroll
  var items = document.querySelectorAll('.card, .highlight, .free-band, .road li, .steps li, .tags li, .stats li, .contact-panel, .about > div, .section-lead');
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
