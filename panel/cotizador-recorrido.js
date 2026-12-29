// Recorre una maqueta como lo haría una persona: la abre aislada, toca sus menús, pestañas y botones, y anota lo que va apareciendo.
// Así se leen también las pantallas ocultas, las ventanas emergentes y lo que arma el código al funcionar.
// Todo ocurre en este navegador: la maqueta no alcanza la sesión del panel ni puede enviar datos a otra parte.
// Este archivo se puede abrir sin iniciar sesión: aquí no van precios ni datos de clientes.
(function (raiz) {
  'use strict';
  var TOPE = 20000, PAGINAS = 15; // milisegundos por página y páginas por archivo

  // Esta función viaja como texto y corre dentro de la maqueta: no puede usar nada de afuera.
  function caminar(TIEMPO) {
    var espera = window.setTimeout.bind(window), fin = Date.now() + TIEMPO, vistos = {}, sitios = {}, nuevos = [], pantallas = {}, dirs = {}, dirHecha = {}, hechos = {}, porTipo = {}, pendientes = {}, volver = null, pasos = 0;
    var FUERA = 'script,style,noscript,svg,head,template';
    var limpio = function (t) { return String(t || '').replace(/\s+/g, ' ').trim(); };
    // Las esperas de la maqueta se acortan; los avisos emergentes se anotan y no detienen el recorrido.
    window.setTimeout = function (f, ms) { return espera.apply(null, [f, Math.min(Number(ms) || 0, 40)].concat([].slice.call(arguments, 2))); };
    window.alert = function (t) { anotar(t, 'aviso'); };
    window.confirm = function (t) { anotar(t, 'aviso'); return true; };
    window.prompt = function (t) { anotar(t, 'aviso'); return 'Ejemplo'; };
    window.print = function () {};
    window.open = function (u) { anotar(u, 'enlace'); return null; };
    ['pushState', 'replaceState'].forEach(function (n) { var f = history[n].bind(history); history[n] = function (e, t, u) { try { f(e, t, u); } catch (x) { try { f(e, t); } catch (y) { /* sin historial aquí */ } } }; });
    addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]'), h = a && a.getAttribute('href');
      if (!a) return;
      // Un enlace interno se abre a mano: dentro del recuadro el navegador lo confunde con otra página.
      if (!/^javascript:/i.test(h)) { e.preventDefault(); if (/^#./.test(h)) espera(function () { if (location.hash !== h) location.hash = h; }, 0); }
    }, true);

    // La "forma" de un texto (sus cajas) permite distinguir una función de una lista de datos de ejemplo.
    function forma(n) { var t = []; for (var i = 0; n && n !== document.body && i < 4; i++, n = n.parentElement) t.push(n.tagName + '.' + limpio(n.getAttribute('class')).replace(/\b(activ[eoa]|on|sel\w*|open)\b/g, '')); return t.join('<'); }
    function anotar(t, tipo, n) {
      t = limpio(t);
      if (t.length < 3 || t.length > 900 || !/[a-záéíóúñ]{3}/i.test(t)) return;
      var clave = tipo + '|' + t;
      if (vistos[clave]) return;
      vistos[clave] = true;
      nuevos.push({ texto: t, tipo: tipo, donde: donde(), forma: n ? forma(n) : '' });
    }
    function visible(n) { return n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden'; }
    function donde() {
      var l = document.querySelectorAll('dialog[open] h1,dialog[open] h2,dialog[open] h3,main h1,main h2,h1,h2');
      for (var i = 0; i < l.length; i++) if (visible(l[i]) && limpio(l[i].textContent)) return limpio(l[i].textContent).slice(0, 70);
      return limpio(document.title).slice(0, 70);
    }
    function tipoDe(n) {
      if (/^H[1-4]$/.test(n.tagName)) return 'titulo';
      if (n.closest('button,summary,[role=button],[role=tab],[role=menuitem]')) return 'boton';
      if (n.closest('nav a,aside a')) return 'menu';
      if (/^(LABEL|LEGEND|TH)$/.test(n.tagName)) return 'campo';
      return 'texto';
    }
    function cosechar(base) {
      if (!base || base.nodeType !== 1 || base.closest(FUERA)) return;
      var l = [base].concat([].slice.call(base.querySelectorAll('*'))), dentro = null;
      l.forEach(function (n) {
        if (n.closest(FUERA)) return;
        ['placeholder', 'aria-label', 'title', 'alt'].forEach(function (a) { if (n.hasAttribute && n.hasAttribute(a)) anotar(n.getAttribute(a), 'texto'); });
        if (n.tagName === 'INPUT' && /^(submit|button)$/.test(n.type)) anotar(n.value, 'boton', n);
        if (n.tagName === 'A') { var h = n.getAttribute('href') || ''; if (/^#./.test(h)) dirs[h] = true; else if (/wa\.me|whatsapp/.test(h)) anotar('Enlace a WhatsApp', 'texto'); }
        if (dentro && dentro.contains(n)) return;
        for (var c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.nodeValue.trim()) {
          dentro = n;
          // Se separan los bloques para no pegar palabras de cajas distintas.
          var t = []; (function junta(x) { for (var y = x.firstChild; y; y = y.nextSibling) { if (y.nodeType === 3) t.push(y.nodeValue); else if (y.nodeType === 1 && !y.matches(FUERA)) { t.push(' '); junta(y); t.push(' '); } } })(n);
          anotar(t.join(''), tipoDe(n), n.closest('button,summary,a') || n);
          break;
        }
      });
    }
    var cola = [], observa = new MutationObserver(function (l) { l.forEach(function (m) { if (m.type === 'characterData') cola.push(m.target.parentElement); else [].push.apply(cola, m.addedNodes.length ? [m.target] : []); }); if (cola.length > 40) cola = [document.body]; });
    function barrer() { var l = cola.filter(function (n, i) { return cola.indexOf(n) === i && n && n.isConnected; }); cola = []; l.forEach(cosechar); }
    function entregar(ultimo, completo) {
      barrer();
      parent.postMessage({ hzRecorrido: 1, textos: nuevos.splice(0), pantallas: Object.keys(pantallas).length, pasos: pasos, fin: !!ultimo, completo: !!completo }, '*');
    }

    var NO = /cerrar sesi|^salir|reiniciar|pantalla completa|imprimir|descargar|cambiar tema/i, CIERRA = /^(×|x|✕|cerrar|cancelar|volver|atr[aá]s|entendido|listo)$/i;
    function clave(n) { return n.tagName + '|' + limpio(n.textContent || n.value || '').replace(/\d+/g, '#').slice(0, 80) + '|' + (n.getAttribute('aria-label') || '').replace(/\d+/g, '#') + '|' + (n.getAttribute('href') || '').slice(0, 80) + '|' + forma(n); }
    function esMenu(n) { return !!n.closest('nav,aside,[role=tablist],[role=tab]'); }
    function tocables() {
      return [].slice.call(document.querySelectorAll('button,summary,select,a[href],[role=button],[role=tab],[role=menuitem],[onclick],input[type=submit],input[type=button],input[type=radio],input[type=checkbox],[tabindex="0"]')).filter(function (n) { return !n.disabled && visible(n) && !(n.tagName === 'A' && /^(#.|https?:|mailto:|tel:)/.test(n.getAttribute('href') || '') && !n.onclick); }); // los enlaces internos se visitan aparte
    }
    // Rellena el formulario con datos de ejemplo para poder ver qué pasa después.
    function rellenar(f) {
      [].forEach.call(f.querySelectorAll('input,textarea,select'), function (n) {
        if (n.disabled || n.readOnly || /^(hidden|file|submit|button|search|radio)$/.test(n.type)) return;
        if (n.type === 'checkbox') { if (n.required && !n.checked) n.click(); return; }
        if (n.value) return;
        if (n.tagName === 'SELECT') n.selectedIndex = n.options.length - 1;
        else n.value = { email: 'ejemplo@ejemplo.cl', tel: '+56900000000', number: '1', date: '2030-01-15', time: '10:00', url: 'https://ejemplo.cl' }[n.type] || (/rut/i.test(n.name + n.id + n.placeholder) ? '11.111.111-1' : 'Ejemplo');
        ['input', 'change'].forEach(function (e) { n.dispatchEvent(new Event(e, { bubbles: true })); });
      });
    }
    // Primero se abren todos los menús y pantallas; después se toca lo que hay en cada una.
    var primera = true, grupos = {};
    function direccion(tope) {
      return Object.keys(dirs).find(function (k) { return !dirHecha[k] && (grupos[k.split(/[\/=?]/)[0]] || 0) < tope; });
    }
    function siguiente() {
      var menu = null, cierra = null, elegido = null;
      tocables().some(function (n) {
        var t = limpio(n.textContent || n.value), k = clave(n), m = esMenu(n);
        if (NO.test(t)) return false;
        if (n.tagName === 'SELECT') {
          for (var i = 0; i < Math.min(n.options.length, 10); i++) { var ko = k + '#' + i; if (!hechos[ko]) { elegido = { n: n, k: ko, opcion: i }; return true; } }
          return false;
        }
        if (hechos[k]) return false;
        var f = forma(n);
        if (!m && (porTipo[f] || 0) >= 12) return false; // en una lista larga basta con probar algunos
        if (CIERRA.test(t) || CIERRA.test(n.getAttribute('aria-label') || '')) { cierra = cierra || { n: n, k: k }; return false; }
        if (m) { menu = menu || { n: n, k: k, menu: true }; pendientes[k] = pendientes[k] || volver; return false; }
        if (!elegido) elegido = { n: n, k: k, f: f }; else pendientes[k] = pendientes[k] || volver;
        return false;
      });
      if (primera && menu) return menu;
      if (primera) { if (elegido && elegido.opcion == null) pendientes[elegido.k] = pendientes[elegido.k] || volver; return null; }
      return elegido || cierra || menu;
    }
    function tocar(x) {
      var n = x.n;
      hechos[x.k] = true; delete pendientes[x.k]; pasos++;
      if (x.f) porTipo[x.f] = (porTipo[x.f] || 0) + 1;
      if (x.menu) volver = { k: x.k };
      try {
        if (x.opcion != null) { n.selectedIndex = x.opcion; ['input', 'change'].forEach(function (e) { n.dispatchEvent(new Event(e, { bubbles: true })); }); return; }
        var f = n.closest('form');
        if (f && n.type !== 'checkbox' && n.type !== 'radio' && n.type !== 'button') rellenar(f);
        n.click();
      } catch (e) { /* un botón que falla no detiene el recorrido */ }
    }
    function irA(h) { var g = h.split(/[\/=?]/)[0]; if (!dirHecha[h]) grupos[g] = (grupos[g] || 0) + 1; dirHecha[h] = true; volver = { h: h }; pasos++; try { location.hash = h; } catch (e) { /* sigue */ } }
    var regresos = {};
    function paso() {
      barrer();
      var d = donde(); if (d) pantallas[d] = true;
      if (pasos % 6 === 0) entregar();
      if (Date.now() > fin) return entregar(true, false);
      var x = siguiente();
      if (x) { tocar(x); return espera(paso, 45); }
      var h = direccion(primera ? 3 : 0);
      if (h) { irA(h); return espera(paso, 60); }
      if (primera) { primera = false; return espera(paso, 0); }
      // Vuelve a las pantallas donde quedó algo sin tocar.
      var k = Object.keys(pendientes).find(function (q) { return !hechos[q] && pendientes[q]; });
      if (k) {
        var v = pendientes[k], id = v.h || v.k; regresos[id] = (regresos[id] || 0) + 1;
        if (regresos[id] > 12) hechos[k] = true;
        else if (v.h) irA(v.h);
        else { var n = tocables().find(function (y) { return clave(y) === v.k; }); if (n) { volver = v; try { n.click(); } catch (e) { /* sigue */ } } else hechos[k] = true; }
        if (regresos[id] > 1 && regresos[id] % 3 === 0) hechos[k] = true;
        return espera(paso, 60);
      }
      h = direccion(12);
      if (h) { irA(h); return espera(paso, 60); }
      entregar(true, true);
    }
    function partir() {
      fin = Date.now() + TIEMPO;
      observa.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
      cosechar(document.body);
      if (location.hash) dirHecha[location.hash] = true;
      espera(paso, 120);
    }
    if (document.readyState === 'complete') espera(partir, 200); else addEventListener('load', function () { espera(partir, 200); });
    espera(function () { if (!pasos && document.body) partir(); }, 5000);
  }

  // Permite el código y los estilos de la maqueta, pero ninguna salida de datos.
  var REGLA = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src https: \'unsafe-inline\' \'unsafe-eval\' blob: data:; style-src https: \'unsafe-inline\'; font-src https: data:; img-src data: blob:; media-src data: blob:; connect-src \'none\'; form-action \'none\'; frame-src \'none\'">';

  function unaPagina(html, avance) {
    return new Promise(function (listo) {
      var r = { textos: [], pantallas: 0, pasos: 0, completo: false }, m = raiz.MaquetaLocal.marco(html, REGLA + '<script>(' + caminar + ')(' + TOPE + ')<\/script>'), reloj;
      m.setAttribute('sandbox', 'allow-scripts allow-forms');
      m.setAttribute('aria-hidden', 'true'); m.tabIndex = -1;
      m.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:800px;border:0;opacity:.01;pointer-events:none;z-index:-1';
      function cerrar() { clearTimeout(reloj); removeEventListener('message', oir); m.remove(); listo(r); }
      function oir(e) {
        if (e.source !== m.contentWindow || !e.data || e.data.hzRecorrido !== 1 || !Array.isArray(e.data.textos)) return;
        // Lo que llega es solo texto: se usa para leer, nunca como código.
        e.data.textos.slice(0, 5000).forEach(function (t) {
          if (r.textos.length < 20000 && t && typeof t.texto === 'string') r.textos.push({ texto: t.texto.slice(0, 900), tipo: String(t.tipo), donde: String(t.donde || '').slice(0, 70), forma: String(t.forma || '').slice(0, 400) });
        });
        r.pantallas = Math.min(500, Number(e.data.pantallas) || 0);
        r.pasos = Math.min(5000, Number(e.data.pasos) || 0);
        avance(r.pantallas);
        if (e.data.fin) { r.completo = !!e.data.completo; cerrar(); }
      }
      addEventListener('message', oir);
      reloj = setTimeout(cerrar, TOPE + 7000);
      document.body.append(m);
    });
  }
  // paginas: [{ nombre, html }]. Devuelve { textos, pantallas, pasos, completo }.
  async function recorrer(paginas, avance) {
    var t = { textos: [], pantallas: 0, pasos: 0, completo: paginas.length <= PAGINAS };
    for (var i = 0; i < Math.min(paginas.length, PAGINAS); i++) {
      var r = await unaPagina(paginas[i].html, function (n) { avance(t.pantallas + n); });
      t.textos = t.textos.concat(r.textos);
      t.pantallas += Math.max(r.textos.length ? 1 : 0, r.pantallas);
      t.pasos += r.pasos;
      t.completo = t.completo && r.completo;
    }
    return t;
  }
  raiz.RecorridoMaqueta = { recorrer: recorrer };
})(window);
