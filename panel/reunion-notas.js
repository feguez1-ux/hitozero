// Ordena notas pegadas de una reunión: de qué se trató, acuerdos, compromisos y próximo paso.
// Son reglas de texto que corren en el navegador: no usa IA, no tiene costo y no envía nada afuera.
// Reconoce títulos ("Acuerdos", "Próximos pasos sugeridos"…), etiquetas ("Acuerdo: …") y frases sueltas.
// Uso: ordenarNotas(texto, { base: 'AAAA-MM-DD' (día de la reunión), cliente: 'Nombre', empresa: '…' })
(function (raiz) {
  'use strict';

  var TITULOS = [
    ['paso', /^(el )?(proximo|siguiente) paso$/],
    ['compromisos', /^(compromisos?|tareas?|pendientes?|(proximos|siguientes) pasos( sugeridos| recomendados)?|(suggested )?next steps|action items)$/],
    ['acuerdos', /^(acuerdos?|acordado|lo acordado|decisiones|decisions)$/],
    ['resultado', /^(resumen|resumen de la reunion|summary|temas?|objetivo|proyecto|contexto|necesidad|de que se trato)$/],
    // Partes largas de los resúmenes automáticos: quedan solo en las notas originales.
    ['omitir', /^(detalles|details|transcripcion|transcript|invitados|asistentes|participantes|archivos adjuntos|registros de la reunion)$/]
  ];
  var MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  var DIAS = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
  var CANTIDAD = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
  var RE_ACUERDO = /^(quedamos|acordamos|se acordo|acordado|decidimos|se decidio)\b/;
  var RE_COMPROMISO = /\b(se compromet\w+|me compromet\w+|nos compromet\w+|quedo de|quede de|queda de|debo|debemos|debe enviar|tengo que|tenemos que|tiene que|hay que)\b/;
  var RE_NOSOTROS = /^(nosotros|yo|hito ?zero|felipe( \w+)?)$/;

  // Minúsculas y sin tildes, conservando el largo del texto.
  function normal(t) { return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function mayuscula(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function limpiar(linea) {
    return linea.replace(/\*\*|__/g, '').replace(/^[\s#>]*([-*•◦▪–—]\s+|\d{1,2}[.)]\s+)?(\[[ xX]?\]\s*|[☐☑✓]\s*)?/, '').trim();
  }
  function titulo(t) {
    var n = normal(t).trim();
    for (var i = 0; i < TITULOS.length; i++) if (TITULOS[i][1].test(n)) return TITULOS[i][0];
    return null;
  }

  function iso(f) { return f.toISOString().slice(0, 10); }
  function sumar(base, dias) { var f = new Date(base + 'T12:00:00Z'); f.setUTCDate(f.getUTCDate() + dias); return iso(f); }
  function armar(anio, mes, dia, base) {
    var conAnio = anio != null;
    if (conAnio && anio < 100) anio += 2000;
    var f = new Date(Date.UTC(conAnio ? anio : +base.slice(0, 4), mes - 1, dia, 12));
    if (f.getUTCMonth() !== mes - 1 || f.getUTCDate() !== dia) return null;
    // Sin año, una fecha anterior a la reunión es del año siguiente.
    if (!conAnio && iso(f) < base) f = new Date(Date.UTC(+base.slice(0, 4) + 1, mes - 1, dia, 12));
    return iso(f);
  }

  // Primera fecha mencionada en el texto, contada desde el día de la reunión. null si no hay.
  function buscarFecha(texto, base) {
    var n = normal(texto), m;
    if ((m = n.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) return armar(+m[1], +m[2], +m[3], base);
    if ((m = n.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/))) return armar(+m[3], +m[2], +m[1], base);
    if ((m = n.match(/\b(\d{1,2}) de ([a-z]+)(?: (?:de|del) (\d{4}))?\b/)) && MESES[m[2]]) return armar(m[3] ? +m[3] : null, MESES[m[2]], +m[1], base);
    if ((m = n.match(/\b(?:el|al|del|dia) (\d{1,2})\/(\d{1,2})\b/))) return armar(null, +m[2], +m[1], base);
    if (/\bpasado manana\b/.test(n)) return sumar(base, 2);
    if ((m = n.match(/\b(?:en|dentro de) (\d{1,2}|un|una|dos|tres|cuatro|cinco) (dia|semana)s?\b/))) {
      return sumar(base, (CANTIDAD[m[1]] || +m[1]) * (m[2] === 'semana' ? 7 : 1));
    }
    if ((m = n.match(/\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/))) {
      return sumar(base, ((DIAS[m[1]] - new Date(base + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1);
    }
    if (/\b(proxima semana|semana que viene)\b/.test(n)) return sumar(base, ((8 - new Date(base + 'T12:00:00Z').getUTCDay()) % 7) || 7);
    // "mañana" como día, no "en la mañana".
    if (/(^|[^a-z] ?)manana\b/.test(n.replace(/\b(la|de|por la|en la) manana\b/g, ''))) return sumar(base, 1);
    if (/\bhoy\b/.test(n)) return base;
    return null;
  }

  function compromiso(texto, op) {
    var responsable = 'nosotros', cliente = normal(op.cliente || '').trim(), empresa = normal(op.empresa || '').trim();
    var nombre = cliente.split(/\s+/)[0];
    function esCliente(quien) {
      return /^(el |la )?client[ea]$/.test(quien) || (nombre && quien.split(/\s+/)[0] === nombre) || (empresa && quien === empresa);
    }
    // "[Ana Pérez] Enviar…" o "Cliente: enviar…"
    var m = texto.match(/^\[([^\]]{1,80})\]\s*(.+)$/) || texto.match(/^([^:]{1,40}):\s*(.+)$/);
    var quien = m ? normal(m[1]).trim() : '';
    if (m && esCliente(quien)) { responsable = 'cliente'; texto = m[2]; }
    else if (m && RE_NOSOTROS.test(quien)) texto = m[2];
    else {
      var n = normal(texto);
      if (/^(el |la )?client[ea]\b/.test(n) || /\((el )?cliente\)/.test(n) ||
        (nombre && n.split(/[\s,]+/)[0] === nombre) || (empresa && n.indexOf(empresa + ' ') === 0)) responsable = 'cliente';
    }
    return { texto: mayuscula(texto.trim()).slice(0, 250), responsable: responsable, fecha: buscarFecha(texto, op.base), hecho: false };
  }

  function ordenarNotas(texto, op) {
    var r = { resultado: [], acuerdos: [], compromisos: [], paso: '' }, seccion = null;
    function agregar(destino, t) {
      if (!t || destino === 'omitir') return;
      if (destino === 'paso') { if (!r.paso) r.paso = t; else r.compromisos.push(compromiso(t, op)); }
      else if (destino === 'compromisos') r.compromisos.push(compromiso(t, op));
      else r[destino].push(t);
    }
    String(texto || '').split(/\r?\n/).forEach(function (cruda) {
      var linea = limpiar(cruda);
      if (!linea) return;
      var t = titulo(linea.replace(/:$/, ''));
      if (t) { seccion = t; return; }
      var m = linea.match(/^([^:]{3,40}):\s*(.+)$/);
      if (m && (t = titulo(m[1]))) { agregar(t, m[2]); return; }
      if (seccion) { agregar(seccion, linea); return; }
      // Texto corrido o dictado: se revisa frase por frase.
      linea.replace(/([.;!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])/g, '$1\n').split('\n').forEach(function (frase) {
        var n = normal(frase), p = frase.match(/^(?:el\s+)?(?:pr[oó]ximo|siguiente)\s+paso(?:\s+(?:es|ser[aá]))?[:,]?\s+(.+)$/i);
        agregar(p ? 'paso' : RE_ACUERDO.test(n) ? 'acuerdos' : RE_COMPROMISO.test(n) ? 'compromisos' : 'resultado', p ? mayuscula(p[1]) : frase);
      });
    });

    var compromisos = r.compromisos.slice(0, 20), paso = r.paso, fecha = paso ? buscarFecha(paso, op.base) : null;
    if (!paso && compromisos.length) {
      // Sin próximo paso escrito, se propone el compromiso nuestro con fecha más cercana.
      var nuestros = compromisos.filter(function (c) { return c.responsable === 'nosotros'; });
      var elegido = (nuestros.length ? nuestros : compromisos).slice().sort(function (a, b) {
        return (a.fecha || '9999') < (b.fecha || '9999') ? -1 : (a.fecha || '9999') > (b.fecha || '9999') ? 1 : 0;
      })[0];
      paso = (elegido.responsable === 'cliente' ? 'Confirmar con el cliente: ' : '') + elegido.texto;
      fecha = elegido.fecha;
    }
    return {
      resultado: r.resultado.join('\n').slice(0, 2000),
      acuerdos: r.acuerdos.join('\n').slice(0, 5000),
      compromisos: compromisos,
      siguiente_paso: paso.replace(/\.$/, '').slice(0, 300),
      fecha_siguiente_paso: fecha
    };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { ordenarNotas: ordenarNotas, buscarFecha: buscarFecha };
  else raiz.ordenarNotas = ordenarNotas;
})(this);
