// Guarda la maqueta del cliente en este navegador para mostrarla en la presentación. No la sube a ninguna parte.
// La propuesta solo guarda la clave (datos.maqueta_local): en otro computador hay que subir el archivo de nuevo.
(function (raiz) {
  'use strict';
  var DIAS = 90; // después se borra sola

  function abrir() {
    return new Promise(function (si, no) {
      var r = indexedDB.open('hz_maquetas', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('maquetas'); };
      r.onsuccess = function () { si(r.result); };
      r.onerror = function () { no(r.error); };
    });
  }
  async function usar(modo, hacer) {
    var db = await abrir();
    try {
      return await new Promise(function (si, no) {
        var t = db.transaction('maquetas', modo), p = hacer(t.objectStore('maquetas'));
        t.oncomplete = function () { si(p && p.result); };
        t.onerror = t.onabort = function () { no(t.error); };
      });
    } finally { db.close(); }
  }
  function guardar(nombre, html) {
    var clave = crypto.randomUUID(), limite = Date.now() - DIAS * 86400000;
    return usar('readwrite', function (s) {
      s.put({ nombre: nombre, html: html, fecha: Date.now() }, clave);
      s.openCursor().onsuccess = function (e) {
        var c = e.target.result;
        if (!c) return;
        if (c.value.fecha < limite) c.delete();
        c.continue();
      };
    }).then(function () { return clave; });
  }
  function leer(clave) { return clave ? usar('readonly', function (s) { return s.get(clave); }).catch(function () { return null; }) : Promise.resolve(null); }
  function borrar(clave) { return usar('readwrite', function (s) { s.delete(clave); }); }

  // La maqueta corre aislada: no alcanza la sesión del panel. Como así no tiene memoria propia, se le presta una que se borra al salir.
  var MEMORIA = '<script>(function(){["localStorage","sessionStorage"].forEach(function(n){var d={},s=Object.create({getItem:function(k){return k in d?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null}});' +
    'var p=new Proxy(s,{get:function(t,k){return k in t?t[k]:k==="length"?Object.keys(d).length:d[k]},set:function(t,k,v){d[k]=String(v);return true},deleteProperty:function(t,k){delete d[k];return true}});' +
    'Object.defineProperty(window,n,{configurable:true,get:function(){return p}})})})()<\/script>';
  function marco(html, antes) {
    var n = document.createElement('iframe'), cabeza = /<head\b[^>]*>/i.exec(html) || /<html\b[^>]*>/i.exec(html) || /^\s*<!doctype[^>]*>/i.exec(html);
    var corte = cabeza ? cabeza.index + cabeza[0].length : 0;
    n.title = 'Maqueta';
    n.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
    n.referrerPolicy = 'no-referrer';
    n.srcdoc = html.slice(0, corte) + (antes || '') + MEMORIA + html.slice(corte);
    return n;
  }

  raiz.MaquetaLocal = { guardar: guardar, leer: leer, borrar: borrar, marco: marco };
})(window);
