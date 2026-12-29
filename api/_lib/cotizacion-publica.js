// Lo que la página de la cotización (cotizacion/) puede mostrar al cliente.
// La usan api/cotizacion.js (la enviada) y api/documento.js (el borrador de la vista previa), para que se vean igual.

const IMPIDE = {
  vencida: 'Esta cotización venció. Envíanos una consulta y te mandamos una actualizada.',
  reemplazada: 'Esta cotización fue reemplazada por una más reciente. Revisa el último correo que te enviamos.',
  anulada: 'Esta cotización fue anulada. Escríbenos si tienes dudas.',
  version: 'La cotización que estabas viendo no coincide con la enviada. Recarga la página.',
};

// Lo que declara quien acepta. Se guarda tal cual junto a la aceptación.
function declaracion(c) {
  return 'Leí la cotización N° ' + c.numero + ' por ' + c.contenido.total +
    (c.contenido.plan ? ' y ' + c.contenido.plan.nombre + ' por ' + c.contenido.plan.valor + ' al mes' : '') + ', acepto sus condiciones y tengo autorización para aceptarla' +
    (c.contenido.empresa ? ' en nombre de ' + c.contenido.empresa : '') + '.';
}
// x: fila de cotizaciones_estado, o { numero, contenido, estado } si todavía es un borrador.
function publica(x) {
  return {
    numero: x.numero, huella: x.huella, estado: x.estado, contenido: x.contenido, declaracion: declaracion(x),
    aviso: IMPIDE[x.estado] || null, aceptada_at: x.aceptada_at, aceptada_por: x.aceptada_por,
  };
}

module.exports = { IMPIDE, declaracion, publica };
