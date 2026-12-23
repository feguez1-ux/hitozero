// Resultados reales del plan de marketing. Lo usan Marketing (pestaña Plan) y el Resumen del negocio.
// Solo muestra datos registrados: seguidores que informa Instagram (marketing_seguidores), invitaciones
// confirmadas, visitas a la web y conversaciones de WhatsApp. Si falta un dato, lo dice; no estima.
(function (raiz) {
  'use strict';

  var TZ = 'America/Santiago';
  var fmtDia = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'long' });
  var fmtCorto = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'short' });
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

  // Tablero de seguidores. opciones: { motivo, leyendo, detalle }.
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

    if (!o.detalle) return;
    cont.appendChild(el('h3', { text: 'Resultados desde el ' + dia(datos.config.plan_inicio) }));
    cont.appendChild(el('dl', { class: 'pr-embudo' }, [
      ['Personas que invitaste', datos.invitados], ['Seguidores nuevos', r.total == null ? null : r.total],
      ['Visitas a tu web desde Instagram', datos.visitas], ['Conversaciones de WhatsApp desde Instagram', datos.conversaciones]
    ].map(function (x) { return el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] == null ? 'Sin dato' : fmtNum.format(x[1]) })]); })));
    if (datos.lecturas.length > 1) cont.appendChild(grafico(datos.lecturas, hoy));
    else cont.appendChild(el('p', { class: 'pr-nota', text: 'Desde mañana verás aquí el avance día a día.' }));
    cont.appendChild(el('p', { class: 'pr-nota', text: 'El alcance (cuántas personas ven tus publicaciones) todavía no aparece: falta un permiso de Instagram.' }));
  }

  // Una columna por día, desde cero. Los días sin lectura quedan vacíos.
  function grafico(lecturas, hoy) {
    var porDia = {}, dias = Math.min(30, entre(lecturas[0].fecha, hoy) + 1), serie = [];
    lecturas.forEach(function (l) { porDia[l.fecha] = l.seguidores; });
    for (var i = dias - 1; i >= 0; i--) serie.push(sumar(hoy, -i));
    var max = Math.max.apply(null, serie.map(function (f) { return porDia[f] || 0; })) || 1;
    return el('figure', { class: 'pr-grafico', style: 'max-width:' + Math.max(260, dias * 38) + 'px' }, [
      el('figcaption', { text: 'Seguidores por día' }),
      el('div', { class: 'pr-columnas', role: 'list' }, serie.map(function (f) {
        var n = porDia[f], t = fmtCorto.format(utc(f)) + ': ' + (n == null ? 'sin lectura' : n + ' seguidores');
        return el('div', { role: 'listitem', title: t, 'aria-label': t }, [el('span', { style: 'height:' + (n ? Math.max(4, n / max * 100) : 0) + '%' })]);
      })),
      el('p', { class: 'pr-nota pr-ejes' }, [el('span', { text: fmtCorto.format(utc(serie[0])) }), el('span', { text: 'Máximo: ' + max }), el('span', { text: 'Hoy' })])
    ]);
  }

  var api = { el: el, ymd: ymd, sumar: sumar, entre: entre, dia: dia, signo: signo, utc: utc, calcular: calcular, cargar: cargar, leerAhora: leerAhora, metasDe: metasDe, pintar: pintar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.ResultadosMarketing = api;
})(this);
