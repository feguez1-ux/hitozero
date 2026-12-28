// "Subir maqueta o piloto": recibe el archivo, lo lee con LectorMaqueta y se lo entrega a cotizador.js, que arma la propuesta.
(function (raiz) {
  'use strict';

  // u: { el, boton, vacia() → true si la propuesta aún no tiene servicios, aplicar(lectura, archivo, soloMaqueta) }
  raiz.crearLecturaMaqueta = function (caja, u) {
    var el = u.el, boton = u.boton;
    var entrada = el('input', { type: 'file', multiple: '', accept: '.html,.htm,.zip,.js,.jsx,.ts,.tsx', class: 'lm-archivo', id: 'lm-archivo', 'aria-describedby': 'lm-ayuda' });
    var zona = el('label', { class: 'lm-zona', for: 'lm-archivo' }, [
      el('strong', { text: 'Elige el archivo o arrástralo aquí' }),
      el('span', { id: 'lm-ayuda', text: 'HTML o ZIP. Se lee en este computador: no se envía a ninguna parte.' })]);
    var aviso = el('p', { class: 'msg', role: 'status' }), informe = el('div', { class: 'lm-informe' });
    var lectura = null, archivo = null, turno = 0;
    caja.append(entrada, zona, aviso, informe);

    function decir(t, tipo) { aviso.textContent = t || ''; aviso.className = 'msg' + (tipo ? ' ' + tipo : ''); }
    async function recibir(archivos) {
      if (!archivos.length) return;
      var mio = ++turno;
      decir('Leyendo…');
      informe.textContent = '';
      lectura = null;
      try {
        var leido = await raiz.LectorMaqueta.leer(archivos);
        if (mio !== turno) return;
        archivo = leido;
        var x = raiz.LectorMaqueta.analizar(leido.codigo);
        if (!x.partes.length) { decir('Leí “' + leido.nombre + '”, pero no reconocí ninguna parte. Puede que sus textos estén dentro de imágenes o en otro idioma. Elige los temas a mano en el paso siguiente.', 'error'); return; }
        lectura = x;
        decir('');
        // Con una propuesta en blanco se arma de inmediato. Si ya tiene algo elegido, Felipe decide.
        if (u.vacia()) u.aplicar(lectura, archivo, false);
        else dibujar('Leí “' + leido.nombre + '”. Esta propuesta ya tiene servicios: ¿qué hago con ellos?');
      } catch (e) { if (mio === turno) decir(e.message, 'error'); }
      finally { entrada.value = ''; }
    }
    entrada.addEventListener('change', function () { recibir(Array.from(entrada.files)); });
    ['dragenter', 'dragover'].forEach(function (n) { zona.addEventListener(n, function (e) { e.preventDefault(); zona.classList.add('encima'); }); });
    ['dragleave', 'drop'].forEach(function (n) { zona.addEventListener(n, function (e) { e.preventDefault(); zona.classList.remove('encima'); }); });
    zona.addEventListener('drop', function (e) { recibir(Array.from(e.dataTransfer.files)); });

    function dibujar(pregunta) {
      informe.textContent = '';
      informe.append(el('h3', { tabindex: '-1', text: pregunta }),
        el('div', { class: 'lm-botones' }, [boton('Rehacer con esta maqueta', 'btn', function () { u.aplicar(lectura, archivo, false); }),
          boton('Solo agregar la maqueta, sin cambiar precios', 'btn-link', function () { u.aplicar(lectura, archivo, true); })]));
      informe.querySelector('h3').focus({ preventScroll: true });
      informe.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
    return { limpiar: function () { turno++; lectura = archivo = null; informe.textContent = ''; decir(''); } };
  };
})(window);
