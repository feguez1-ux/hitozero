// "Subir maqueta o piloto": muestra lo que encontró LectorMaqueta y lo convierte en una propuesta.
// cotizador.js entrega sus utilidades y aplica el resultado. Nada cambia en la propuesta hasta tocar "Usar esto y seguir".
(function (raiz) {
  'use strict';

  // u: { el, boton, pesos, plural, servicios(), estimar(ids) → {inicial, mensual, dias, agregados}, guardada() → true si la propuesta ya existía,
  //      aplicar({soloMaqueta, ahora, despues, sistema, archivo}) }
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
        if (!x.partes.length) { decir('Leí “' + leido.nombre + '”, pero no reconocí ninguna parte. Puede que sus textos estén dentro de imágenes o en otro idioma. Elige los servicios a mano más abajo.', 'error'); return; }
        lectura = x;
        decir('');
        dibujar();
        informe.querySelector('h3').focus({ preventScroll: true });
        total.scrollIntoView({ block: 'center', behavior: 'instant' }); // el botón para seguir queda a la vista
      } catch (e) { if (mio === turno) decir(e.message, 'error'); }
      finally { entrada.value = ''; }
    }
    entrada.addEventListener('change', function () { recibir(Array.from(entrada.files)); });
    ['dragenter', 'dragover'].forEach(function (n) { zona.addEventListener(n, function (e) { e.preventDefault(); zona.classList.add('encima'); }); });
    ['dragleave', 'drop'].forEach(function (n) { zona.addEventListener(n, function (e) { e.preventDefault(); zona.classList.remove('encima'); }); });
    zona.addEventListener('drop', function (e) { recibir(Array.from(e.dataTransfer.files)); });

    function servicio(id) { return u.servicios().find(function (s) { return s.id === id; }); }
    // Servicios de una parte que están en el catálogo y se pueden ofrecer.
    function ofrecibles(x) { return x.servicios.map(servicio).filter(function (s) { return s && !s.bloqueado; }); }
    // Lo elegido ahora manda: un servicio no puede quedar en los dos momentos.
    function elegidos() {
      var r = { now: [], later: [] };
      lectura.partes.forEach(function (x) {
        if (x.cuando === 'no') return;
        ofrecibles(x).forEach(function (s) { var l = x.cuando === 'ahora' ? r.now : r.later; if (l.indexOf(s.id) < 0) l.push(s.id); });
      });
      if (lectura.partes.some(function (x) { return x.cuando === 'ahora' && x.id !== 'web'; })) r.now = ['levantamiento', 'base-tecnica', 'capacitacion'].filter(servicio).concat(r.now);
      var e = u.estimar(r.now);
      return { ahora: e.ids, despues: r.later.filter(function (id) { return e.ids.indexOf(id) < 0; }), estimado: e };
    }

    function fila(x) {
      var lista = ofrecibles(x), elegir = el('select', { 'aria-label': 'Cuándo: ' + x.nombre }, [['ahora', 'Ahora'], ['despues', 'Más adelante'], ['no', 'No incluir']].map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
      elegir.value = x.cuando;
      elegir.disabled = !lista.length;
      elegir.addEventListener('change', function () { x.cuando = elegir.value; totales(); });
      return el('li', { class: 'lm-parte' }, [
        el('div', null, [
          el('h5', null, [x.nombre, x.segura ? null : el('span', { class: 'cz-prueba', text: 'revísalo' })]),
          el('p', { text: x.texto }),
          el('p', { class: 'lm-servicio', text: lista.length ? lista.map(function (s) { return s.nombre + ' ' + (s.inicial ? u.pesos(s.inicial) : '') + (s.mensual ? (s.inicial ? ' + ' : '') + u.pesos(s.mensual) + ' al mes' : ''); }).join(' · ') : x.servicios.some(servicio) ? 'Todavía no lo ofrezcas: Hito Zero aún no lo tiene listo.' : 'No hay un servicio para esto en tu catálogo.' }),
          el('details', { class: 'cz-mas' }, [el('summary', { text: 'Dónde lo vi' }), el('ul', null, x.pistas.map(function (t) { return el('li', { text: '“' + t + '”' }); }))])
        ]), elegir]);
    }
    function bloque(titulo, hijo) { return hijo ? el('section', null, [el('h4', { text: titulo }), hijo]) : null; }
    function lista(textos) { return textos.length ? el('ul', null, textos.map(function (t) { return el('li', { text: t }); })) : null; }

    var total;
    function dibujar() {
      var x = lectura;
      x.partes.forEach(function (p) { p.cuando = !ofrecibles(p).length ? 'no' : p.despues ? 'despues' : 'ahora'; });
      var de = function (cara) { var l = x.partes.filter(function (p) { return p.cara === cara; }); return l.length ? el('ul', { class: 'lm-partes' }, l.map(fila)) : null; };
      total = el('div');
      informe.textContent = '';
      informe.append(
        el('h3', { tabindex: '-1', text: 'Encontré ' + u.plural(x.partes.length, 'parte', 'partes') + (x.integra.length ? ' y ' + u.plural(x.integra.length, 'conexión', 'conexiones') : '') + ' en “' + archivo.nombre + '”' }),
        el('p', { class: 'muted', text: 'Lo detecté por los textos de sus pantallas y puede tener errores: revisa cada parte y decide si va ahora o más adelante.' + (x.simulada ? ' No vi conexiones reales: los datos, pagos y mensajes que muestra parecen simulados y hay que construirlos.' : ' Tiene llamadas a otros sistemas: revisa qué partes ya funcionan de verdad.') }));
      total.className = 'lm-total';
      informe.append(total);
      var ver = el('details', { class: 'cz-mas lm-ver' }, [el('summary', { text: 'Ver y corregir lo que encontré' })]);
      var trozos = [bloque('Lo que ve el cliente final', de('publico')), bloque('Lo que usa el equipo por dentro', de('equipo')),
        bloque('Qué integra', x.integra.length ? el('ul', { class: 'lm-integra' }, x.integra.map(function (i) { return el('li', null, [el('strong', { text: i.nombre }), ' ' + i.para, el('small', { text: 'Necesita: ' + i.necesita })]); })) : null),
        bloque('Pregúntaselo al cliente', lista(x.preguntas))].filter(Boolean);
      ver.append.apply(ver, trozos);
      if (x.otras.length) ver.append(el('details', { class: 'cz-mas' }, [el('summary', { text: 'Otros títulos que vi y no clasifiqué' }), lista(x.otras)]));
      informe.append(ver);
      totales();
    }
    function totales() {
      var r = elegidos(), e = r.estimado;
      total.textContent = '';
      total.append(el('div', null, [
        el('p', null, [el('strong', { text: u.pesos(e.inicial) }), ' inicial', e.mensual ? ' y ' : '', e.mensual ? el('strong', { text: u.pesos(e.mensual) }) : '', e.mensual ? ' al mes' : '']),
        el('p', { class: 'muted', text: u.plural(r.ahora.length, 'servicio', 'servicios') + ', cerca de ' + u.plural(e.dias, 'día hábil', 'días hábiles') + (e.agregados.length ? '. Suma lo que necesitan para funcionar: ' + e.agregados.join(', ') : '') + '.' })]),
        el('div', { class: 'lm-botones' }, [boton('Usar esto y seguir', 'btn', function () { armar(false); }),
          u.guardada() ? boton('Solo agregar la maqueta, sin cambiar servicios', 'btn-link', function () { armar(true); }) : null]));
      total.querySelector('button').disabled = !r.ahora.length;
    }
    // soloMaqueta: deja los servicios como están y agrega la explicación y la maqueta para mostrar.
    function armar(soloMaqueta) {
      // La presentación muestra solo las partes cuyo servicio está en la propuesta.
      var r = elegidos(), van = lectura.partes.filter(function (x) { return soloMaqueta || x.cuando !== 'no'; });
      var corto = function (cara) { return van.filter(function (x) { return x.cara === cara; }).map(function (x) { return { nombre: x.nombre, texto: x.texto, servicios: x.servicios }; }); };
      u.aplicar({
        soloMaqueta: soloMaqueta, ahora: r.ahora, despues: r.despues, archivo: archivo,
        // Lo que verá el cliente en la presentación. Sin pistas ni preguntas internas.
        sistema: { publico: corto('publico'), equipo: corto('equipo'), integra: lectura.integra.map(function (x) { return { nombre: x.nombre, para: x.para, necesita: x.necesita, pide: x.pide }; }) }
      });
    }
    return { limpiar: function () { turno++; lectura = archivo = null; informe.textContent = ''; decir(''); } };
  };
})(window);
