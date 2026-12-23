// El equipo de Marketing: 8 métodos expertos que revisan cada pieza, y la gerencia que elige lo más importante.
// Son reglas que corren en el panel, sin IA ni costo. Lo que Claude sugiere por escrito va en el desarrollo de la
// pieza, bajo el título "## Sugerencias del equipo", con una línea por experto: "- **Contenido:** Acortar la portada."
// REGLAS es lo único propio de cada empresa: al instalarlo en otro sistema se cambia solo ese bloque.
(function (raiz) {
  'use strict';

  var REGLAS = {
    enlace: 'hitozero.cl/agenda',
    dominio: 'hitozero.cl',
    llamado: 'enlace de nuestro perfil',
    portadaPalabras: 8,
    hashtags: 5,
    diasAviso: 3,
    mezcla: { 'Educar': 40, 'Dolor y diagnóstico': 30, 'Cómo trabajamos': 20, 'Confianza': 10 }
  };

  var EXPERTOS = [
    { nombre: 'Estrategia', hace: 'Decide qué temas van, en qué orden y para qué público.', revisa: ['Que haya equilibrio entre los temas, según el plan.', 'Que no pasen 7 días sin una publicación programada.'] },
    { nombre: 'Contenido', hace: 'Decide el gancho, el texto y la invitación final.', revisa: ['Que la portada tenga 8 palabras o menos.', 'Que haya una sola invitación principal.', 'Que el texto quepa en Instagram y no abuse de los hashtags.'] },
    { nombre: 'Diseño', hace: 'Decide el estilo, la portada y que todo se lea en el celular.', revisa: ['Que la pieza tenga su diseño listo.', 'Que ninguna imagen lleve un botón falso: en Instagram no se puede tocar. Se escribe “Toca el enlace de nuestro perfil”.'] },
    { nombre: 'Video', hace: 'Decide el guion, los primeros 3 segundos y el ritmo.', revisa: ['Que el reel tenga un video y una portada.'] },
    { nombre: 'Comunidad', hace: 'Decide cómo se responde y cómo se suman seguidores.', revisa: ['Que esté escrita la respuesta cuando la pieza pide enviar una palabra.'] },
    { nombre: 'Anuncios', hace: 'Decide si conviene pagar, cuánto y en qué pieza.', revisa: ['Por ahora no revisa: el presupuesto es $0 y nada se paga desde el panel.'] },
    { nombre: 'Análisis', hace: 'Decide qué se mide y qué se repite o se corta.', revisa: ['Que se indique el enlace del perfil: una dirección escrita en el texto no se puede tocar.'] },
    { nombre: 'Marca y cumplimiento', hace: 'Decide si algo se puede decir. Puede pedir que una pieza no salga.', revisa: ['Que los sorteos tengan bases y las haya visto un abogado.', 'Que no se premie por comentar o seguir, porque Meta lo prohíbe.', 'Que siempre diga “diagnóstico gratuito”: es para todos. La consultoría gratuita es solo para quien gana el sorteo.'] }
  ];

  var TITULO = /^##\s+Sugerencias del equipo\s*$/i;
  var CAMBIO = /^##\s+Cambio listo\s*$/i;
  // Separa del desarrollo lo que escribe el equipo: las sugerencias y el aviso de un cambio ya hecho.
  // El aviso lo deja Claude bajo "## Cambio listo", con las líneas "- **Pediste:** …", "- **Cambiamos:** …" y
  // "- **Antes:** 7 /ruta/7.jpg, 8 /ruta/8.jpg" (número de lámina y archivo anterior).
  function separar(desarrollo) {
    var dentro = '', resto = [], notas = [], cambio = null;
    String(desarrollo || '').split('\n').forEach(function (l) {
      if (/^#{1,6}\s/.test(l)) { dentro = TITULO.test(l.trim()) ? 'notas' : CAMBIO.test(l.trim()) ? 'cambio' : ''; if (dentro === 'cambio') cambio = { pediste: '', cambiamos: '', antes: [] }; }
      if (!dentro) { resto.push(l); return; }
      var m = l.match(/^\s*[-*]\s+\*\*(.+?):?\*\*:?\s*(.+)$/);
      if (!m) return;
      if (dentro === 'cambio') {
        var k = m[1].trim().toLowerCase();
        if (k === 'antes') m[2].split(',').forEach(function (x) { var a = x.trim().match(/^(\d+)\s+((?:\/(?!\/)|https:\/\/)\S+)$/); if (a) cambio.antes.push({ n: +a[1], url: a[2] }); });
        else if (k === 'pediste' || k === 'cambiamos') cambio[k] = m[2].trim();
      } else notas.push({ experto: m[1].trim(), nota: m[2].trim(), peso: 50, regla: 'sugerencia' });
    });
    return { resto: resto.join('\n').trim(), notas: notas, cambio: cambio };
  }
  // El desarrollo sin el aviso de cambio: se usa al aceptar la pieza.
  function sinCambio(desarrollo) {
    var dentro = false;
    return String(desarrollo || '').split('\n').filter(function (l) { if (/^#{1,6}\s/.test(l)) dentro = CAMBIO.test(l.trim()); return !dentro; }).join('\n').trim();
  }

  var ACCIONES = [[/s[ií]guenos/i, 'seguir'], [/escr[ií]benos/i, 'escribir'], [/en los comentarios/i, 'comentar'], [/env[ií]aselo|comp[aá]rtelo/i, 'compartir'], [/gu[aá]rda(lo| esta)/i, 'guardar']];
  function esPublicable(p) { return ['publicacion', 'reel', 'historia'].indexOf(p.tipo) >= 0; }
  function pendiente(p) { return esPublicable(p) && (p.estado === 'borrador' || p.estado === 'aprobada'); }
  function momento(p) { return p.fecha ? p.fecha + ' ' + (p.hora || '09:00').slice(0, 5) : ''; }
  function sumarDias(fecha, n) { var d = new Date(fecha.slice(0, 10) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  // Observaciones de una pieza. "ahora" es la hora de Chile como texto: "2026-12-28 09:00".
  function revisar(p, ahora) {
    if (!pendiente(p)) return [];
    var o = [], sep = separar(p.desarrollo), texto = p.texto || '', medios = p.medios || [];
    function nota(regla, experto, peso, t) { o.push({ regla: regla, experto: experto, peso: peso, nota: t }); }

    if (p.ig_estado === 'error') nota('error', 'Gerencia', 100, 'No se publicó: ' + p.ig_error);
    else if (p.estado === 'borrador' && p.comentario) nota('pedido', 'Gerencia', 82, 'Pediste un cambio que aún no está hecho. Avísale a Claude en el chat del proyecto.');
    else if (p.estado === 'borrador' && sep.cambio) nota('listo', 'Gerencia', p.fecha && p.fecha <= sumarDias(ahora, REGLAS.diasAviso) ? 84 : 48, 'El cambio que pediste está listo. Revísalo y acéptalo.');
    else if (p.estado === 'borrador' && p.fecha && momento(p) <= ahora) nota('vencida', 'Gerencia', 90, 'Su hora ya pasó y no estaba aprobada. Cámbiale la fecha o descártala.');
    else if (p.estado === 'borrador' && p.fecha && p.fecha <= sumarDias(ahora, REGLAS.diasAviso)) nota('proxima', 'Gerencia', 80, 'Sale pronto y falta tu aprobación.');

    if (!medios.length) nota('diseno', 'Diseño', 70, p.tipo === 'reel' ? 'Falta el video.' : 'Falta el diseño.');
    else if (p.tipo === 'reel' && !p.portada) nota('portada', 'Video', 30, 'Falta la portada del reel.');

    var portada = sep.resto.match(/## Lámina 1\s*\n\*\*(.+?)\*\*/);
    var palabras = portada ? portada[1].trim().split(/\s+/).length : 0;
    if (palabras > REGLAS.portadaPalabras) nota('palabras', 'Contenido', 40, 'La portada tiene ' + palabras + ' palabras. Conviene usar ' + REGLAS.portadaPalabras + ' o menos.');
    if (texto.length > 2200) nota('largo', 'Contenido', 75, 'El texto pasa de los 2.200 caracteres que permite Instagram.');
    var tags = (texto.match(/#[\wáéíóúñ]+/gi) || []).length;
    if (tags > REGLAS.hashtags) nota('hashtags', 'Contenido', 20, 'Tiene ' + tags + ' hashtags. Conviene usar ' + REGLAS.hashtags + ' o menos.');
    var pide = ACCIONES.filter(function (a) { return a[0].test(texto); }).map(function (a) { return a[1]; });
    if (pide.length > 1) nota('invitaciones', 'Contenido', 25, 'Pide ' + pide.length + ' cosas: ' + pide.slice(0, -1).join(', ') + ' y ' + pide[pide.length - 1] + '. Conviene destacar una.');

    var clave = texto.match(/[Ee]scr[ií]benos (?:la palabra )?([A-ZÁÉÍÓÚÑ]{4,})/);
    if (clave && !new RegExp('escriba ' + clave[1]).test(sep.resto)) nota('respuesta', 'Comunidad', 65, 'Pide escribir ' + clave[1] + ', pero no hay una respuesta preparada.');

    if (/sorte(o|amos)|\bgana una\b|regalamos/i.test(texto)) {
      if (/para participar[^.]*comentarios/i.test(texto)) nota('premio', 'Marca y cumplimiento', 58, 'Se participa comentando. Meta prohíbe premiar interacciones: es más seguro pedir un mensaje directo.');
      if (/abogado/i.test(sep.resto)) nota('bases', 'Marca y cumplimiento', 60, 'Las bases del sorteo no tienen revisión de un abogado.');
      else if (!/\bbases\b/i.test(texto)) nota('bases', 'Marca y cumplimiento', 60, 'El sorteo no informa sus bases.');
    }
    // En Instagram ni los botones dibujados ni las direcciones escritas se pueden tocar: solo sirve el enlace del perfil.
    var todo = [p.titulo || '', texto, sep.resto].join('\n'), llama = todo.indexOf(REGLAS.llamado) >= 0;
    if (/\bbot[oó]n\b/i.test(sep.resto) || (/\bagenda (tu|el tuyo|en|aqu[ií])\b/i.test(texto) && !llama)) nota('boton', 'Diseño', 55, 'Invita a agendar con algo que no se puede tocar. Escribe “Toca el ' + REGLAS.llamado + '”.');
    else if (texto.indexOf(REGLAS.dominio) >= 0 && !llama) nota('enlace', 'Análisis', 35, 'La dirección del texto no se puede tocar en Instagram. Agrega “Toca el ' + REGLAS.llamado + '”.');
    if (/consultor[ií]a (gratis|gratuita)/i.test(todo) && !/sorte(o|amos)|\bgana(dora?)?\b/i.test(todo)) nota('gratis', 'Marca y cumplimiento', 62, 'Ofrece una consultoría gratuita a cualquiera. Lo gratuito para todos es el diagnóstico; la consultoría se sortea.');
    else if (/(agenda|pide|solicita|reserva) (tu|un|el) diagn[oó]stico(?! grat)/i.test(todo)) nota('gratis', 'Marca y cumplimiento', 62, 'Invita al diagnóstico sin decir que es gratuito.');
    return o.concat(sep.notas).sort(function (a, b) { return b.peso - a.peso; });
  }

  // Lo que se ve al mirar todas las piezas juntas.
  function revisarPlan(piezas, ahora, automatica) {
    var o = [], hoy = ahora.slice(0, 10);
    if (!automatica && piezas.some(function (p) { return p.estado === 'aprobada' && esPublicable(p) && momento(p) > ahora; }))
      o.push({ regla: 'apagada', experto: 'Gerencia', peso: 92, nota: 'La publicación automática está apagada: lo aprobado no saldrá solo.' });
    var programada = piezas.some(function (p) { return pendiente(p) && momento(p) > ahora && p.fecha <= sumarDias(hoy, 7); });
    if (!programada) o.push({ regla: 'vacio', experto: 'Estrategia', peso: 85, nota: 'No hay nada programado para los próximos 7 días.' });
    // El equilibrio se mide en lo que está por salir y tiene uno de los temas del plan. Las historias no cuentan.
    var delPlan = piezas.filter(function (p) { return pendiente(p) && p.tipo !== 'historia' && REGLAS.mezcla[p.pilar]; });
    if (delPlan.length >= 5) {
      var peor = null;
      Object.keys(REGLAS.mezcla).forEach(function (tema) {
        var real = Math.round(delPlan.filter(function (p) { return p.pilar === tema; }).length / delPlan.length * 100);
        var falta = REGLAS.mezcla[tema] - real;
        if (falta >= 15 && (!peor || falta > peor.falta)) peor = { tema: tema, real: real, falta: falta };
      });
      if (peor) o.push({ regla: 'mezcla', experto: 'Estrategia', peso: 45, nota: 'Falta contenido de “' + peor.tema + '”: es el ' + peor.real + '% de lo que viene y el plan pide ' + REGLAS.mezcla[peor.tema] + '%.' });
    }
    return o;
  }

  var TITULOS = { error: 'Una pieza no se publicó', vencida: 'Una pieza quedó sin salir', pedido: 'Hay cambios pedidos', listo: 'Hay cambios listos para revisar', proxima: 'Aprueba lo que está por salir', diseno: 'Falta un diseño', palabras: 'Acorta una portada', largo: 'Acorta un texto', respuesta: 'Prepara una respuesta', premio: 'Cambia cómo se participa', bases: 'Revisa las bases del sorteo', enlace: 'Corrige el enlace para agendar', boton: 'Corrige un llamado que no se puede tocar', gratis: 'Aclara qué es gratuito', apagada: 'Enciende la publicación automática', vacio: 'Programa la próxima publicación', mezcla: 'Equilibra los temas' };
  // La gerencia: agrupa lo que se repite y deja un máximo de 3 prioridades, de la más urgente a la menos.
  function prioridades(piezas, ahora, automatica) {
    var grupos = {};
    revisarPlan(piezas, ahora, automatica).forEach(function (n) { grupos[n.regla] = { regla: n.regla, experto: n.experto, peso: n.peso, titulo: TITULOS[n.regla], nota: n.nota, piezas: [] }; });
    piezas.slice().sort(function (a, b) { return momento(a) < momento(b) ? -1 : 1; }).forEach(function (p) {
      revisar(p, ahora).forEach(function (n) {
        if (!TITULOS[n.regla]) return; // el resto se ve dentro de cada pieza
        var g = grupos[n.regla] = grupos[n.regla] || { regla: n.regla, experto: n.experto, peso: n.peso, titulo: TITULOS[n.regla], nota: n.nota, piezas: [] };
        g.piezas.push(p);
      });
    });
    return Object.keys(grupos).map(function (k) { return grupos[k]; }).sort(function (a, b) { return b.peso - a.peso; }).slice(0, 3);
  }

  var api = { EXPERTOS: EXPERTOS, REGLAS: REGLAS, separar: separar, sinCambio: sinCambio, revisar: revisar, revisarPlan: revisarPlan, prioridades: prioridades };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.EquipoMarketing = api;
})(this);
