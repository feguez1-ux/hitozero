// Cotización armada desde una propuesta del cotizador (tabla propuestas).
// Toma solo lo que el cliente puede ver: costos, mínimos y notas internas no pasan de aquí.
const { calcular, valor, alcance, cronograma, semanas } = require('../../panel/cotizador-calculo.js');

const pesos = (n) => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(n);
// Bajo esto un total es un monto de prueba o simbólico, como $1: no se cotiza ni se envía.
const MONTO_MINIMO = 10000;
const dias = (n, habiles) => n + (n === 1 ? ' día' + (habiles ? ' hábil' : '') : ' días' + (habiles ? ' hábiles' : ''));
// Las letras del PDF no traen emojis ni símbolos raros: se quitan para que el PDF y la página digan lo mismo.
const texto = (t) => String(t == null ? '' : t).replace(/\s+/g, ' ').replace(/−/g, '-')
  .replace(/[^\u0020-\u007e\u00a1-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g, '').trim();
const frase = (t) => { const s = texto(t); return s && !/[.!?]$/.test(s) ? s + '.' : s; };

// Devuelve { contenido, monto, pendientes }. contenido es lo que muestran el PDF y la página de aceptación.
// propuesta.planes: los planes del catálogo, para que el cliente compare. propuesta.sinAprobar: ids del catálogo que Felipe todavía no aprueba.
function contenidoPropuesta(propuesta, { fecha, vence }) {
  const d = propuesta.datos, c = calcular(d);
  if (!d.servicios.length || !c.inicial.total) throw new Error('La propuesta no tiene un pago inicial que cotizar. Revísala en el Cotizador.');
  if (c.inicial.total < MONTO_MINIMO) throw new Error('El pago inicial de la propuesta es ' + pesos(c.inicial.total) + ', un monto simbólico. Corrígelo en el Cotizador antes de cotizar.');
  const detalle = d.servicios.filter((s) => valor(s) || !s.mensual)
    .map((s) => [texto(s.nombre) + (s.unidad && s.cantidad > 1 ? ' (' + s.cantidad + ')' : ''), pesos(valor(s))]);
  if (c.descuento) detalle.push(['Descuento' + (d.descuento.motivo ? ': ' + texto(d.descuento.motivo) : ''), '-' + pesos(c.descuento)]);
  if (c.inicial.iva) detalle.push(['Neto', pesos(c.inicial.neto)], ['IVA (19%)', pesos(c.inicial.iva)]);

  let plan = null;
  if (c.mensual.total) {
    const partes = d.plan ? [['Plan ' + texto(d.plan.nombre), pesos(d.plan.mensual)]] : [];
    c.adicionales.forEach((s) => partes.push([texto(s.nombre), pesos(s.mensual)]));
    if (c.mensual.iva) partes.push(['IVA (19%)', pesos(c.mensual.iva)]);
    plan = {
      nombre: d.plan ? 'Plan ' + texto(d.plan.nombre) : 'Servicios mensuales',
      valor: pesos(c.mensual.total), detalle: partes, incluye: d.plan ? d.plan.incluye.map(texto) : [],
      inicio: 'Comienza ' + dias(d.dias_plan) + ' después de la entrega' + (d.meses ? ', con una permanencia mínima de ' + d.meses + (d.meses === 1 ? ' mes' : ' meses') : '') + '.',
    };
  }
  const planes = !d.plan ? [] : (propuesta.planes || []).map((x) => (x.id === d.plan.id ? { ...d.plan, elegido: true } : x)).map((x) => ({
    nombre: 'Plan ' + texto(x.nombre), elegido: !!x.elegido, incluye: x.incluye.map(texto),
    valor: pesos(calcular({ servicios: d.servicios, plan: x, iva: d.iva }).mensual.total),
  }));
  const pago = c.contraEntrega && c.alInicio
    ? 'Forma de pago: ' + c.pctInicio + '% al aceptar la cotización (' + pesos(c.alInicio) + ') y ' + (100 - c.pctInicio) + '% contra entrega (' + pesos(c.contraEntrega) + ').'
    : 'Forma de pago: 100% ' + (c.alInicio ? 'al aceptar la cotización.' : 'contra entrega.');
  return {
    monto: c.inicial.total,
    pendientes: d.servicios.concat(d.plan || []).filter((s) => s.pendiente && (propuesta.sinAprobar || []).includes(s.id)).length,
    contenido: {
      fecha, vence,
      servicio: frase(d.objetivo) || 'Solución a la medida, compuesta por los servicios que se detallan a continuación.',
      etapas: cronograma(d).fases.filter((f) => f.hasta).map((f) => f.nombre + ': ' + semanas(f) + '.'),
      servicios: d.servicios.map((s) => ({ nombre: texto(s.nombre), resumen: frase(s.resumen), incluye: alcance(s).incluye.map(texto), fuera: alcance(s).fuera.map(texto), aparte: frase(s.aparte) })),
      detalle, total: pesos(c.inicial.total), plan, planes: planes.length > 1 ? planes : [],
      condiciones: [
        c.inicial.iva ? 'Valores en pesos chilenos. El total incluye IVA.' : 'Valores en pesos chilenos. Se emite boleta de honorarios.',
        pago,
        'Plazo estimado de entrega: ' + dias(c.dias, true) + ' desde el pago inicial y la entrega de la información necesaria.',
        'Validez de la cotización: 15 días, hasta el ' + vence + '.',
        'Los servicios de terceros (licencias, dominio, mensajería, publicidad) se pagan aparte, salvo que se indique.',
      ],
    },
  };
}

module.exports = { MONTO_MINIMO, contenidoPropuesta, texto, pesos };
