// "Subir maqueta o piloto": recibe el archivo, lo lee con LectorMaqueta y se lo entrega a cotizador.js, que arma la propuesta.
(function (raiz) {
  'use strict';

  // u: { el, aplicar(lectura, archivo) }. La propuesta se actualiza sola; cotizador.js muestra qué cambió y permite deshacer.
  raiz.crearLecturaMaqueta = function (caja, u) {
    var el = u.el;
    var entrada = el('input', { type: 'file', multiple: '', accept: '.html,.htm,.zip,.js,.jsx,.ts,.tsx', class: 'lm-archivo', id: 'lm-archivo', 'aria-describedby': 'lm-ayuda' });
    var zona = el('label', { class: 'lm-zona', for: 'lm-archivo' }, [
      el('strong', { text: 'Elige el archivo o arrástralo aquí' }),
      el('span', { id: 'lm-ayuda', text: 'HTML o ZIP. Se lee en este computador: no se envía a ninguna parte.' })]);
    var aviso = el('p', { class: 'msg', role: 'status' }), turno = 0;
    caja.append(entrada, zona, aviso);

    function decir(t, tipo) { aviso.textContent = t || ''; aviso.className = 'msg' + (tipo ? ' ' + tipo : ''); }
    async function recibir(archivos) {
      if (!archivos.length) return;
      var mio = ++turno;
      decir('Leyendo…');
      zona.classList.add('leyendo');
      try {
        var leido = await raiz.LectorMaqueta.leer(archivos);
        if (mio !== turno) return;
        var visto = null;
        if (leido.paginas.length) {
          decir('Abriendo sus pantallas. Puede tardar unos 20 segundos…');
          visto = await raiz.RecorridoMaqueta.recorrer(leido.paginas, function (n) { if (mio === turno && n) decir('Recorriendo la maqueta: ' + n + (n === 1 ? ' pantalla…' : ' pantallas…')); }).catch(function () { return null; });
          if (mio !== turno) return;
        }
        var x = raiz.LectorMaqueta.analizar(leido.codigo, visto);
        if (!x.partes.length && !x.otras.length) { decir('Leí “' + leido.nombre + '”, pero no reconocí ninguna parte. Puede que sus textos estén dentro de imágenes o en otro idioma. Elige los temas a mano en el paso siguiente.', 'error'); return; }
        decir('');
        u.aplicar(x, leido);
      } catch (e) { if (mio === turno) decir(e.message, 'error'); }
      finally { entrada.value = ''; if (mio === turno) zona.classList.remove('leyendo'); }
    }
    entrada.addEventListener('change', function () { recibir(Array.from(entrada.files)); });
    ['dragenter', 'dragover'].forEach(function (n) { zona.addEventListener(n, function (e) { e.preventDefault(); zona.classList.add('encima'); }); });
    ['dragleave', 'drop'].forEach(function (n) { zona.addEventListener(n, function (e) { e.preventDefault(); zona.classList.remove('encima'); }); });
    zona.addEventListener('drop', function (e) { recibir(Array.from(e.dataTransfer.files)); });

    return { limpiar: function () { turno++; zona.classList.remove('leyendo'); decir(''); } };
  };
})(window);
