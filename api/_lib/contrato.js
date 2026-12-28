// Contrato de servicios armado desde una propuesta del cotizador.
// BORRADOR: un abogado debe revisarlo antes de usarlo con un cliente.
// Los montos, fechas y servicios salen siempre de la propuesta y no se editan aquí: las cláusulas
// se remiten a ellos. Los datos de las partes y las cláusulas se pueden cambiar por cliente
// (propuestas.contrato = { datos, clausulas }; sin clausulas se usan las de este archivo).
const { calcular } = require('../../panel/cotizador-calculo.js');
const { contenidoPropuesta, texto, pesos } = require('./propuesta');

const CAMPOS = ['fecha', 'razon_social', 'rut', 'representante', 'ci', 'domicilio', 'comuna'];
const MAX_CLAUSULAS = 60;
const ORDINALES = ['Primera', 'Segunda', 'Tercera', 'Cuarta', 'Quinta', 'Sexta', 'Séptima', 'Octava', 'Novena', 'Décima', 'Undécima', 'Duodécima', 'Decimotercera', 'Decimocuarta', 'Decimoquinta', 'Decimosexta', 'Decimoséptima', 'Decimoctava', 'Decimonovena', 'Vigésima'];
const ordinal = (i) => ORDINALES[i] || 'Cláusula ' + (i + 1);
const fechaLarga = (ymd) => new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ymd + 'T12:00:00Z'));
const parrafos = (t) => String(t || '').split(/\n+/).map(texto).filter(Boolean);

function clausulasBase(conPlan) {
  return [
    ['Objeto', 'La Empresa encarga a Hito Zero, que acepta, la prestación de los servicios descritos en la sección “Servicios contratados”, en las condiciones de este contrato.'],
    ['Alcance y cambios', 'El precio cubre solo lo indicado en “Servicios contratados”. Todo servicio, función o cambio que no esté ahí se cotiza por separado y se realiza una vez aceptado por escrito, lo que incluye el correo electrónico. Un cambio aceptado puede modificar los plazos.'],
    ['Precio y forma de pago', 'La Empresa pagará los montos indicados en “Condiciones comerciales”, en las oportunidades que ahí se señalan. Cada pago se respalda con el documento tributario que corresponda y se realiza dentro de los cinco días hábiles siguientes a su emisión. Si un pago se atrasa más de diez días corridos, Hito Zero podrá suspender los servicios, previo aviso por correo electrónico, hasta que se regularice.'],
    ['Plazos', 'El plazo de entrega se cuenta en días hábiles desde que se cumplan ambas condiciones: el pago inicial y la entrega de la información y los accesos necesarios. Las fechas indicadas son estimadas. Los atrasos en la información, las aprobaciones o los servicios de terceros extienden el plazo por el mismo tiempo.'],
    ['Obligaciones de la Empresa', 'La Empresa designará a una persona responsable del proyecto, entregará información veraz y que tenga derecho a usar, facilitará los accesos necesarios y responderá las consultas y solicitudes de aprobación en un plazo de cinco días hábiles.'],
    ['Entrega y recepción', 'Terminado el trabajo, Hito Zero lo pondrá a disposición de la Empresa y le informará por correo electrónico. La Empresa tendrá cinco días hábiles para probarlo e informar por escrito lo que no corresponda a lo contratado, que Hito Zero corregirá sin costo. Si no hay observaciones en ese plazo, el trabajo se entiende recibido conforme.'],
    ['Garantía', 'Durante los treinta días corridos siguientes a la entrega, Hito Zero corregirá sin costo las fallas de lo que construyó. La garantía no cubre cambios de alcance, uso indebido, modificaciones hechas por terceros ni fallas de servicios de terceros.'],
    conPlan && ['Plan mensual', 'El plan comienza en la fecha y por el valor indicados en “Condiciones comerciales”, y se paga por mes anticipado. Cumplida la permanencia mínima, continúa mes a mes, y cualquiera de las Partes puede terminarlo con treinta días corridos de aviso por correo electrónico. Las horas y cantidades incluidas en el plan que no se usen en el mes no se acumulan. Si la Empresa termina el plan antes de cumplir la permanencia mínima, sin incumplimiento de Hito Zero, pagará las mensualidades que falten para completarla.'],
    ['Servicios de terceros', 'Los servicios de terceros, como licencias, dominio, mensajería y publicidad, los paga la Empresa, salvo que “Servicios contratados” indique lo contrario. Hito Zero no responde por las interrupciones, los cambios de precio o las decisiones de esos proveedores, incluida la suspensión de cuentas.'],
    ['Propiedad', 'Los datos, marcas y contenidos de la Empresa son y seguirán siendo de ella. Las páginas web, piezas gráficas, dominios y perfiles creados para la Empresa le pertenecen una vez pagados. El sistema, su código y sus componentes reutilizables pertenecen a Hito Zero, que autoriza a la Empresa a usarlos para su propia operación ' + (conPlan ? 'mientras esté vigente el plan mensual' : 'en las condiciones de alojamiento que las Partes acuerden por escrito') + ', sin derecho a venderlos ni cederlos.'],
    ['Confidencialidad', 'Cada Parte mantendrá en reserva la información no pública de la otra que conozca con ocasión de este contrato y la usará solo para cumplirlo. Esta obligación dura tres años desde el término del contrato. Si las Partes firmaron un acuerdo de confidencialidad, ese acuerdo se aplica en lo que sea más exigente.'],
    ['Datos personales', 'La Empresa es responsable de los datos personales de sus clientes y contactos, y declara que puede tratarlos. Hito Zero los tratará por encargo de la Empresa, solo para prestar los servicios, con medidas de seguridad razonables y conforme a la legislación chilena vigente. Hito Zero informará a la Empresa, sin demora, cualquier acceso no autorizado del que tome conocimiento.'],
    ['Inteligencia artificial', 'Los servicios pueden usar herramientas de inteligencia artificial, que pueden cometer errores. La Empresa revisará los contenidos y las respuestas relevantes antes de tomar decisiones basadas en ellos. Los asistentes virtuales se presentarán como tales ante las personas que los usen.'],
    ['Responsabilidad', 'Hito Zero no garantiza resultados comerciales, como un número de ventas, clientes o seguidores. Salvo dolo o culpa grave, la responsabilidad total de Hito Zero se limita a lo efectivamente pagado por la Empresa en los doce meses anteriores al hecho que la origine.'],
    ['Término', 'Cualquiera de las Partes podrá terminar este contrato si la otra incumple una obligación esencial y no la corrige dentro de los quince días corridos siguientes al aviso escrito. La Empresa pagará lo realizado hasta la fecha de término. Hito Zero entregará a la Empresa una copia de sus datos en un formato de uso común dentro de los treinta días corridos siguientes, y luego los eliminará de sus sistemas, salvo los que deba conservar por ley.'],
    ['Independencia', 'Este contrato es de prestación de servicios. No genera relación laboral, sociedad ni mandato entre las Partes, y Hito Zero organiza su trabajo con autonomía.'],
    ['Comunicaciones', 'Los avisos se envían a los correos electrónicos indicados en este contrato y se entienden recibidos el día hábil siguiente a su envío.'],
    ['Ley aplicable y domicilio', 'Este contrato se rige por las leyes de la República de Chile. Las Partes fijan domicilio en la comuna de Osorno y se someten a sus tribunales ordinarios de justicia.'],
    ['Firma', 'Las Partes podrán firmar este contrato a mano o mediante firma electrónica, conforme a la Ley N° 19.799, y en ejemplares separados que forman un solo instrumento.'],
  ].filter(Boolean).map(([titulo, t]) => ({ titulo, texto: t }));
}

