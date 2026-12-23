// Qué canal trae clientes: clasifica cada lead y resume cuántos avanzaron y cuántos se ganaron.
// Lo usan el Resumen (tarjeta "¿De dónde vienen mis mejores clientes?") y la ficha del lead.
(function (raiz) {
  'use strict';

  // Ventas ganadas desde las que se nombra un canal como el mejor. Es una referencia práctica, no una regla estadística.
  var MIN_GANADOS = 10;

  var CANALES = {
    campanas: 'Campañas pagadas', instagram: 'Instagram', facebook: 'Facebook', google: 'Google', linkedin: 'LinkedIn',
    web: 'Página web', whatsapp: 'WhatsApp directo', referido: 'Referidos', contacto_directo: 'Contacto directo',
    otro: 'Otro', sin_registrar: 'Sin registrar'
  };
  var ETAPA = { nuevo: 0, contactado: 0, reunion_agendada: 1, diagnostico: 1, propuesta: 2, negociacion: 2, ganado: 3 };

  function deFuente(l) {
    var s = (l.utm_source || '').toLowerCase(), medio = (l.utm_medium || '').toLowerCase();
    // "facebook/paid" sin campaña lo ponía la web a cualquier enlace de Facebook o Instagram, pagado o no.
    var dudoso = s === 'facebook' && medio === 'paid' && !l.utm_campaign;
    if (/^(cpc|ppc|cpm|ads?|paid.*)$/.test(medio) && !dudoso) return 'campanas';
    if (s === 'ig' || s.indexOf('instagram') >= 0) return 'instagram';
    if (s === 'fb' || s.indexOf('facebook') >= 0) return 'facebook';
    if (/(^|\.)google(\.|$)/.test(s)) return 'google';
    if (s === 'lnkd.in' || s.indexOf('linkedin') >= 0) return 'linkedin';
    if (s === 'hitozero.cl') return 'web';
    return null;
  }

  // Canal de un lead. Lo que eligió Felipe manda; el dato automático solo precisa los que entraron por la web o WhatsApp.
  function canalDe(l) {
    if (!l.origen) return 'sin_registrar';
    if (l.origen === 'meta_lead_ads') return 'campanas';
    if (l.origen === 'web' || l.origen === 'whatsapp') return deFuente(l) || l.origen;
    return CANALES[l.origen] ? l.origen : 'otro';
  }

  // Monto de una venta ganada. Único lugar que cambia cuando existan montos aceptados o pagados.
  function montoGanado(l) { return l.monto_estimado == null ? null : +l.monto_estimado; }

  function porId(filas) {
    var m = {};
    (filas || []).forEach(function (f) { m[f.lead_id] = f; });
    return m;
  }

  // evidencia: { perdidas: cambios a "perdido" del más antiguo al más nuevo, reuniones, cotizaciones }.
  // La etapa es la actual, así un lead movido por error y devuelto no cuenta como avance. En los perdidos es la que
  // tenían al perderse. Una reunión registrada o una cotización enviada también cuentan.
  function resumir(leads, evidencia, desde) {
    var perdidas = porId(evidencia.perdidas), reuniones = porId(evidencia.reuniones), cotizaciones = porId(evidencia.cotizaciones);
    var filas = {};
    leads.forEach(function (l) {
      var c = canalDe(l);
      var f = filas[c] || (filas[c] = { canal: c, nombre: CANALES[c], leads: 0, nuevos: 0, reunion: 0, propuesta: 0, ganados: 0, monto: 0, sinMonto: 0 });
      var estado = l.estado === 'perdido' ? (perdidas[l.id] || {}).estado_anterior : l.estado;
      var etapa = Math.max(ETAPA[estado] || 0, reuniones[l.id] ? 1 : 0, cotizaciones[l.id] ? 2 : 0);
      f.leads++;
      if (new Date(l.created_at) >= desde) f.nuevos++;
      if (etapa >= 1) f.reunion++;
      if (etapa >= 2) f.propuesta++;
      if (l.estado === 'ganado') {
        var m = montoGanado(l);
        f.ganados++;
        if (m == null) f.sinMonto++; else f.monto += m;
      }
    });
    return Object.keys(filas).map(function (k) { return filas[k]; }).sort(function (a, b) {
      return b.ganados - a.ganados || b.monto - a.monto || b.leads - a.leads || (a.nombre < b.nombre ? -1 : 1);
    });
  }

  function n(cantidad, uno, varios) { return cantidad + ' ' + (cantidad === 1 ? uno : varios); }
  function lista(xs) { return xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1]; }
  function suma(filas, campo) { return filas.reduce(function (s, f) { return s + f[campo]; }, 0); }

  // Respuesta en lenguaje claro: { titulo, detalle }. No nombra un ganador mientras haya pocas ventas.
  function responder(filas, pesos) {
    var leads = suma(filas, 'leads'), ganados = suma(filas, 'ganados');
    if (!leads) return { titulo: 'Aún no hay leads registrados.', detalle: '' };
    var conocidos = filas.filter(function (f) { return f.canal !== 'sin_registrar'; });
    if (!ganados) {
      return {
        titulo: 'Todavía no se puede saber: aún no hay negocios ganados.',
        detalle: 'Tienes ' + n(leads, 'lead', 'leads') + (filas.length === 1
          ? (leads === 1 ? ' en un solo canal (' : ', todos en un solo canal (') + filas[0].nombre + ')'
          : ' en ' + filas.length + ' canales') +
          '. Marca como Ganado cada negocio que cierres, con su monto, y aquí verás de dónde vino.'
      };
    }
    var con = conocidos.filter(function (f) { return f.ganados; });
    var reparto = lista(filas.filter(function (f) { return f.ganados; }).map(function (f) { return f.nombre + ' (' + f.ganados + ')'; }));
    var comparables = suma(con, 'ganados'); // los de origen desconocido no ayudan a comparar
    if (comparables < MIN_GANADOS || conocidos.length < 2) {
      return {
        titulo: 'Es pronto para concluir: llevas ' + n(ganados, 'negocio ganado', 'negocios ganados') + '.',
        detalle: 'Hasta ahora: ' + reparto + '. ' + (comparables < MIN_GANADOS
          ? 'Desde unos ' + MIN_GANADOS + ' ganados con origen conocido se puede empezar a comparar canales.'
          : 'Falta tener leads de más de un canal conocido para comparar.')
      };
    }
    var maxG = Math.max.apply(null, con.map(function (f) { return f.ganados; }));
    var maxM = Math.max.apply(null, con.map(function (f) { return f.monto; }));
    var porCantidad = con.filter(function (f) { return f.ganados === maxG; });
    var porMonto = con.filter(function (f) { return f.monto === maxM; });
    if (porCantidad.length === 1 && porMonto.length === 1 && porCantidad[0] === porMonto[0]) {
      return {
        titulo: 'Tus mejores clientes vienen de: ' + porCantidad[0].nombre + '.',
        detalle: 'Es el canal con más negocios ganados (' + maxG + ' de ' + ganados + ') y con más monto (' + pesos(maxM) + ').'
      };
    }
    var nombres = function (xs) { return lista(xs.map(function (f) { return f.nombre; })); };
    return {
      titulo: 'No hay un solo canal ganador.',
      detalle: 'Más negocios ganados: ' + nombres(porCantidad) + ' (' + maxG + (porCantidad.length > 1 ? ' cada uno' : '') + '). ' +
        (maxM ? 'Más monto: ' + nombres(porMonto) + ' (' + pesos(maxM) + ').' : 'Falta anotar los montos.')
    };
  }

  // Leads que llegaron con una campaña identificada.
  function campanas(leads) {
    var m = {};
    leads.forEach(function (l) {
      var c = l.campana || l.utm_campaign;
      if (!c) return;
      var f = m[c] || (m[c] = { nombre: c, leads: 0, ganados: 0 });
      f.leads++;
      if (l.estado === 'ganado') f.ganados++;
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.ganados - a.ganados || b.leads - a.leads; });
  }

  var api = { NOMBRES: CANALES, canalDe: canalDe, resumir: resumir, responder: responder, campanas: campanas };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.CanalesLeads = api;
})(typeof window !== 'undefined' ? window : this);
