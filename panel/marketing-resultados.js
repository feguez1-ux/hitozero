// Resultados reales del plan de marketing. Lo usan Marketing (pestaña Plan) y el Resumen del negocio.
// Solo muestra datos registrados: seguidores que informa Instagram (marketing_seguidores), invitaciones
// confirmadas, visitas a la web y conversaciones de WhatsApp. Si falta un dato, lo dice; no estima.
(function (raiz) {
  'use strict';

  var TZ = 'America/Santiago';
  var fmtDia = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'long' });
  var fmtSemana = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  var fmtHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  var fmtNum = new Intl.NumberFormat('es-CL');

  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (hijos || []).forEach(function (h) { if (h != null) n.appendChild(typeof h === 'string' ? document.createTextNode(h) : h); });
    return n;
  }
  // Las fechas son días de Chile como texto (YYYY-MM-DD).
  function ymd(f) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(f || new Date()); }
  function utc(f) { return new Date(f + 'T00:00:00Z'); }
  function sumar(f, n) { var d = utc(f); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function entre(a, b) { return Math.round((utc(b) - utc(a)) / 86400000); }
  function dia(f) { return fmtDia.format(utc(f)); }
  function signo(n) { return (n > 0 ? '+' : '') + fmtNum.format(n); }

  // Cuánto creció la cuenta. "lecturas" va de la más antigua a la más nueva.
  function calcular(lecturas, config, metas, hoy) {
    var ultima = lecturas[lecturas.length - 1] || null;
    var partida = config.seguidores_inicio, inicio = config.plan_inicio;
    var r = { inicio: inicio, partida: partida, ultima: ultima, actual: ultima ? ultima.seguidores : partida, hoy: null, desde: null, total: null, meta: null };
    if (ultima && partida != null) r.total = ultima.seguidores - partida;
    if (ultima && ultima.fecha === hoy) {
      var previa = lecturas[lecturas.length - 2] || (partida != null && inicio <= hoy ? { fecha: inicio, seguidores: partida } : null);
      if (previa) { r.hoy = ultima.seguidores - previa.seguidores; r.desde = previa.fecha; }
    }
    var orden = metas.slice().sort(function (a, b) { return a.fecha < b.fecha ? -1 : 1; });
    var i = orden.findIndex(function (m) { return r.actual == null || r.actual < m.meta; });
    if (i < 0) r.cumplidas = orden.length > 0;
    else {
      var m = orden[i], dias = entre(hoy, m.fecha), falta = m.meta - (r.actual || 0);
      r.meta = { fecha: m.fecha, meta: m.meta, falta: falta, dias: dias, avance: Math.max(0, Math.min(100, Math.round((r.actual || 0) / m.meta * 100))), porDia: dias > 0 ? falta / dias : null };
    }
    return r;
  }

  // Lee lo guardado. "plan" es PLAN_MARKETING.
  async function cargar(db, plan) {
    var c = await db.from('marketing_config').select('*').eq('id', 1).maybeSingle();
    if (c.error) throw c.error;
    var config = c.data || {};
    if (!config.plan_inicio) config.plan_inicio = plan.inicio;
    var desde = new Date(config.plan_inicio + 'T00:00:00-03:00').toISOString();
    var rs = await Promise.all([
      db.from('marketing_seguidores').select('*').order('fecha', { ascending: false }).limit(120),
      db.from('marketing_contactos').select('id', { count: 'exact', head: true }).not('enviado_at', 'is', null),
      db.from('eventos_web').select('id', { count: 'exact', head: true }).eq('tipo', 'visita').gte('created_at', desde).or('utm_source.ilike.*instagram*,utm_source.eq.ig,referencia.ilike.*instagram.com*'),
      db.from('whatsapp_conversacion').select('lead_id').eq('direccion', 'entrante').gte('created_at', desde).ilike('texto', '%' + plan.fraseInstagram + '%').limit(1000)
    ]);
    var falla = rs.filter(function (r) { return r.error; })[0];
    if (falla) throw falla.error;
    var personas = {};
    rs[3].data.forEach(function (x) { personas[x.lead_id] = true; });
    return { config: config, lecturas: rs[0].data.reverse(), invitados: rs[1].count, visitas: rs[2].count, conversaciones: Object.keys(personas).length };
  }

  // Pide una lectura nueva a Instagram y la suma a los datos. Devuelve el motivo si no se pudo.
  async function leerAhora(token, datos) {
    try {
      var j = await (await fetch('/api/seguidores', { headers: { Authorization: 'Bearer ' + token } })).json();
      if (!j.ok) return j.error || 'Instagram no entregó el dato.';
      datos.lecturas = datos.lecturas.filter(function (l) { return l.fecha !== j.fecha; }).concat({ fecha: j.fecha, seguidores: j.seguidores, publicaciones: j.publicaciones, leido_at: j.leido_at });
      return '';
    } catch (e) { return 'No se pudo consultar Instagram ahora.'; }
  }

  function metasDe(datos, plan) { return datos.config.metas_seguidores || plan.metas; }

  function cifra(valor, texto, clase) { return el('div', { class: 'pr-cifra' + (clase ? ' ' + clase : '') }, [el('strong', { text: valor }), el('span', { text: texto })]); }

  // Tablero de seguidores de la pestaña Plan. opciones: { motivo, leyendo }.
  function pintar(cont, datos, plan, opciones) {
    var o = opciones || {}, hoy = ymd(), r = calcular(datos.lecturas, datos.config, metasDe(datos, plan), hoy);
    cont.textContent = '';
    var confirmada = !!datos.config.metas_seguidores;
    var alDia = r.ultima && r.ultima.fecha === hoy;

    cont.appendChild(el('div', { class: 'pr-cifras' }, [
      cifra(r.actual == null ? 'Sin dato' : fmtNum.format(r.actual), 'seguidores en Instagram', 'pr-principal'),
      cifra(r.hoy == null ? 'Sin dato' : signo(r.hoy), r.hoy == null || r.desde === sumar(hoy, -1) || r.desde === hoy ? 'hoy' : 'desde el ' + dia(r.desde), r.hoy > 0 ? 'sube' : ''),
      cifra(r.total == null ? 'Sin dato' : signo(r.total), r.partida == null ? 'desde el inicio' : 'desde el ' + dia(r.inicio) + ', cuando tenías ' + r.partida, r.total > 0 ? 'sube' : '')
    ]));

    if (r.meta) {
      var m = r.meta;
      cont.appendChild(el('div', { class: 'pr-meta' }, [
        el('p', null, [el('strong', { text: (confirmada ? 'Meta: ' : 'Meta propuesta: ') + m.meta + ' seguidores al ' + dia(m.fecha) + '.' }), ' Te faltan ' + m.falta + '.']),
        el('div', { class: 'pr-barra', role: 'progressbar', 'aria-label': 'Avance hacia la meta', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(m.avance) }, [el('span', { style: 'width:' + m.avance + '%' })]),
        el('p', { class: 'pr-nota', text: m.porDia == null ? 'La fecha ya pasó. Conviene ajustar la meta.' : m.porDia <= 1 ? 'Para llegar necesitas menos de 1 seguidor nuevo por día.' : 'Para llegar necesitas cerca de ' + Math.ceil(m.porDia) + ' seguidores nuevos por día.' })
      ]));
    } else if (r.cumplidas) cont.appendChild(el('p', { class: 'pr-meta', text: '¡Cumpliste todas tus metas de seguidores! Es momento de poner una nueva.' }));

    var estado = o.leyendo ? 'Consultando Instagram…'
      : alDia ? 'Dato de Instagram, leído hoy a las ' + fmtHora.format(new Date(r.ultima.leido_at)) + '.'
      : r.ultima ? 'Último dato de Instagram: ' + dia(r.ultima.fecha) + '.'
      : r.partida != null ? 'El ' + r.partida + ' es el número que informaste el ' + dia(r.inicio) + '. Aún no hay una lectura de Instagram.' : 'Aún no hay lecturas de Instagram.';
    cont.appendChild(el('p', { class: 'pr-nota' + (o.motivo ? ' falla' : ''), text: (o.motivo && !o.leyendo ? o.motivo + ' ' : '') + estado }));
  }

  // ---------- Tarjeta compacta del Resumen ----------
  var DIAS_GRAFICO = 14;
  function cerca(n) { return n < 1 ? 'menos de 1' : String(Math.round(n)); }

  // Seguidores nuevos por día en la última semana con lecturas. Null si aún no hay dos días.
  function ritmo(lecturas) {
    var ultima = lecturas[lecturas.length - 1];
    var previa = ultima && lecturas.filter(function (l) { return l.fecha < ultima.fecha && entre(l.fecha, ultima.fecha) <= 7; })[0];
    return previa ? (ultima.seguidores - previa.seguidores) / entre(previa.fecha, ultima.fecha) : null;
  }

  // Una frase simple: cómo va frente a la meta. Devuelve [título, explicación].
  function comoVa(r, porDia, hoy) {
    if (r.cumplidas) return ['¡Meta cumplida!', 'Ya pasaste todas tus metas. Es momento de poner una nueva.'];
    if (!r.meta) return ['', ''];
    if (r.meta.porDia == null) return ['La fecha de la meta ya pasó.', 'Conviene poner una nueva.'];
    if (porDia == null) return ['Estamos partiendo.', 'Desde mañana verás aquí a qué ritmo creces.'];
    if (porDia <= 0) return ['Esta semana no has crecido.', 'Para llegar necesitas cerca de ' + Math.ceil(r.meta.porDia) + ' por día.'];
    if (porDia < r.meta.porDia) return ['Vas más lento que la meta.', 'Creces ' + cerca(porDia) + ' por día y necesitas ' + Math.ceil(r.meta.porDia) + '.'];
    return ['Vas muy bien.', 'Creces unos ' + cerca(porDia) + ' por día. Si sigues así, llegas a ' + r.meta.meta + ' cerca del ' + dia(sumar(hoy, Math.ceil(r.meta.falta / porDia))) + '.'];
  }

  // Lo principal a la vista y lo secundario plegado. opciones: { motivo, leyendo }.
  function pintarCompacto(cont, datos, plan, opciones) {
    var o = opciones || {}, hoy = ymd(), r = calcular(datos.lecturas, datos.config, metasDe(datos, plan), hoy);
    var plegado = cont.querySelector('details'), abierto = !!(plegado && plegado.open);
    var alDia = r.ultima && r.ultima.fecha === hoy, frase = comoVa(r, ritmo(datos.lecturas), hoy);
    var desdeAyer = r.desde === sumar(hoy, -1) || r.desde === hoy;

    var principal = el('div', { class: 'pc-principal' }, [
      el('div', { class: 'pc-cifra' }, [
        el('strong', { text: r.actual == null ? 'Sin dato' : fmtNum.format(r.actual) }),
        el('span', null, [r.hoy == null ? null : el('b', { class: r.hoy > 0 ? 'sube' : '', text: (r.hoy === 0 ? 'Sin cambios' : signo(r.hoy)) + (desdeAyer ? ' hoy' : ' desde el ' + dia(r.desde)) }), 'seguidores en Instagram'])
      ]),
      frase[0] ? el('p', { class: 'pc-frase' }, [el('strong', { text: frase[0] }), ' ' + frase[1]]) : null,
      r.meta ? el('div', { class: 'pc-meta' }, [
        el('div', { class: 'pr-barra', role: 'progressbar', 'aria-label': 'Avance hacia la meta', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(r.meta.avance) }, [el('span', { style: 'width:' + r.meta.avance + '%' })]),
        el('p', { class: 'pc-pie' }, [el('span', { text: 'Te faltan ' + fmtNum.format(r.meta.falta) }), el('span', { text: (datos.config.metas_seguidores ? 'Meta: ' : 'Meta propuesta: ') + fmtNum.format(r.meta.meta) + ' al ' + dia(r.meta.fecha) })])
      ]) : null
    ]);

    var estado = alDia ? 'Último dato: hoy a las ' + fmtHora.format(new Date(r.ultima.leido_at)) + '.'
      : r.ultima ? 'Último dato de Instagram: ' + dia(r.ultima.fecha) + '.' : 'Aún no hay lecturas de Instagram.';
    var detalle = el('details', { class: 'pc-mas' }, [
      el('summary', { text: 'Ver invitaciones, visitas, WhatsApp y alcance' }),
      el('dl', null, [
        ['Personas que invitaste', datos.invitados], ['Visitas a tu web desde Instagram', datos.visitas],
        ['Conversaciones de WhatsApp desde Instagram', datos.conversaciones], ['Alcance: cuántas personas ven tus publicaciones', null, 'Falta un permiso de Instagram']
      ].map(function (x) { return el('div', null, [el('dt', { text: x[0] }), el('dd', { class: x[1] == null ? 'pc-falta' : '', text: x[1] == null ? x[2] || 'Sin dato' : fmtNum.format(x[1]) })]); })),
      el('p', { class: 'pr-nota', text: 'Cuenta desde el ' + dia(datos.config.plan_inicio) + '. ' + estado })
    ]);
    detalle.open = abierto;

    cont.textContent = '';
    cont.appendChild(el('div', { class: 'pc-cuerpo' }, [principal, grafico(datos.lecturas, r, hoy)]));
    // Si el dato no es de hoy, se avisa a la vista y no dentro del detalle.
    if (o.leyendo) cont.appendChild(el('p', { class: 'pr-nota', text: 'Consultando Instagram…' }));
    else if (o.motivo || !alDia) cont.appendChild(el('p', { class: 'pr-nota falla', text: [o.motivo, estado].filter(Boolean).join(' ') }));
    cont.appendChild(detalle);
  }

  // Una columna por día, desde cero. Al pasar por un día, tocarlo o usar las flechas, se lee su detalle arriba.
  // Los días sin lectura quedan vacíos.
  function grafico(lecturas, r, hoy) {
    if (lecturas.length < 2) return el('p', { class: 'pc-grafico pr-nota', text: 'Desde mañana verás aquí el avance día a día.' });
    var porDia = {}, serie = [], dias = Math.min(DIAS_GRAFICO, entre(lecturas[0].fecha, hoy) + 1), elegido;
    lecturas.forEach(function (l, i) {
      var previa = lecturas[i - 1] || (r.partida != null ? { seguidores: r.partida } : null);
      porDia[l.fecha] = { n: l.seguidores, cambio: previa ? l.seguidores - previa.seguidores : null, desde: previa && previa.fecha && previa.fecha !== sumar(l.fecha, -1) ? previa.fecha : '' };
    });
    for (var i = dias - 1; i >= 0; i--) serie.push(sumar(hoy, -i));
    var max = Math.max.apply(null, serie.map(function (f) { return porDia[f] ? porDia[f].n : 0; })) || 1;

    function partes(f) {
      var d = porDia[f], nombre = f === hoy ? 'Hoy' : fmtSemana.format(utc(f)).replace(/^./, function (c) { return c.toUpperCase(); });
      if (!d) return [nombre, 'sin lectura', ''];
      return [nombre, fmtNum.format(d.n) + ' seguidores', d.cambio == null ? '' : (d.cambio === 0 ? 'sin cambios' : signo(d.cambio) + (Math.abs(d.cambio) === 1 ? ' nuevo' : ' nuevos')) + (d.desde ? ' desde el ' + dia(d.desde) : '')];
    }
    var lectura = el('p', { class: 'pc-lectura' });
    function elegir(b) {
      if (elegido) { elegido.setAttribute('aria-pressed', 'false'); elegido.tabIndex = -1; }
      elegido = b;
      b.setAttribute('aria-pressed', 'true');
      b.tabIndex = 0;
      var t = partes(b.dataset.dia);
      lectura.textContent = '';
      lectura.append(el('strong', { text: t[0] + ': ' + t[1] }), t[2] ? ', ' + t[2] : '');
    }
    var botones = serie.map(function (f) {
      var d = porDia[f];
      var b = el('button', { type: 'button', 'data-dia': f, 'aria-pressed': 'false', tabindex: '-1', 'aria-label': partes(f).filter(Boolean).join(', ') }, [
        el('span', { class: 'pc-pista' }, [el('i', { style: 'height:' + (d ? Math.max(4, d.n / max * 100) : 0) + '%' })]),
        el('small', { text: f === hoy ? 'Hoy' : String(utc(f).getUTCDate()) })
      ]);
      ['click', 'focus', 'pointerenter'].forEach(function (e) { b.addEventListener(e, function () { elegir(b); }); });
      return b;
    });
    var barras = el('div', { class: 'pc-barras', role: 'group', 'aria-label': 'Seguidores por día' }, botones);
    barras.addEventListener('keydown', function (e) {
      var paso = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, otro = paso && botones[botones.indexOf(elegido) + paso];
      if (otro) { e.preventDefault(); otro.focus(); }
    });
    barras.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') elegir(botones[botones.length - 1]); });
    elegir(botones[botones.length - 1]);
    return el('div', { class: 'pc-grafico' }, [
      lectura, barras,
      el('p', { class: 'pc-pie' }, [el('span', { text: 'Toca un día para ver su detalle' }), r.total == null ? null : el('span', { text: signo(r.total) + ' desde el ' + dia(r.inicio) })])
    ]);
  }

  var api = { el: el, ymd: ymd, sumar: sumar, entre: entre, dia: dia, signo: signo, utc: utc, calcular: calcular, cargar: cargar, leerAhora: leerAhora, metasDe: metasDe, pintar: pintar, pintarCompacto: pintarCompacto };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.ResultadosMarketing = api;
})(this);
