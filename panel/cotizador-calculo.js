// Cálculo del cotizador, sin pantalla ni base de datos: lo usan el panel y las funciones de Vercel.
// Una propuesta guarda copia del nombre y del precio de cada servicio: si después cambia el catálogo, no se mueve.
(function (raiz, crear) {
  if (typeof module === 'object' && module.exports) module.exports = crear();
  else raiz.CotizadorCalculo = crear();
})(this, function () {
  'use strict';

  var IVA = 0.19;
  var entero = function (n) { return Math.max(0, Math.round(Number(n) || 0)); };
  function acotar(n, min, max) { return Math.min(max, Math.max(min, entero(n))); }

  // ---------- Dependencias ----------
  // Un requisito se cumple con el servicio o, si es un conjunto de alternativas ("crm"), con cualquiera de ellas.
  function cumple(requisito, ids, servicios) {
    return servicios.some(function (s) { return ids.indexOf(s.id) >= 0 && (s.id === requisito || s.opcionDe === requisito); });
  }
  // Agrega un servicio con todo lo que necesita. Devuelve { ids, agregados, quitados } (sin contar el pedido).
  // Al cambiar de alternativa sale la anterior, junto con lo que dependía de ella.
  function agregar(id, ids, servicios) {
    var lista = ids.slice(), agregados = [], quitados = [];
    (function sumar(clave) {
      var s = servicios.find(function (x) { return x.id === clave; }) || servicios.find(function (x) { return x.opcionDe === clave; });
      if (!s || lista.indexOf(s.id) >= 0) return;
      if (s.opcionDe) {
        servicios.forEach(function (x) {
          if (x.opcionDe === s.opcionDe && lista.indexOf(x.id) >= 0) { lista.splice(lista.indexOf(x.id), 1); quitados.push(x.id); }
        });
      }
      lista.push(s.id);
      if (s.id !== id) agregados.push(s.id);
      (s.requiere || []).forEach(function (r) { if (!cumple(r, lista, servicios)) sumar(r); });
    })(id);
    var sinBase = huerfanos(lista, servicios);
    return {
      ids: lista.filter(function (x) { return sinBase.indexOf(x) < 0; }),
      agregados: agregados.filter(function (x) { return sinBase.indexOf(x) < 0; }), quitados: quitados.concat(sinBase)
    };
  }
  // Quita un servicio y los que no funcionan sin él.
  function quitar(id, ids, servicios) {
    var lista = ids.filter(function (x) { return x !== id; }), sinBase = huerfanos(lista, servicios);
    return { ids: lista.filter(function (x) { return sinBase.indexOf(x) < 0; }), agregados: [], quitados: sinBase };
  }
  function huerfanos(ids, servicios) {
    var quedan = ids.slice(), fuera = [], cambio = true;
    while (cambio) {
      cambio = false;
      quedan.slice().forEach(function (id) {
        var s = servicios.find(function (x) { return x.id === id; });
        if (s && (s.requiere || []).some(function (r) { return !cumple(r, quedan, servicios); })) {
          quedan.splice(quedan.indexOf(id), 1); fuera.push(id); cambio = true;
        }
      });
    }
    return fuera;
  }

  // ---------- Fechas (AAAA-MM-DD) ----------
  function dia(ymd) { return new Date(ymd + 'T12:00:00Z'); }
  function texto(d) { return d.toISOString().slice(0, 10); }
  function sumarDias(ymd, n) { var d = dia(ymd); d.setUTCDate(d.getUTCDate() + n); return texto(d); }
  // Cuenta de lunes a viernes. No descuenta feriados.
  function sumarHabiles(ymd, n) {
    var d = dia(ymd);
    while (n > 0) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) n--; }
    return texto(d);
  }

  // ---------- Totales ----------
  // Lo que cuesta un servicio al partir: si se cobra por unidad, su precio por la cantidad.
  function valor(s) { return entero(s.inicial) * (s.unidad ? Math.max(1, entero(s.cantidad)) : 1); }
  // Se avanza en paralelo, con unas 2 horas al día por proyecto: manda el trámite más largo o el total de horas.
  function plazo(servicios) {
    var horas = servicios.reduce(function (t, s) { return t + (Number(s.horas) || 0) * (s.unidad ? Math.max(1, entero(s.cantidad)) : 1); }, 0);
    return servicios.reduce(function (mayor, s) { return Math.max(mayor, entero(s.dias)); }, Math.ceil(horas / 2));
  }
  // p: { servicios: [{ id, inicial, unidad, cantidad, mensual, dias, horas }], plan: { mensual, cubre } | null,
  //      descuento: { tipo: 'no' | 'porcentaje' | 'monto', valor }, iva: 'no' | 'sumar',
  //      pct_inicio, inicio, dias (vacío: se calcula), dias_plan, meses }
  // El descuento rebaja solo el pago inicial. Los valores del catálogo son netos.
  function calcular(p) {
    var servicios = p.servicios || [], plan = p.plan || null, d = p.descuento || {};
    var conIva = function (neto) { var iva = p.iva === 'sumar' ? Math.round(neto * IVA) : 0; return { neto: neto, iva: iva, total: neto + iva }; };
    var subtotal = servicios.reduce(function (s, x) { return s + valor(x); }, 0);
    var rebaja = d.tipo === 'porcentaje' ? Math.round(subtotal * Math.min(100, Math.max(0, Number(d.valor) || 0)) / 100) : d.tipo === 'monto' ? entero(d.valor) : 0;
    rebaja = Math.min(rebaja, subtotal);
    var inicial = conIva(subtotal - rebaja);

    var cubre = (plan && plan.cubre) || [];
    var adicionales = servicios.filter(function (x) { return entero(x.mensual) && cubre.indexOf(x.id) < 0; });
    var mensual = conIva((plan ? entero(plan.mensual) : 0) + adicionales.reduce(function (s, x) { return s + entero(x.mensual); }, 0));

    var pct = acotar(p.pct_inicio, 0, 100), alInicio = Math.round(inicial.total * pct / 100);
    var dias = entero(p.dias) || plazo(servicios);
    var entrega = p.inicio ? sumarHabiles(p.inicio, dias) : null;
    return {
      subtotal: subtotal, descuento: rebaja, inicial: inicial, mensual: mensual, adicionales: adicionales,
      alInicio: alInicio, contraEntrega: inicial.total - alInicio, pctInicio: pct, dias: dias, entrega: entrega,
      inicioPlan: entrega && mensual.total ? sumarDias(entrega, entero(p.dias_plan)) : null,
      contrato: inicial.total + mensual.total * entero(p.meses)
    };
  }

  return {
    agregar: agregar, quitar: quitar, calcular: calcular, valor: valor,
    sumarDias: sumarDias, sumarHabiles: sumarHabiles
  };
});
