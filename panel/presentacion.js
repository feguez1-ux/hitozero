// Presentación para mostrarle una propuesta al cliente (hitozero.cl/panel/presentacion.html?propuesta=<id>).
// Se arma sola desde el cotizador. Requiere la sesión del panel: Felipe la muestra en pantalla.
// Todo lo que aparece aquí lo ve el cliente: no usar costos, mínimos, notas ni marcas internas del catálogo.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var Calculo = window.CotizadorCalculo, CATALOGO = window.CotizadorCatalogo;
  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var fmtPesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
  var fmtFecha = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  var fmtDia = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  var laminas = [], actual = 0;

  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (attrs[k] == null) return;
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (hijos || []).forEach(function (h) { if (h != null) n.append(h); });
    return n;
  }
  function pesos(n) { return fmtPesos.format(Number(n) || 0); }
  function fecha(ymd) { return fmtFecha.format(new Date(ymd + 'T12:00:00Z')); }
  function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
  function lista(textos) { return el('ul', null, (textos || []).map(function (t) { return el('li', { text: t }); })); }

  function lamina(nombre, clase, hijos) {
    laminas.push({ nombre: nombre, nodo: el('section', { class: 'lamina ' + clase, 'aria-label': nombre, tabindex: '-1' }, hijos) });
  }

  // ---------- Láminas ----------
  function armar(titulo, d, cliente, planes, archivo) {
    var c = Calculo.calcular(d), conIva = d.iva === 'sumar';
    // Los mismos temas y subtemas del cotizador, solo con lo marcado.
    var grupos = CATALOGO.porTema(d.servicios).map(function (g) {
      return { nombre: g.tema.nombre, texto: g.tema.texto, servicios: g.servicios, valor: g.servicios.reduce(function (t, s) { return t + Calculo.valor(s); }, 0),
        subtemas: g.servicios.reduce(function (t, s) {
          var propias = (s.tareas || []).filter(function (x) { return Calculo.activa(x) && CATALOGO.esSubtema(s, x); }).map(function (x) { return x.nombre; });
          return t.concat(propias.length ? propias : [s.nombre + (s.unidad && s.cantidad > 1 ? ' (' + s.cantidad + ')' : '')], propias.length ? [] : s.incluye || []);
        }, []) };
    });

    lamina('Inicio', 'portada', [
      el('p', { class: 'marca', text: 'Un traje a la medida' }),
      el('h1', null, [cliente ? 'Propuesta para ' : '', el('em', { text: cliente || titulo })]),
      el('p', { class: 'bajada', text: d.objetivo || 'Una solución armada con lo que tu empresa necesita, y nada más.' }),
      el('ul', { class: 'fichas' }, grupos.map(function (g) { return el('li', { text: g.nombre }); }))
    ]);

    var s = sistema(d);
    if (s) lamina('El sistema', 'sistema', s);

    lamina('La maqueta', 'demo', maqueta(d, cliente, archivo));

    lamina('Qué incluye', 'incluye', [
      el('h2', { text: 'Qué contratas' }),
      el('div', { class: 'grupos' }, grupos.map(function (g) {
        var aparte = g.servicios.map(function (s) { return s.aparte; }).filter(Boolean);
        return el('div', { class: 'grupo' }, [el('h3', { text: g.nombre }), el('p', { text: g.texto }), lista(g.subtemas),
          aparte.length ? el('details', null, [el('summary', { text: 'Qué se paga aparte' }), lista(aparte)]) : null]);
      }))
    ]);

    lamina('Inversión', 'inversion', [
      el('h2', { text: 'Tu inversión' }),
      el('div', { class: 'cifras' }, [
        el('div', { class: 'cifra principal' }, [
          el('span', { text: 'Pago inicial, una vez' }), el('strong', { text: pesos(c.inicial.total) }),
          c.descuento ? el('p', null, ['Antes ', el('s', { text: pesos(c.subtotal) }), '. Descuento de ' + pesos(c.descuento) + (d.descuento.motivo ? ': ' + d.descuento.motivo : '')]) : null,
          conIva ? el('p', { text: 'IVA incluido' }) : null,
          el('p', { text: repartoPago(c) })
        ]),
        c.mensual.total ? el('div', { class: 'cifra' }, [
          el('span', { text: 'Pago mensual' }), el('strong', { text: pesos(c.mensual.total) }),
          el('p', { text: [d.plan ? 'Plan ' + d.plan.nombre : null].concat(c.adicionales.map(function (s) { return s.nombre; })).filter(Boolean).join(' + ') + (conIva ? ', IVA incluido' : '') }),
          el('p', { text: 'Comienza ' + plural(d.dias_plan, 'día', 'días') + ' después de la entrega' + (d.meses ? '. Permanencia mínima: ' + plural(d.meses, 'mes', 'meses') : '') + '.' })
        ]) : null
      ]),
      c.subtotal && grupos.length > 1 ? el('details', { class: 'desglose' }, [el('summary', { text: 'En qué se invierte el pago inicial' }), el('dl', null, grupos.filter(function (g) { return g.valor; }).concat({ nombre: 'Total' + (c.descuento ? ' antes del descuento' : '') + (conIva ? ', sin IVA' : ''), valor: c.subtotal }).map(function (g) {
        return el('div', null, [el('dt', { text: g.nombre }), el('dd', { text: pesos(g.valor) })]);
      }))]) : null,
      d.plan && planes.length > 1 ? el('h3', { text: 'Compara los planes' }) : null,
      d.plan && planes.length > 1 ? el('div', { class: 'planes' }, planes.map(function (x) {
        var suyo = x.id === d.plan.id, plan = suyo ? d.plan : x;
        return el('div', { class: 'plan' + (suyo ? ' elegido' : '') }, [
          suyo ? el('span', { class: 'sello', text: 'Propuesto para ti' }) : null,
          el('h4', { text: plan.nombre }),
          el('strong', { text: pesos(Calculo.calcular({ servicios: d.servicios, plan: plan, iva: d.iva }).mensual.total) }), el('small', { text: ' al mes' }),
          el('p', { text: plan.resumen }), lista(plan.incluye)
        ]);
      })) : null,
      d.plan && planes.length > 1 && c.adicionales.length ? el('p', { class: 'aparte', text: 'Cada valor ya suma los servicios mensuales que ese plan no cubre.' }) : null
    ]);

    var mas = crecer(d, planes);
    if (mas) lamina('Más adelante', 'crecer', mas);

    var g = Calculo.cronograma(d);
    if (g.fases.length) lamina('Carta Gantt', 'gantt', [
      el('h2', { text: 'Tu proyecto, semana a semana' }),
      el('p', { class: 'bajada', text: plural(c.dias, 'día hábil', 'días hábiles') + (d.inicio ? ', con partida estimada el ' + fecha(d.inicio) : '') + '. Toca una fase para ver sus tareas.' }),
      carta(g, d.inicio)
    ]);

    var pasos = [
      [d.inicio ? fecha(d.inicio) : 'Al aceptar', 'Partimos', c.alInicio ? 'Aceptas la cotización y pagas ' + pesos(c.alInicio) + '.' : 'Aceptas la cotización.'],
      [plural(c.dias, 'día hábil', 'días hábiles'), 'Construimos', 'Te mostramos avances y ajustamos contigo.'],
      [c.entrega ? 'Cerca del ' + fecha(c.entrega) : 'Al terminar', 'Entregamos', 'Queda funcionando y tu equipo sabe usarlo.' + (c.contraEntrega ? ' Se paga el saldo de ' + pesos(c.contraEntrega) + '.' : '')]
    ];
    if (c.mensual.total) pasos.push([c.inicioPlan ? 'Desde el ' + fecha(c.inicioPlan) : 'Después de la entrega', 'Acompañamos', 'Comienza el pago mensual de ' + pesos(c.mensual.total) + '.']);
    lamina('Plazos', 'plazos', [
      el('h2', { text: 'Cómo avanzamos' }),
      el('ol', { class: 'linea' }, pasos.map(function (x) { return el('li', null, [el('span', { text: x[0] }), el('h3', { text: x[1] }), el('p', { text: x[2] })]); })),
      el('p', { class: 'cierre' }, ['El siguiente paso: ', el('em', { text: 'te enviamos la cotización formal' }), ' y la aceptas en línea.']),
      el('p', { class: 'aparte', text: 'Las fechas son estimadas y se confirman con el pago inicial y la información que necesitamos de tu empresa.' })
    ]);
  }
  // De qué se compone, según la maqueta que leyó el cotizador. Solo lo que sigue dentro de la propuesta.
  function sistema(d) {
    var x = d.sistema, tiene = function (lista) { return !lista || lista.some(function (id) { return d.servicios.some(function (s) { return s.id === id; }); }); };
    if (!x) return null;
    var cajas = [['Lo que ven tus clientes', x.publico], ['Lo que usa tu equipo', x.equipo]].map(function (c) {
      var partes = c[1].filter(function (p) { return tiene(p.servicios); });
      return partes.length ? el('div', { class: 'grupo' }, [el('h3', { text: c[0] }), el('dl', null, partes.reduce(function (t, p) { return t.concat(el('dt', { text: p.nombre }), el('dd', { text: p.texto })); }, []))]) : null;
    }).filter(Boolean);
    if (!cajas.length) return null;
    var une = x.integra.filter(function (i) { return tiene(i.pide); });
    return [el('h2', { text: 'De qué se compone tu sistema' }),
      el('p', { class: 'bajada', text: cajas.length > 1 ? 'Dos caras de un mismo sistema: lo que pasa en una se ve de inmediato en la otra.' : 'Cada parte comparte la misma información.' }),
      el('div', { class: 'grupos' }, cajas),
      une.length ? el('div', { class: 'grupo integra' }, [el('h3', { text: 'Con qué se conecta' }), el('ul', null, une.map(function (i) { return el('li', null, [el('strong', { text: i.nombre }), i.para, el('small', { text: 'Necesitamos: ' + i.necesita })]); }))]) : null];
  }
  // Servicios que se pueden sumar después. No forman parte del total.
  function crecer(d, planes) {
    var lista = (d.adicionales || []).filter(function (x) { return !d.servicios.some(function (s) { return s.id === x.id; }); });
    if (!lista.length) return null;
    var mayor = planes.map(function (x) { return { nombre: x.nombre, cubre: lista.filter(function (s) { return s.mensual && (x.cubre || []).indexOf(s.id) >= 0; }) }; })
      .filter(function (x) { return x.cubre.length > 1 && !(d.plan && d.plan.nombre === x.nombre); }).pop();
    return [el('h2', { text: 'Para seguir creciendo' }),
      el('p', { class: 'bajada', text: 'Se suman cuando los necesites, sobre lo que ya funciona. No están en la inversión de esta propuesta.' }),
      el('div', { class: 'planes' }, lista.map(function (x) {
        return el('div', { class: 'plan' }, [el('h4', { text: x.nombre }),
          x.inicial || !x.mensual ? el('p', { class: 'monto' }, [x.desde ? 'desde ' : '', el('strong', { text: pesos(x.inicial) }), x.unidad ? ' por ' + x.unidad : ' una vez']) : null,
          x.mensual ? el('p', { class: 'monto' }, [el('strong', { text: pesos(x.mensual) }), ' al mes']) : null,
          el('p', { text: x.resumen })]);
      })),
      el('p', { class: 'aparte', text: (d.iva === 'sumar' ? 'Valores más IVA. ' : '') + (mayor ? 'El plan ' + mayor.nombre + ' ya cubre la mensualidad de: ' + mayor.cubre.map(function (s) { return s.nombre; }).join(', ') + '.' : '') })];
  }

  // Fases y tareas elegidas con sus semanas. Sin valores ni horas: esos son de la inversión y del control interno.
  function carta(g, inicio) {
    // Con muchas semanas se rotula una de cada tantas, para que se lean.
    var ancho = g.semanas * 5, semanas = [], cada = Math.ceil(g.semanas / (matchMedia('(max-width:760px)').matches ? 5 : 11));
    function barra(x) { return el('span', { class: 'pista' }, [el('span', { class: 'barra', style: 'left:' + x.desde / ancho * 100 + '%;width:' + (x.hasta - x.desde) / ancho * 100 + '%' })]); }
    for (var i = 0; i < g.semanas; i++) semanas.push(el('span', { text: i % cada || (i && g.semanas - i < cada / 2) ? '' : inicio ? fmtDia.format(new Date(Calculo.diaHabil(inicio, i * 5) + 'T12:00:00Z')) : 'S' + (i + 1) }));
    var caja = el('div', { class: 'carta', style: '--semanas:' + g.semanas }, [el('div', { class: 'renglon enc' }, [el('span', { text: 'Semana del' }), el('span', { class: 'semanas' }, semanas)])]);
    g.fases.forEach(function (f) {
      var tareas = f.tareas.filter(function (x) { return x.activa; });
      if (!tareas.length) return;
      caja.append(el('details', null, [el('summary', { class: 'renglon' }, [el('strong', { text: f.nombre }), barra(f)])].concat(tareas.map(function (x) {
        return el('div', { class: 'renglon' }, [el('span', { text: x.nombre }), barra(x)]);
      }))));
    });
    return caja;
  }
  function repartoPago(c) {
    if (!c.contraEntrega) return 'Se paga al aceptar.';
    if (!c.alInicio) return 'Se paga contra entrega.';
    return pesos(c.alInicio) + ' al partir (' + c.pctInicio + '%) y ' + pesos(c.contraEntrega) + ' contra entrega (' + (100 - c.pctInicio) + '%).';
  }

  // Con enlace, o con el archivo guardado en este navegador, se muestra la maqueta del cliente. Si no, un ejemplo según los servicios elegidos.
  function maqueta(d, cliente, archivo) {
    var url = null;
    try { url = new URL(d.maqueta_url); } catch (e) { /* sin enlace */ }
    if ((!url || url.protocol !== 'https:') && archivo) return [el('div', { class: 'demo-cab' }, [el('h2', { text: 'Tu sistema en funcionamiento' })]), window.MaquetaLocal.marco(archivo.html)];
    if (!url || url.protocol !== 'https:') return [el('h2', { text: 'Así funcionaría' }), window.MaquetaEjemplo(d.servicios, cliente)];
    // Una maqueta alojada en hitozero.cl no debe alcanzar la sesión del panel.
    var permisos = 'allow-scripts allow-forms allow-popups' + (url.origin === location.origin ? '' : ' allow-same-origin');
    return [
      el('div', { class: 'demo-cab' }, [el('h2', { text: 'Tu sistema en funcionamiento' }), el('a', { href: url.href, target: '_blank', rel: 'noopener noreferrer', text: 'Abrir en otra pestaña' })]),
      el('iframe', { src: url.href, title: 'Maqueta', sandbox: permisos, referrerpolicy: 'no-referrer' })
    ];
  }

  // ---------- Navegación ----------
  function ir(n, conFoco) {
    actual = Math.min(laminas.length - 1, Math.max(0, n));
    laminas.forEach(function (l, i) {
      l.nodo.hidden = i !== actual;
      if (i === actual) l.boton.setAttribute('aria-current', 'step'); else l.boton.removeAttribute('aria-current');
    });
    $('antes').disabled = actual === 0;
    $('despues').disabled = actual === laminas.length - 1;
    history.replaceState(null, '', '#' + (actual + 1));
    laminas[actual].nodo.scrollTop = 0;
    if (conFoco !== false) laminas[actual].nodo.focus({ preventScroll: true });
  }
  $('antes').addEventListener('click', function () { ir(actual - 1); });
  $('despues').addEventListener('click', function () { ir(actual + 1); });
  document.addEventListener('keydown', function (e) {
    if (!laminas.length || e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') ir(actual + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') ir(actual - 1);
    else return;
    e.preventDefault();
  });
  $('btn-pantalla').hidden = !document.documentElement.requestFullscreen;
  $('btn-pantalla').addEventListener('click', function () {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function () {});
  });
  document.addEventListener('fullscreenchange', function () { $('btn-pantalla').textContent = document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa'; });

  // ---------- Inicio ----------
  async function iniciar() {
    var s = await db.auth.getSession();
    if (!s.data.session) { location.replace('/panel/'); return; }
    var id = new URLSearchParams(location.search).get('propuesta');
    if (!id) { location.replace('/panel/cotizador.html'); return; }
    var r = await Promise.all([
      db.from('propuestas').select('titulo,datos,leads(nombre,empresa)').eq('id', id).maybeSingle(),
      db.from('cotizador_items').select('id,datos').eq('tipo', 'plan').order('orden')
    ]);
    if (r[0].error) throw r[0].error;
    if (!r[0].data) { $('carga').textContent = 'Esa propuesta ya no existe. Ábrela de nuevo desde el Cotizador.'; return; }
    var p = r[0].data, lead = p.leads, cliente = lead ? lead.empresa || lead.nombre : '';
    // De los planes solo pasa lo que el cliente puede ver.
    var planes = (r[1].data || []).map(function (f) {
      return { id: f.id, nombre: f.datos.nombre, resumen: f.datos.resumen, incluye: f.datos.incluye, mensual: f.datos.mensual, cubre: f.datos.cubre };
    });
    if (p.datos.plan && !planes.some(function (x) { return x.id === p.datos.plan.id; })) planes.push(p.datos.plan);
    armar(p.titulo, p.datos, cliente, planes, await window.MaquetaLocal.leer(p.datos.maqueta_local));
    // ?solo=maqueta: para mostrar el sistema sin hablar de precios ni plazos.
    if (new URLSearchParams(location.search).get('solo') === 'maqueta') laminas = laminas.filter(function (l) { return /^(Inicio|El sistema|La maqueta)$/.test(l.nombre); });
    laminas.forEach(function (l, i) {
      l.boton = el('button', { type: 'button', text: l.nombre });
      l.boton.addEventListener('click', function () { ir(i); });
      $('pasos').append(el('li', null, [l.boton]));
      $('laminas').append(l.nodo);
    });
    $('salir').href = '/panel/cotizador.html?propuesta=' + encodeURIComponent(id);
    document.title = (cliente ? 'Propuesta para ' + cliente : 'Propuesta') + ' · Hito Zero';
    $('carga').hidden = true;
    $('vista').hidden = false;
    ir((parseInt(location.hash.slice(1), 10) || 1) - 1, false);
  }
  iniciar().catch(function (e) { $('carga').textContent = 'No se pudo cargar la presentación: ' + e.message; });
})();
