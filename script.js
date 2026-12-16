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

  // Formulario: arma el correo con asunto y cuerpo ordenados
  document.getElementById('form-contacto').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    var cuerpo = 'Nombre: ' + f.nombre.value + '\nEmpresa: ' + f.empresa.value +
      '\nCorreo: ' + f.correo.value + '\n\n' + f.mensaje.value;
    window.location.href = 'mailto:feguez1@gmail.com?subject=' +
      encodeURIComponent('Contacto desde hitozero.cl - ' + f.nombre.value) +
      '&body=' + encodeURIComponent(cuerpo);
  });
})();
