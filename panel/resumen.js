// Resumen del negocio (hitozero.cl/panel/resumen.html) · Fase 8.
// Página aparte del panel: usa la misma sesión de Supabase (mismo origen) y el
// mismo control de acceso (RLS: solo administradores). Si no hay sesión, vuelve
// al ingreso del panel.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TZ = 'America/Santiago';
  var DIA = 86400000;

  var ESTADOS = [
    ['nuevo', 'Nuevo'], ['contactado', 'Contactado'], ['reunion_agendada', 'Reunión agendada'],
    ['diagnostico', 'Diagnóstico'], ['propuesta', 'Propuesta'], ['negociacion', 'Negociación'],
    ['ganado', 'Ganado'], ['perdido', 'Perdido']
  ];
  var ABIERTOS = ['nuevo', 'contactado', 'reunion_agendada', 'diagnostico', 'propuesta', 'negociacion'];
  var ORIGENES = {
    web: 'Web', whatsapp: 'WhatsApp', meta_lead_ads: 'Meta Lead Ads',
    instagram: 'Instagram', referido: 'Referido', contacto_directo: 'Contacto directo', otro: 'Otro'
  };
  var MODALIDADES = { mensual: 'Mensual', anual: 'Anual', por_uso: 'Por uso', gratis: 'Gratis' };
  var ESTADOS_SUS = { activa: 'Activa', prueba: 'En prueba', pausada: 'Pausada', cancelada: 'Cancelada' };
  var ESTADOS_CARGO = { pagado: 'Pagado', rechazado: 'Rechazado', reembolsado: 'Reembolsado' };

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true }
  });

  // ---------- Utilidades ----------
  var $ = function (id) { return document.getElementById(id); };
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
  function texto(id, t) { $(id).textContent = t; }
  function vaciar(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  var etiquetaEstado = function (v) {
    for (var i = 0; i < ESTADOS.length; i++) if (ESTADOS[i][0] === v) return ESTADOS[i][1];
    return v;
  };
  var fmtPesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
  var fmtUsd = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var fmtNum = new Intl.NumberFormat('es-CL');
  var fmtHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  var fmtDiaHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  var fmtFecha = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium' });
  var fmtFechaHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });
  function dinero(monto, moneda) {
    if (monto == null) return 'Por confirmar';
    return moneda === 'USD' ? fmtUsd.format(monto) : fmtPesos.format(monto);
  }
  function ymd(fecha) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(fecha); }
  function fechaSimple(s) {
    if (!s) return '—';
    var p = s.split('-');
    return fmtFecha.format(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12)));
  }
  function pct(a, b) { return b ? Math.round((a / b) * 100) + '%' : '—'; }
  function tarjeta(marca, u4) {
    if (!marca && !u4) return 'Sin tarjeta';
    return (marca || 'Tarjeta') + (u4 ? ' ····' + u4 : '');
  }

  // Inicio del periodo elegido y del periodo anterior (para comparar).
  function rango() {
    var v = $('periodo').value, ahora = new Date();
    if (v === 'mes') {
      var hoy = ymd(ahora).split('-');
      // Primer día del mes a las 00:00 en Santiago (aprox. vía UTC-3/-4: se toma el día completo).
      var desde = new Date(Date.UTC(+hoy[0], +hoy[1] - 1, 1, 4));
      var largo = ahora - desde;
      return { desde: desde, previo: new Date(desde - largo), etiqueta: 'este mes' };
    }
    var dias = +v;
    return { desde: new Date(ahora - dias * DIA), previo: new Date(ahora - 2 * dias * DIA), etiqueta: 'últimos ' + dias + ' días' };
  }

  // Barras horizontales simples: un solo color (magnitud), etiqueta y valor en texto.
  function barras(cont, filas, vacio) {
    vaciar(cont);
    if (!filas.length) { cont.appendChild(el('p', { class: 'muted', text: vacio })); return; }
    var max = Math.max.apply(null, filas.map(function (f) { return f.valor; })) || 1;
    filas.forEach(function (f) {
      var ancho = Math.max(f.valor ? 2 : 0, Math.round((f.valor / max) * 100));
      cont.appendChild(el('div', { class: 'barra-fila', role: 'listitem', title: f.titulo || (f.etiqueta + ': ' + f.valor) }, [
        el('span', { class: 'barra-etiqueta', text: f.etiqueta }),
        el('span', { class: 'barra-pista' }, [el('span', { class: 'barra-valor' + (f.clase ? ' ' + f.clase : ''), style: 'width:' + ancho + '%' })]),
        el('span', { class: 'barra-num', text: f.texto != null ? f.texto : fmtNum.format(f.valor) })
      ]));
    });
  }

  // ---------- Carga de datos ----------
  async function cargar() {
    var r = rango(), ahora = new Date();
    texto('rs-error', '');
    var desdeIso = r.desde.toISOString();

    var consultas = await Promise.all([
      db.from('leads').select('id,nombre,empresa,estado,origen,campana,utm_source,utm_medium,utm_campaign,monto_estimado,probabilidad,proxima_accion,fecha_proxima_accion,motivo_perdida,created_at'),
      consultaReuniones(ahora),
      db.from('whatsapp_conversacion').select('lead_id,direccion,autor').gte('created_at', desdeIso).limit(10000),
      db.from('eventos_web').select('id', { count: 'exact', head: true }).eq('tipo', 'whatsapp_click').gte('created_at', desdeIso),
      db.rpc('agente_gasto_mes'),
      db.from('agente_config').select('tope_mensual_usd,activo').maybeSingle(),
      db.from('suscripciones').select('*').order('estado').order('servicio'),
      db.from('cargos').select('*').order('fecha', { ascending: false }).limit(50),
      db.from('reuniones').select('id', { count: 'exact', head: true }).eq('agendada_por', 'agente').gte('created_at', desdeIso),
      db.from('eventos_web').select('created_at,nueva,dispositivo,referencia,utm_source,utm_medium').eq('tipo', 'visita').gte('created_at', desdeIso).limit(50000),
      db.from('actividades').select('lead_id,estado_anterior').eq('tipo', 'cambio_estado').eq('estado_nuevo', 'perdido').order('created_at'),
      db.from('reuniones').select('lead_id').in('estado', ['agendada', 'realizada']),
      db.from('documentos_enviados').select('lead_id').eq('plantilla', 'cotizacion')
    ]);
    var fallo = consultas.filter(function (c) { return c.error; })[0];
    if (fallo) {
      texto('rs-error', 'No se pudieron cargar todos los datos: ' + fallo.error.message);
    }
    var leads = consultas[0].data || [];
    filasReuniones = consultas[1].data || [];

    pintarLeads(leads, r, ahora);
    if ([0, 10, 11, 12].some(function (i) { return consultas[i].error; })) {
      texto('canales-respuesta', 'No se pudo cargar esta comparación. Recarga la página.');
      texto('canales-detalle', '');
      $('canales-tabla').hidden = true;
    } else {
      pintarCanales(leads, { perdidas: consultas[10].data, reuniones: consultas[11].data, cotizaciones: consultas[12].data }, r);
    }
    pintarReuniones();
    pintarSeguimiento(leads, ahora);
    pintarWhatsApp(consultas[2].data || [], consultas[3].count, consultas[8].count);
    pintarIA(consultas[4].data, consultas[5].data);
    pintarCostos(consultas[6].data || [], consultas[7].data || [], ahora, consultas[4].data);
    pintarVisitas(consultas[9].data || [], leads, r, ahora);
    texto('rs-actualizado', 'Periodo: ' + r.etiqueta + ' · actualizado ' + fmtFechaHora.format(ahora));
  }

  function pintarLeads(leads, r, ahora) {
    var enPeriodo = leads.filter(function (l) { return new Date(l.created_at) >= r.desde; });
    var previos = leads.filter(function (l) { var d = new Date(l.created_at); return d >= r.previo && d < r.desde; });
    texto('k-leads', fmtNum.format(enPeriodo.length));
    var dif = enPeriodo.length - previos.length;
    texto('k-leads-nota', (dif === 0 ? 'Igual' : (dif > 0 ? '+' + dif : dif)) + ' vs periodo anterior · ' + fmtNum.format(leads.length) + ' en total');

    // Cierre: ganados sobre leads cerrados (ganados + perdidos), todo el historial.
    var ganados = leads.filter(function (l) { return l.estado === 'ganado'; });
    var perdidos = leads.filter(function (l) { return l.estado === 'perdido'; });
    texto('k-cierre', pct(ganados.length, ganados.length + perdidos.length));
    texto('k-cierre-nota', ganados.length + ' ganados · ' + perdidos.length + ' perdidos');

    var abiertos = leads.filter(function (l) { return ABIERTOS.indexOf(l.estado) >= 0; });
    var total = 0, ponderado = 0;
    abiertos.forEach(function (l) {
      var m = +l.monto_estimado || 0;
      total += m;
      ponderado += m * ((l.probabilidad == null ? 0 : l.probabilidad) / 100);
    });
    texto('k-pipeline', fmtPesos.format(total));
    texto('k-pipeline-nota', abiertos.length + ' abiertos · ponderado ' + fmtPesos.format(Math.round(ponderado)));

    // Embudo por etapa (estado actual).
    var filas = ABIERTOS.concat(['ganado']).map(function (e) {
      var grupo = leads.filter(function (l) { return l.estado === e; });
      var monto = grupo.reduce(function (s, l) { return s + (+l.monto_estimado || 0); }, 0);
      return {
        etiqueta: etiquetaEstado(e), valor: grupo.length, clase: e === 'ganado' ? 'b-ganado' : '',
        texto: grupo.length + (monto ? ' · ' + fmtPesos.format(monto) : ''),
        titulo: etiquetaEstado(e) + ': ' + grupo.length + ' leads, ' + fmtPesos.format(monto)
      };
    });
    barras($('embudo'), filas, 'Aún no hay leads.');
    var motivos = {};
    perdidos.forEach(function (l) { var m = (l.motivo_perdida || 'Sin motivo').trim(); motivos[m] = (motivos[m] || 0) + 1; });
    var top = Object.keys(motivos).sort(function (a, b) { return motivos[b] - motivos[a]; }).slice(0, 3);
    texto('perdidas', perdidos.length ? 'Principales motivos de pérdida: ' + top.map(function (m) { return m + ' (' + motivos[m] + ')'; }).join(' · ') : '');
  }

  // Qué canal trae clientes: todo el historial, porque una venta puede cerrarse meses después de llegar el lead.
  function pintarCanales(leads, evidencia, r) {
    var C = window.CanalesLeads, filas = C.resumir(leads, evidencia, r.desde);
    var respuesta = C.responder(filas, function (m) { return fmtPesos.format(m); });
    texto('canales-respuesta', respuesta.titulo);
    texto('canales-detalle', respuesta.detalle);
    $('canales-tabla').hidden = !filas.length;
    var cuando = r.etiqueta === 'este mes' ? ' este mes' : ' en los ' + r.etiqueta;
    var tb = vaciar($('canales'));
    filas.forEach(function (f) {
      var monto = f.ganados ? fmtPesos.format(f.monto) : '—';
      tb.appendChild(el('tr', null, [
        el('td', null, [
          el('span', { class: 'nombre', text: f.nombre }),
          f.nuevos ? el('div', { class: 'muted', text: f.nuevos + (f.nuevos === 1 ? ' nuevo' : ' nuevos') + cuando }) : null,
          f.canal === 'sin_registrar' ? el('div', { class: 'muted', text: 'Elige el origen en su ficha para poder contarlos.' }) : null
        ]),
        el('td', { class: 'num', 'data-t': 'Leads', text: fmtNum.format(f.leads) }),
        el('td', { class: 'num', 'data-t': 'Con reunión', text: fmtNum.format(f.reunion) }),
        el('td', { class: 'num', 'data-t': 'Con propuesta', text: fmtNum.format(f.propuesta) }),
        el('td', { class: 'num', 'data-t': 'Ganados', text: fmtNum.format(f.ganados) }),
        el('td', { class: 'num', 'data-t': 'Monto ganado' }, [monto, f.sinMonto ? el('div', { class: 'muted', text: f.sinMonto + ' sin monto' }) : null])
      ]));
    });
    var camp = C.campanas(leads).slice(0, 6);
    texto('canales-campanas', camp.length ? 'Por campaña: ' + camp.map(function (c) {
      return c.nombre + ' (' + c.leads + (c.leads === 1 ? ' lead, ' : ' leads, ') + c.ganados + (c.ganados === 1 ? ' ganado)' : ' ganados)');
    }).join(' · ') : '');
  }

  // ---------- Reuniones: Google Calendar + ficha del cliente ----------
  // Google Calendar tiene todas las reuniones; la tabla reuniones agrega el cliente y quién la agendó.
  var filasReuniones = [], eventosGoogle = null, fallaGoogle = '', turnoReuniones = 0;

  function consultaReuniones(ahora) {
    return db.from('reuniones').select('id,fecha,tipo,estado,meet_url,lugar,agendada_por,created_at,google_event_id,leads(id,nombre,empresa)')
      .gte('fecha', new Date(ahora - DIA).toISOString()).lte('fecha', new Date(+ahora + 8 * DIA).toISOString()).order('fecha');
  }
  function sumarDias(s, n) { var d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  async function leerGoogle() {
    var turno = ++turnoReuniones, hoy = ymd(new Date());
    try {
      var s = await db.auth.getSession();
      var r = await fetch('/api/calendario?desde=' + hoy + '&hasta=' + sumarDias(hoy, 8), { headers: { Authorization: 'Bearer ' + s.data.session.access_token } });
      var d = await r.json();
      if (!d.ok) throw new Error(d.error);
      if (turno !== turnoReuniones) return;
      eventosGoogle = d.eventos.filter(function (e) { return e.tipo === 'reunion' && !e.todo_el_dia && !e.rechazada; });
      fallaGoogle = '';
    } catch (e) {
      if (turno !== turnoReuniones) return;
      eventosGoogle = null;
      fallaGoogle = 'No pude leer tu Google Calendar: puede faltar alguna reunión.';
    }
    pintarReuniones();
  }
  // Tras un cambio en Mi semana: vuelve a leer el calendario y la tabla.
  async function actualizarReuniones() {
    var r = await consultaReuniones(new Date());
    if (!r.error) filasReuniones = r.data;
    await leerGoogle();
  }

  // Una sola lista, sin repetir la que está en los dos lados. La hora que vale es la de Google.
  function unirReuniones(filas, eventos) {
    var porEvento = {};
    eventos.forEach(function (e) { porEvento[e.id] = e; });
    var lista = filas.map(function (f) {
      var e = f.google_event_id && porEvento[f.google_event_id];
      if (!e) return f;
      delete porEvento[f.google_event_id];
      return Object.assign({}, f, { fecha: e.instante, meet_url: e.meet || f.meet_url, estado: f.estado === 'cancelada' ? 'agendada' : f.estado });
    });
    Object.keys(porEvento).forEach(function (id) {
      var e = porEvento[id];
      lista.push({ fecha: e.instante, titulo: e.titulo, lead_id: e.lead_id, meet_url: e.meet, lugar: e.lugar, estado: 'agendada', enlace: e.enlace });
    });
    return lista.filter(function (r) { return r.estado !== 'cancelada'; })
      .sort(function (a, b) { return new Date(a.fecha) - new Date(b.fecha); });
  }

  function itemReunion(re, conDia) {
    var lead = re.leads;
    var nombre = lead ? lead.nombre + (lead.empresa ? ' · ' + lead.empresa : '') : re.titulo || 'Lead';
    var ficha = (lead && lead.id) || re.lead_id;
    var donde = re.meet_url
      ? el('a', { href: re.meet_url, target: '_blank', rel: 'noopener', text: 'Abrir Meet' })
      : re.lugar || re.tipo ? el('span', { class: 'muted', text: re.lugar || (re.tipo === 'presencial' ? 'Presencial' : 'Online') })
        : re.enlace ? el('a', { href: re.enlace, target: '_blank', rel: 'noopener', text: 'Abrir en Google Calendar' }) : null;
    return el('li', null, [
      el('strong', { text: (conDia ? fmtDiaHora : fmtHora).format(new Date(re.fecha)) }), ' ',
      ficha ? el('a', { href: '/panel/#/lead/' + ficha, text: nombre }) : nombre,
      el('p', null, [donde, re.agendada_por === 'agente' ? el('span', { class: 'muted', text: ' · agendó la asistente' }) : null])
    ]);
  }
  function pintarReuniones() {
    var ahora = new Date(), hoy = ymd(ahora), leyendo = !eventosGoogle && !fallaGoogle;
    var activas = unirReuniones(filasReuniones, eventosGoogle || []);
    var deHoy = activas.filter(function (r) { return ymd(new Date(r.fecha)) === hoy; });
    var proximas = activas.filter(function (r) { return ymd(new Date(r.fecha)) > hoy; });
    texto('k-reuniones', leyendo ? '…' : fallaGoogle && !deHoy.length ? '—' : fmtNum.format(deHoy.length));
    var siguiente = deHoy.filter(function (r) { return new Date(r.fecha) >= ahora; })[0];
    texto('k-reuniones-nota', leyendo ? 'Leyendo tu calendario' : siguiente ? 'Próxima a las ' + fmtHora.format(new Date(siguiente.fecha)) : proximas.length + ' en los próximos 7 días');
    texto('reuniones-aviso', fallaGoogle);
    $('reuniones-aviso').hidden = !fallaGoogle;
    var lh = vaciar($('reuniones-hoy')), ls = vaciar($('reuniones-semana'));
    var vacia = function (t) { return el('li', { class: 'vacio', text: leyendo ? 'Leyendo tu calendario…' : t }); };
    if (!deHoy.length) lh.appendChild(vacia(fallaGoogle ? 'Sin reuniones registradas en el panel.' : 'No tienes reuniones hoy.'));
    deHoy.forEach(function (r) { lh.appendChild(itemReunion(r, false)); });
    if (!proximas.length) ls.appendChild(vacia(fallaGoogle ? 'Sin reuniones registradas en el panel.' : 'Sin reuniones agendadas.'));
    proximas.forEach(function (r) { ls.appendChild(itemReunion(r, true)); });
  }

  function pintarSeguimiento(leads, ahora) {
    var hoy = ymd(ahora);
    var vencidas = leads.filter(function (l) {
      return ABIERTOS.indexOf(l.estado) >= 0 && l.fecha_proxima_accion && l.fecha_proxima_accion <= hoy;
    }).sort(function (a, b) { return a.fecha_proxima_accion < b.fecha_proxima_accion ? -1 : 1; });
    var sinContactar = leads.filter(function (l) {
      return l.estado === 'nuevo' && (ahora - new Date(l.created_at)) > DIA;
    });
    var lista = vaciar($('seguimiento'));
    if (!vencidas.length && !sinContactar.length) {
      lista.appendChild(el('li', { class: 'vacio', text: 'Todo al día.' }));
      return;
    }
    vencidas.forEach(function (l) {
      var atrasada = l.fecha_proxima_accion < hoy;
      lista.appendChild(el('li', null, [
        el('a', { href: '/panel/#/lead/' + l.id, text: l.nombre + (l.empresa ? ' · ' + l.empresa : '') }),
        el('p', null, [
          el('span', { class: atrasada ? 'vencida' : '', text: (atrasada ? 'Vencida ' : 'Hoy ') + fechaSimple(l.fecha_proxima_accion) }),
          ' · ' + (l.proxima_accion || 'Sin detalle')
        ])
      ]));
    });
    sinContactar.forEach(function (l) {
      lista.appendChild(el('li', null, [
        el('a', { href: '/panel/#/lead/' + l.id, text: l.nombre + (l.empresa ? ' · ' + l.empresa : '') }),
        el('p', null, [el('span', { class: 'vencida', text: 'Sin contactar' }), ' · ingresó ' + fmtFechaHora.format(new Date(l.created_at)) + ' (' + (ORIGENES[l.origen] || l.origen || 'origen sin registrar') + ')'])
      ]));
    });
  }

  function pintarWhatsApp(mensajes, clics, agendadas) {
    var recibidos = 0, agente = 0, felipe = 0, conv = {};
    mensajes.forEach(function (m) {
      conv[m.lead_id] = true;
      if (m.direccion === 'entrante') recibidos++;
      else if (m.autor === 'agente') agente++;
      else if (m.autor === 'felipe') felipe++;
    });
    texto('w-recibidos', fmtNum.format(recibidos));
    texto('w-agente', fmtNum.format(agente));
    texto('w-felipe', fmtNum.format(felipe));
    texto('w-conversaciones', fmtNum.format(Object.keys(conv).length));
    texto('w-clics', clics == null ? '—' : fmtNum.format(clics));
    texto('w-agendadas', agendadas == null ? '—' : fmtNum.format(agendadas));
  }

  function pintarIA(gasto, config) {
    var g = +gasto || 0, tope = config ? +config.tope_mensual_usd : 0;
    texto('k-ia', fmtUsd.format(g));
    var uso = tope ? Math.min(100, (g / tope) * 100) : 0;
    var barra = $('k-ia-barra');
    barra.style.width = uso + '%';
    barra.className = uso >= 80 ? 'alto' : '';
    texto('k-ia-nota', 'de ' + fmtUsd.format(tope) + ' de tope (' + Math.round(uso) + '%)' + (config && !config.activo ? ' · asistente apagada' : ''));
  }

  // Dólar observado del día (mindicador.cl, fuente Banco Central). Se guarda 6 horas en el navegador.
  // Si no responde, los montos en dólares se muestran aparte, sin convertir.
  async function tipoCambio() {
    try {
      var g = JSON.parse(localStorage.getItem('hz_dolar') || 'null');
      if (g && Date.now() - g.t < 6 * 3600 * 1000) return g;
    } catch (e) { /* sin caché */ }
    try {
      var ctl = new AbortController(), to = setTimeout(function () { ctl.abort(); }, 5000);
      var r = await fetch('https://mindicador.cl/api/dolar', { signal: ctl.signal });
      clearTimeout(to);
      var j = await r.json(), d = j && j.serie && j.serie[0];
      if (!d || !(d.valor > 0)) return null;
      var v = { valor: +d.valor, fecha: String(d.fecha).slice(0, 10), t: Date.now() };
      try { localStorage.setItem('hz_dolar', JSON.stringify(v)); } catch (e) { /* sin caché */ }
      return v;
    } catch (e) { return null; }
  }

  // Suma montos CLP y USD. Con tipo de cambio da un total en pesos; sin él, "pesos + dólares".
  function enPesos(clp, usd, dolar) {
    if (!usd) return fmtPesos.format(Math.round(clp));
    if (dolar) return fmtPesos.format(Math.round(clp + usd * dolar.valor));
    return clp ? fmtPesos.format(Math.round(clp)) + ' + ' + fmtUsd.format(usd) : fmtUsd.format(usd);
  }

  async function pintarCostos(subs, cargos, ahora, consumoIA) {
    var dolar = await tipoCambio();
    var mes = ymd(ahora).slice(0, 7);

    // 1. Pagado este mes: cargos reales con estado pagado.
    var pag = { CLP: 0, USD: 0 }, nPag = 0, nRech = 0;
    cargos.forEach(function (c) {
      if (c.fecha.slice(0, 7) !== mes) return;
      if (c.estado === 'pagado') { pag[c.moneda] += +c.monto; nPag++; }
      if (c.estado === 'rechazado') nRech++;
    });

    // 2. Fijos: mensuales completos + anuales / 12 (activos o en prueba).
    var fijo = { CLP: 0, USD: 0 }, porConfirmar = [];
    // 3. Por uso: lo consumido este mes que se conoce (asistente IA) y los servicios que cobran por uso.
    var usoNombres = [];
    subs.forEach(function (s) {
      if (s.estado === 'cancelada' || s.estado === 'pausada') return;
      if (s.modalidad === 'mensual' || s.modalidad === 'anual') {
        if (s.monto == null) { porConfirmar.push(s.servicio + (s.proximo_cobro ? ' (desde ' + fechaSimple(s.proximo_cobro) + ')' : '')); return; }
        fijo[s.moneda] += s.modalidad === 'anual' ? s.monto / 12 : +s.monto;
      } else if (s.modalidad === 'por_uso') {
        usoNombres.push(s.servicio);
      }
    });
    var ia = +consumoIA || 0;

    texto('ct-pagado', enPesos(pag.CLP, pag.USD, dolar));
    texto('ct-pagado-nota', 'Lo que ya salió de tus tarjetas este mes (' + nPag + (nPag === 1 ? ' cobro' : ' cobros') +
      (nRech ? ', ' + nRech + ' rechazado no se suma' : '') + ').');
    texto('ct-fijo', enPesos(fijo.CLP, fijo.USD, dolar) + ' al mes');
    texto('ct-fijo-nota', 'Se pagan igual uses o no el servicio. Lo anual se divide en 12.' +
      (porConfirmar.length ? ' Falta el monto de: ' + porConfirmar.join(', ') + '.' : ''));
    texto('ct-uso', fmtUsd.format(ia) + (dolar ? ' (' + fmtPesos.format(Math.round(ia * dolar.valor)) + ')' : ''));
    texto('ct-uso-nota', 'Asistente IA usado este mes, se descuenta de los créditos ya pagados. Otros servicios por uso: ' +
      (usoNombres.filter(function (n) { return !/claude/i.test(n); }).join(', ') || 'ninguno') + '.');
    texto('ct-cambio', dolar
      ? 'Dólares convertidos a ' + fmtPesos.format(dolar.valor) + ' (dólar observado del ' + fechaSimple(dolar.fecha) + ').'
      : 'No se pudo obtener el valor del dólar: los montos en dólares se muestran aparte.');

    // Tarjeta superior: lo pagado este mes.
    texto('k-costos', enPesos(pag.CLP, pag.USD, dolar));
    texto('k-costos-nota', 'pagado este mes · fijos ' + enPesos(fijo.CLP, fijo.USD, dolar) + '/mes' +
      (porConfirmar.length ? ' · ' + porConfirmar.length + ' sin monto' : ''));
    texto('costos-resumen', '');

    var tb = vaciar($('suscripciones'));
    if (!subs.length) tb.appendChild(el('tr', null, [el('td', { colspan: '7', class: 'vacio', text: 'Sin servicios registrados.' })]));
    subs.forEach(function (s) {
      var monto = s.modalidad === 'gratis' ? 'Gratis'
        : s.modalidad === 'por_uso' ? (s.tope_mensual != null ? 'Tope ' + dinero(s.tope_mensual, s.moneda) + '/mes' : 'Según uso')
        : dinero(s.monto, s.moneda);
      tb.appendChild(el('tr', { title: s.notas || '' }, [
        el('td', null, [el('span', { class: 'nombre', text: s.servicio }), s.notas ? el('div', { class: 'muted', text: s.notas }) : null]),
        el('td', { text: s.plan || '—' }),
        el('td', { text: MODALIDADES[s.modalidad] || s.modalidad }),
        el('td', { class: 'num', text: monto }),
        el('td', { text: tarjeta(s.tarjeta_marca, s.tarjeta_ultimos4) }),
        el('td', { text: fechaSimple(s.proximo_cobro) }),
        el('td', null, [el('span', { class: 'badge s-' + s.estado, text: ESTADOS_SUS[s.estado] || s.estado })])
      ]));
    });

    var tc = vaciar($('cargos'));
    if (!cargos.length) tc.appendChild(el('tr', null, [el('td', { colspan: '5', class: 'vacio', text: 'Sin cargos registrados.' })]));
    cargos.forEach(function (c) {
      tc.appendChild(el('tr', null, [
        el('td', { text: fechaSimple(c.fecha) }),
        el('td', { text: c.descripcion }),
        el('td', { class: 'num', text: dinero(+c.monto, c.moneda) }),
        el('td', { text: tarjeta(c.tarjeta_marca, c.tarjeta_ultimos4) }),
        el('td', null, [el('span', { class: 'badge c-' + c.estado, text: ESTADOS_CARGO[c.estado] || c.estado })])
      ]));
    });
  }

  // Origen legible de una visita: campaña/UTM, sitio de referencia o directo.
  function origenVisita(v) {
    var s = (v.utm_source || '').toLowerCase();
    if (!s && v.referencia) {
      try { s = new URL(v.referencia).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { s = ''; }
      if (s.indexOf('hitozero.cl') >= 0) s = '';
    }
    if (!s) return 'Directo';
    if (s.indexOf('instagram') >= 0) return 'Instagram';
    if (s.indexOf('facebook') >= 0 || s === 'fb' || s.indexOf('fb.') === 0 || s === 'l.facebook.com') return 'Facebook';
    if (s.indexOf('google') >= 0) return 'Google';
    if (s.indexOf('linkedin') >= 0 || s === 'lnkd.in') return 'LinkedIn';
    if (s.indexOf('whatsapp') >= 0 || s === 'wa.me') return 'WhatsApp';
    return s;
  }

  function pintarVisitas(visitas, leads, r, ahora) {
    var nuevas = 0, movil = 0, porOrigen = {}, porDia = {};
    visitas.forEach(function (v) {
      if (v.nueva) nuevas++;
      if (v.dispositivo === 'movil') movil++;
      var o = origenVisita(v);
      porOrigen[o] = (porOrigen[o] || 0) + 1;
      var d = ymd(new Date(v.created_at));
      porDia[d] = (porDia[d] || 0) + 1;
    });
    var leadsWeb = leads.filter(function (l) { return l.origen === 'web' && new Date(l.created_at) >= r.desde; }).length;
    texto('v-visitas', fmtNum.format(visitas.length));
    texto('v-nuevas', fmtNum.format(nuevas));
    texto('v-movil', pct(movil, visitas.length));
    texto('v-conversion', visitas.length ? pct(leadsWeb, visitas.length) + ' (' + leadsWeb + ')' : '—');
    barras($('v-origenes'), Object.keys(porOrigen).sort(function (a, b) { return porOrigen[b] - porOrigen[a]; }).slice(0, 6)
      .map(function (o) { return { etiqueta: o, valor: porOrigen[o], texto: porOrigen[o] + ' · ' + pct(porOrigen[o], visitas.length) }; }),
      'Aún no hay visitas registradas en el periodo.');

    // Columnas por día (hasta 30 días): una barra por día, mismo color.
    var cont = vaciar($('v-dias'));
    var dias = Math.min(30, Math.max(1, Math.ceil((ahora - r.desde) / DIA)));
    var serie = [];
    for (var i = dias - 1; i >= 0; i--) {
      var f = new Date(ahora - i * DIA), k = ymd(f);
      serie.push({ k: k, n: porDia[k] || 0, f: f });
    }
    var max = Math.max.apply(null, serie.map(function (x) { return x.n; })) || 1;
    var fmtCorto = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, day: 'numeric', month: 'short' });
    serie.forEach(function (x) {
      cont.appendChild(el('div', { class: 'dia', role: 'listitem', title: fmtCorto.format(x.f) + ': ' + x.n + ' visitas', 'aria-label': fmtCorto.format(x.f) + ': ' + x.n + ' visitas' }, [
        el('span', { class: 'dia-barra', style: 'height:' + (x.n ? Math.max(4, Math.round((x.n / max) * 100)) : 0) + '%' })
      ]));
    });
    cont.appendChild(el('p', { class: 'kpi-nota dias-pie', text: fmtCorto.format(serie[0].f) + ' – ' + fmtCorto.format(serie[serie.length - 1].f) + ' · máximo ' + max + ' en un día' }));
  }

  // ---------- Sesión ----------
  async function iniciar() {
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) { location.replace('/panel/'); return; }
    var admin = await db.from('administradores').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (admin.error || !admin.data) { location.replace('/panel/'); return; }
    texto('usuario', session.user.email);
    window.iniciarAgenda(db);
    // Este navegador es de Felipe: el contador de visitas de la web no lo cuenta.
    try { localStorage.setItem('hz_no_contar', '1'); } catch (e) {}
    $('cargando').hidden = true;
    $('vista-resumen').hidden = false;
    await Promise.all([cargar(), leerGoogle(), cargarMarketing(session.access_token)]);
  }

  // Seguidores y avance del plan. No depende del periodo: siempre se mide desde el inicio del plan.
  async function cargarMarketing(token) {
    var R = window.ResultadosMarketing, plan = window.PLAN_MARKETING, cont = $('mk-resultados');
    try {
      var datos = await R.cargar(db, plan);
      R.pintarCompacto(cont, datos, plan, { leyendo: true });
      var motivo = await R.leerAhora(token, datos);
      R.pintarCompacto(cont, datos, plan, { motivo: motivo });
    } catch (e) {
      vaciar(cont).appendChild(el('p', { text: 'No se pudieron cargar los resultados de marketing. Recarga la página.' }));
    }
  }

  $('periodo').addEventListener('change', cargar);
  window.addEventListener('hz-agenda-cambio', actualizarReuniones);
  $('btn-salir').addEventListener('click', async function () {
    await db.auth.signOut();
    location.replace('/panel/');
  });
  db.auth.onAuthStateChange(function (evento) {
    if (evento === 'SIGNED_OUT') location.replace('/panel/');
  });

  iniciar().catch(function (e) {
    $('cargando').hidden = true;
    $('vista-resumen').hidden = false;
    texto('rs-error', 'Error al cargar el resumen: ' + e.message);
  });
})();