// Revisa lo guardado desde el panel. Lanza un Error con un mensaje para mostrar.
function leerContrato(guardado) {
  const g = guardado || {}, datos = {};
  CAMPOS.forEach((k) => { datos[k] = texto((g.datos || {})[k]).slice(0, 200); });
  if (datos.fecha && (!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha) || isNaN(new Date(datos.fecha + 'T12:00:00Z')))) throw new Error('La fecha del contrato no es válida.');
  let clausulas = null;
  if (Array.isArray(g.clausulas)) {
    clausulas = g.clausulas.map((c) => ({ titulo: texto(c && c.titulo).slice(0, 120), texto: parrafos(c && c.texto).join('\n').slice(0, 6000) })).filter((c) => c.titulo || c.texto);
    if (!clausulas.length) throw new Error('El contrato no tiene cláusulas.');
    if (clausulas.length > MAX_CLAUSULAS) throw new Error('El contrato tiene demasiadas cláusulas.');
  }
  return { datos, clausulas };
}

// Todo lo que necesita el PDF y el editor del panel. hoy: AAAA-MM-DD.
function armarContrato(propuesta, lead, hoy) {
  const d = propuesta.datos, c = calcular(d);
  const { contenido, monto, pendientes } = contenidoPropuesta(propuesta, {});
  const { datos, clausulas } = leerContrato(propuesta.contrato);
  const base = clausulasBase(!!contenido.plan);
  if (!datos.fecha) datos.fecha = hoy;
  if (!datos.razon_social) datos.razon_social = texto(lead.empresa);
  if (!datos.representante) datos.representante = texto(lead.nombre);
  const condiciones = [['Pago inicial, una vez', contenido.total]];
  if (c.alInicio) condiciones.push(['Al firmar (' + c.pctInicio + '%)', pesos(c.alInicio)]);
  if (c.contraEntrega) condiciones.push(['Contra entrega (' + (100 - c.pctInicio) + '%)', pesos(c.contraEntrega)]);
  if (d.inicio) condiciones.push(['Inicio estimado', fechaLarga(d.inicio)]);
  condiciones.push(['Plazo de entrega', c.dias + (c.dias === 1 ? ' día hábil' : ' días hábiles')]);
  if (c.entrega) condiciones.push(['Entrega estimada', fechaLarga(c.entrega)]);
  if (contenido.plan) {
    condiciones.push([contenido.plan.nombre + ', cada mes', contenido.plan.valor]);
    condiciones.push(['Comienzo del pago mensual', d.dias_plan + (d.dias_plan === 1 ? ' día' : ' días') + ' después de la entrega']);
    if (d.meses) condiciones.push(['Permanencia mínima', d.meses + (d.meses === 1 ? ' mes' : ' meses')]);
  }
  condiciones.push(['Impuestos', c.inicial.iva ? 'Los valores incluyen IVA' : 'Boleta de honorarios']);
  return {
    datos, clausulas: clausulas || base, base, editado: !!clausulas, condiciones, monto, pendientes,
    servicios: contenido.servicios, etapas: contenido.etapas, plan: contenido.plan,
    fecha: fechaLarga(datos.fecha), correo: lead.correo || '',
  };
}

module.exports = { armarContrato, ordinal };
