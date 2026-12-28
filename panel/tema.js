// Estilo nuevo del panel: modo noche (azul) o día (claro). Va en <head>, antes de pintar la página.
// Agrega el botón para cambiar de modo en la barra superior; recuerda la elección en este navegador.
(function () {
  'use strict';
  var raiz = document.documentElement, CLAVE = 'hz_modo';
  var modo = 'noche';
  try { if (localStorage.getItem(CLAVE) === 'dia') modo = 'dia'; } catch (e) { /* sin almacenamiento */ }
  raiz.classList.add('tema');
  raiz.dataset.modo = modo;

  document.addEventListener('DOMContentLoaded', function () {
    var barra = document.querySelector('.top-user');
    if (!barra) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'modo';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
    function rotular() {
      b.setAttribute('aria-label', raiz.dataset.modo === 'noche' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
      b.title = b.getAttribute('aria-label');
    }
    b.addEventListener('click', function () {
      raiz.dataset.modo = raiz.dataset.modo === 'noche' ? 'dia' : 'noche';
      try { localStorage.setItem(CLAVE, raiz.dataset.modo); } catch (e) { /* sin almacenamiento */ }
      rotular();
    });
    rotular();
    barra.insertBefore(b, barra.firstChild);
  });
})();
