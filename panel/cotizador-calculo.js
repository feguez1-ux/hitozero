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
  function unidades(s) { return s.unidad ? Math.max(1, entero(s.cantidad)) : 1; }
  // Lo que cuesta un servicio al partir: sus tareas marcadas (o su precio, si no tiene tareas) por la cantidad.
  function valor(s) {
    var uno = s.tareas && s.tareas.length ? s.tareas.reduce(function (t, x) { return t + (activa(x) ? entero(x.valor) : 0); }, 0) : entero(s.inicial);
    return uno * unidades(s);
  }

  // ---------- Tareas y carta Gantt ----------
  var FASES = [['planificacion', 'Planificación'], ['requerimientos', 'Requerimientos'], ['diseno', 'Diseño'], ['desarrollo', 'Desarrollo'], ['pruebas', 'Pruebas'], ['entrega', 'Entrega']];
  // Las indispensables siempre van. El resto parte marcado, salvo las opcionales, que suman al precio.
  // sacada: Felipe quitó en esta propuesta una tarea de preparación o prueba, aunque sea indispensable.
  function activa(t) { return !t.sacada && (!!t.fija || (t.puesta == null ? !t.extra : !!t.puesta)); }
  // Reparte el pago inicial entre las tareas incluidas en proporción a lo que valían: su suma es siempre el precio del servicio.
  function cuadrar(s) {
    var base = (s.tareas || []).filter(function (t) { return !t.extra; });
    if (!base.length) return s;
    var meta = entero(s.inicial), suma = base.reduce(function (t, x) { return t + entero(x.valor); }, 0), resta = meta;
    if (suma !== meta) {
      base.forEach(function (t, i) {
        var v = suma ? entero(t.valor) / suma * meta : meta / base.length;
        t.valor = i === base.length - 1 ? resta : Math.min(resta, meta >= 100000 ? Math.round(v / 1000) * 1000 : Math.round(v));
        resta -= t.valor;
      });
    }
    s.horas = base.reduce(function (t, x) { return t + (Number(x.horas) || 0); }, 0);
    return s;
  }
  function horas(s) {
    var una = s.tareas && s.tareas.length ? s.tareas.reduce(function (t, x) { return t + (activa(x) ? Number(x.horas) || 0 : 0); }, 0) : Number(s.horas) || 0;
    return una * unidades(s);
  }
  // Lo que se le dice al cliente que incluye, según las tareas marcadas, y lo que quedó fuera.
  function alcance(s) {
    var incluye = (s.incluye || []).slice(), fuera = [];
    (s.tareas || []).forEach(function (t) {
      if (t.extra) { if (activa(t)) incluye.push(t.nombre); return; }
      if (activa(t)) return;
      var i = incluye.indexOf(t.quita);
      if (i >= 0) { if (t.deja) incluye[i] = t.deja; else incluye.splice(i, 1); }
      fuera.push(t.nombre);
    });
    return { incluye: incluye, fuera: fuera };
  }
  // Ordena las tareas por fase y las reparte en los días hábiles del proyecto según sus horas.
  // desde y hasta son posiciones: 0 es el comienzo del primer día hábil; una semana son 5.
  function cronograma(p) {
    var servicios = p.servicios || [], dias = entero(p.dias) || plazo(servicios, p.horas_dia), total = 0, hechas = 0;
    var fases = FASES.map(function (f) { return { id: f[0], nombre: f[1], tareas: [] }; });
    servicios.forEach(function (s) {
      if (!(s.tareas && s.tareas.length) && !entero(s.inicial)) return; // solo mensual: parte con el plan, no con el proyecto
      var lista = s.tareas && s.tareas.length ? s.tareas : [{ nombre: s.nombre, fase: 'desarrollo', horas: s.horas, valor: s.inicial, fija: true, sola: true }];
      lista.forEach(function (t) {
        var fase = fases.find(function (f) { return f.id === t.fase; }) || fases[3], va = activa(t);
        var h = (Number(t.horas) || 0) * unidades(s);
        if (va) total += h;
        fase.tareas.push({ servicio: s, tarea: t, nombre: t.nombre, activa: va, horas: h, valor: entero(t.valor) * unidades(s) });
      });
    });
    fases.forEach(function (f) {
      f.valor = f.horas = 0;
      f.tareas.forEach(function (x) {
        if (!x.activa) return;
        x.desde = total ? Math.min(dias - 1, Math.floor(hechas * dias / total + 1e-6)) : 0;
        hechas += x.horas;
        x.hasta = total ? Math.min(dias, Math.max(x.desde + 1, Math.ceil(hechas * dias / total - 1e-6))) : dias; // sin horas estimadas: todo el plazo
        f.valor += x.valor; f.horas += x.horas;
        f.desde = f.desde == null ? x.desde : Math.min(f.desde, x.desde);
        f.hasta = Math.max(f.hasta || 0, x.hasta);
      });
    });
    return { dias: dias, semanas: Math.max(1, Math.ceil(dias / 5)), fases: fases.filter(function (f) { return f.tareas.length; }) };
  }
  // "semana 1" o "semanas 2 a 4".
  function semanas(x) {
    var a = Math.floor(x.desde / 5) + 1, b = Math.max(a, Math.ceil(x.hasta / 5));
    return a === b ? 'semana ' + a : 'semanas ' + a + ' a ' + b;
  }
  // Fecha del día hábil n (0 es el primero).
  function diaHabil(inicio, n) { return sumarHabiles(sumarDias(inicio, -1), n + 1); }

  // Se avanza en paralelo, con unas 2 horas al día por proyecto si la propuesta no dice otra cosa: manda el trámite más largo o el total de horas.
  function plazo(servicios, porDia) {
    var suma = servicios.reduce(function (t, s) { return t + horas(s); }, 0);
    return servicios.reduce(function (mayor, s) { return Math.max(mayor, entero(s.dias)); }, Math.ceil(suma / (Number(porDia) || 2)));
  }
  // p: { servicios: [{ id, inicial, unidad, cantidad, mensual, dias, horas, tareas }], plan: { mensual, cubre } | null,
  //      descuento: { tipo: 'no' | 'porcentaje' | 'monto', valor }, iva: 'no' | 'sumar',
  //      pct_inicio, inicio, dias (vacío: se calcula con horas_dia), dias_plan, meses }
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
    var dias = entero(p.dias) || plazo(servicios, p.horas_dia);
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
    sumarDias: sumarDias, sumarHabiles: sumarHabiles, diaHabil: diaHabil,
    fases: FASES, activa: activa, cuadrar: cuadrar, horas: horas, alcance: alcance, cronograma: cronograma, semanas: semanas
  };
});
