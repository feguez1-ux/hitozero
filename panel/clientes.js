// Clientes, proyectos y cobros (hitozero.cl/panel/clientes.html).
// Los datos de contacto se leen del lead; aquí se guardan proyectos, entregas, cobros y pagos.
// Saldos, mora y mensualidades los calcula la base (migraciones 0023 y 0024).
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TZ = 'America/Santiago';
  var IVA = 0.19;

  var ETAPAS = [
    ['por_iniciar', 'Por iniciar'], ['diagnostico', 'Diagnóstico'], ['diseno', 'Diseño'], ['implementacion', 'Implementación'],
    ['acompanamiento', 'Acompañamiento'], ['operacion', 'En operación'], ['cerrado', 'Cerrado']
  ];
  var MODOS_IVA = [['no', 'Sin IVA'], ['sumar', 'Más IVA (19%)'], ['incluido', 'IVA incluido']];
  var ESTADOS_COBRO = { vencido: 'Vencido', por_vencer: 'Por vencer', pagado: 'Pagado', anulado: 'Anulado' };
  // Las etapas que ofrece la cotización de Hito Zero.
  var ENTREGAS_TIPO = ['Diagnóstico', 'Diseño y plan de implementación', 'Sistema en marcha', 'Capacitación del equipo'];
  var TRAMOS = [['Al día', -Infinity, 0], ['1 a 30 días', 1, 30], ['31 a 60 días', 31, 60], ['61 a 90 días', 61, 90], ['Más de 90 días', 91, Infinity]];

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var fmtPesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
  var fmtFecha = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium' });
  var vuelta = 0; // descarta respuestas de una vista que ya se dejó

  // ---------- Utilidades ----------
  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (attrs[k] == null) return;
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (hijos || []).forEach(function (h) { if (h != null) n.appendChild(typeof h === 'string' ? document.createTextNode(h) : h); });
    return n;
  }
  function pesos(n) { return fmtPesos.format(Number(n) || 0); }
  function fecha(ymd) { return ymd ? fmtFecha.format(new Date(ymd + 'T12:00:00Z')) : 'sin fecha'; }
  function hoy() { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()); }
  function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
  function suma(lista, campo) { return lista.reduce(function (s, x) { return s + Number(x[campo]); }, 0); }
  function etapa(v) { return ETAPAS.find(function (e) { return e[0] === v; })[1]; }
  function quien(x) { return (x.contacto || x.nombre) + (x.empresa ? ' · ' + x.empresa : ''); }
  // Mismo día n meses después; si ese mes es más corto, su último día.
  function sumarMeses(ymd, n) {
    var p = ymd.split('-').map(Number);
    var ultimo = new Date(Date.UTC(p[0], p[1] + n, 0)).getUTCDate();
    return new Date(Date.UTC(p[0], p[1] - 1 + n, Math.min(p[2], ultimo))).toISOString().slice(0, 10);
  }
  // Monto escrito y modo de IVA → { neto, iva }
  function separarIva(monto, modo) {
    if (modo === 'sumar') return { neto: monto, iva: Math.round(monto * IVA) };
    if (modo === 'incluido') { var neto = Math.round(monto / (1 + IVA)); return { neto: neto, iva: monto - neto }; }
    return { neto: monto, iva: 0 };
  }
  function montoTexto(neto, iva) {
    return Number(iva) ? pesos(Number(neto) + Number(iva)) + ' con IVA (neto ' + pesos(neto) + ')' : pesos(neto) + ' sin IVA';
  }
  function mensaje(t, tipo) { $('msg').textContent = t || ''; $('msg').className = 'msg' + (tipo ? ' ' + tipo : ''); }
  function textoError(e) {
    if (e.code === '23514') return 'Hay un dato fuera de rango.';
    if (e.code === '42501') return 'Tu sesión no tiene permiso. Vuelve a ingresar.';
    if (e.code === '23503') return 'No se puede eliminar porque tiene pagos registrados.';
    return e.message;
  }
  // Datos de una consulta de Supabase; lanza el error si falló.
  async function pedir(consulta) {
    var r = await consulta;
    if (r.error) throw new Error(textoError(r.error));
    return r.data;
  }

  function campo(texto, control, clase) { return el('label', { class: clase }, [texto, control]); }
  function entrada(nombre, valor, attrs) {
    var n = el('input', Object.assign({ name: nombre }, attrs));
    n.value = valor == null ? '' : valor;
    return n;
  }
  function selector(nombre, opciones, valor) {
    var s = el('select', { name: nombre }, opciones.map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    if (valor != null) s.value = valor;
    return s;
  }
  var PESOS = { type: 'number', min: '0', step: '1', inputmode: 'numeric' };
  function boton(texto, hacer, clase) {
    var b = el('button', { type: 'button', class: clase || 'btn-link', text: texto });
    b.addEventListener('click', hacer);
    return b;
  }
  // Cambio directo desde un botón: guarda, recarga la vista y confirma.
  function cambio(texto, hacer, exito) {
    var b = boton(texto, async function () {
      b.disabled = true;
      try { await hacer(); await enrutar(); mensaje(exito, 'ok'); avisarMenu(); }
      catch (e) { b.disabled = false; mensaje('No se pudo guardar: ' + e.message, 'error'); }
    });
    return b;
  }
  function avisarMenu() { window.dispatchEvent(new Event('hz-alertas-cambio')); }

  // Ventana con formulario. alGuardar(form) devuelve el texto de confirmación o lanza un error.
  function ventana(titulo, hijos, textoBoton, alGuardar) {
    var aviso = el('span', { class: 'msg', role: 'status' });
    var guardar = el('button', { type: 'submit', class: 'btn btn-sm', text: textoBoton });
    var cerrar = boton('Cancelar', function () { dlg.close(); });
    var form = el('form', { class: 'stack' }, [el('h2', { text: titulo })].concat(hijos, [el('div', { class: 'acciones' }, [guardar, cerrar]), aviso]));
    var dlg = el('dialog', { class: 'dialogo cl-dialogo' }, [form]);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      guardar.disabled = true;
      aviso.className = 'msg';
      aviso.textContent = 'Guardando…';
      try {
        var exito = await alGuardar(form);
        dlg.close();
        await enrutar();
        mensaje(exito, 'ok');
        avisarMenu();
      } catch (err) {
        guardar.disabled = false;
        aviso.textContent = err.message;
        aviso.className = 'msg error';
      }
    });
    dlg.addEventListener('close', function () { dlg.remove(); });
    document.body.appendChild(dlg);
    dlg.showModal();
    return form;
  }

  // ---------- Clientes y proyectos ----------
  async function leerClientes() {
    var r = await Promise.all([
      pedir(db.from('clientes').select('id,lead_id')),
      pedir(db.from('proyectos_detalle').select('*').order('created_at', { ascending: false })),
      pedir(db.from('leads').select('id,nombre,empresa,correo,telefono,estado,monto_estimado').eq('estado', 'ganado'))
    ]);
    var clientes = r[0], proyectos = r[1], ganados = r[2];
    // Un cliente podría haber cambiado de etapa después: su nombre se busca aparte.
    var faltan = clientes.map(function (c) { return c.lead_id; }).filter(function (id) { return !ganados.some(function (l) { return l.id === id; }); });
    var otros = faltan.length ? await pedir(db.from('leads').select('id,nombre,empresa,correo,telefono,estado,monto_estimado').in('id', faltan)) : [];
    clientes.forEach(function (c) { c.lead = ganados.concat(otros).find(function (l) { return l.id === c.lead_id; }); });
    clientes = clientes.filter(function (c) { return c.lead; }).sort(function (a, b) { return quien(a.lead).localeCompare(quien(b.lead), 'es'); });
    return {
      clientes: clientes, proyectos: proyectos,
      porPasar: ganados.filter(function (l) {
        return !clientes.some(function (c) { return c.lead_id === l.id; }) && !proyectos.some(function (p) { return p.lead_id === l.id; });
      })
    };
  }

  function filaProyecto(p) {
    var atrasada = p.proxima_fecha && p.proxima_fecha < hoy() && p.etapa !== 'cerrado' && !p.pausado;
    return el('li', { class: 'cl-fila' }, [
      el('div', { class: 'cl-texto' }, [
        el('a', { class: 'nombre', href: '#/proyecto/' + p.id, text: p.nombre }), ' ',
        el('span', { class: 'badge cl-t-' + p.etapa, text: p.pausado ? 'Pausado' : etapa(p.etapa) }),
        el('p', { class: atrasada ? 'vencida' : 'muted', text: p.proxima_entrega
          ? 'Próxima entrega: ' + p.proxima_entrega + ', ' + fecha(p.proxima_fecha) + (atrasada ? ' (atrasada)' : '')
          : (p.entregas ? 'Entregas completas' : 'Sin entregas definidas') })
      ]),
      el('div', { class: 'cl-cifra' }, [
        el('strong', { text: pesos(p.por_cobrar) }),
        el('span', { class: Number(p.vencido) ? 'vencida' : 'muted', text: Number(p.vencido) ? pesos(p.vencido) + ' vencido' : 'por cobrar' })
      ])
    ]);
  }

  async function vistaClientes(leadId) {
    var d = await leerClientes();
    var nodos = [];
    if (d.porPasar.length) {
      nodos.push(el('section', { class: 'card cl-aviso cl-bloque' }, [
        el('h2', { text: 'Ganados por pasar a cliente' }),
        el('p', { class: 'muted', text: 'Sus datos y socios ya están guardados. Solo falta crear el proyecto.' }),
        el('ul', { class: 'lista' }, d.porPasar.map(function (l) {
          return el('li', { class: 'cl-fila' }, [
            el('div', { class: 'cl-texto' }, [el('a', { class: 'nombre', href: '/panel/#/lead/' + l.id, text: quien(l) })]),
            boton('Pasar a cliente', function () { nuevoProyecto(l, null, d.clientes); }, 'btn btn-sm')
          ]);
        }))
      ]));
    }
    var clientes = leadId ? d.clientes.filter(function (c) {
      return c.lead_id === leadId || d.proyectos.some(function (p) { return p.cliente_id === c.id && p.lead_id === leadId; });
    }) : d.clientes;
    if (leadId && clientes.length) nodos.push(el('a', { class: 'volver', href: '#/', text: '← Ver todos los clientes' }));
    if (!d.clientes.length && !d.porPasar.length) {
      nodos.push(el('section', { class: 'card' }, [
        el('h2', { text: 'Aún no tienes clientes' }),
        el('p', { class: 'muted', text: 'Cuando pases un lead a Ganado en el Embudo, aparecerá aquí para crear su proyecto. No tendrás que escribir sus datos de nuevo.' })
      ]));
    }
    (clientes.length ? clientes : d.clientes).forEach(function (c) {
      var suyos = d.proyectos.filter(function (p) { return p.cliente_id === c.id; });
      nodos.push(el('section', { class: 'card cl-bloque' }, [
        el('div', { class: 'card-head' }, [
          el('h2', null, [el('a', { href: '/panel/#/lead/' + c.lead_id, text: quien(c.lead), title: 'Ver ficha y datos de contacto' })]),
          boton('+ Nuevo proyecto', function () { nuevoProyecto(null, c, d.clientes); })
        ]),
        suyos.length ? el('ul', { class: 'lista' }, suyos.map(filaProyecto))
          : el('div', { class: 'cl-fila' }, [
            el('p', { class: 'muted', text: 'Sin proyectos.' }),
            cambio('Quitar de clientes', function () { return pedir(db.from('clientes').delete().eq('id', c.id)); }, 'Quitado de clientes. Su ficha sigue en el Listado.')
          ])
      ]));
    });
    return { nodos: nodos, despues: function () {
      var l = leadId && !clientes.length && d.porPasar.find(function (x) { return x.id === leadId; });
      if (l) nuevoProyecto(l, null, d.clientes);
    } };
  }

  // lead: negocio ganado que lo origina. cliente: agregar a uno existente.
  async function nuevoProyecto(lead, cliente, clientes) {
    mensaje('');
    var origen = lead ? lead.id : cliente.lead_id, cotizaciones;
    try {
      cotizaciones = await pedir(db.from('documentos_enviados').select('numero,monto,created_at').eq('lead_id', origen)
        .eq('plantilla', 'cotizacion').order('created_at', { ascending: false }));
    } catch (e) { mensaje('No se pudieron leer las cotizaciones: ' + e.message, 'error'); return; }
    // Aceptadas en línea (migración 0021). Si aún no existe esa vista, se usa la última enviada.
    var ac = await db.from('cotizaciones_estado').select('numero').eq('lead_id', origen).eq('estado', 'aceptada').order('created_at', { ascending: false });
    var aceptadas = (ac.data || []).map(function (c) { return c.numero; });
    var cot = selector('cotizacion', [['', 'Sin cotización']].concat(cotizaciones.map(function (c) {
      return [c.numero, 'N° ' + c.numero + ' · ' + pesos(c.monto) + (aceptadas.indexOf(c.numero) >= 0 ? ' · aceptada' : '')];
    })), lead && cotizaciones.length ? aceptadas[0] || cotizaciones[0].numero : '');
    var monto = entrada('monto', '', Object.assign({ required: '' }, PESOS));
    function tomarMonto() {
      var c = cotizaciones.find(function (x) { return x.numero === cot.value; });
      if (c) monto.value = Number(c.monto) || '';
    }
    tomarMonto();
    if (!monto.value && lead) monto.value = lead.monto_estimado || '';
    cot.addEventListener('change', tomarMonto);
    var destino = lead && clientes.length
      ? selector('cliente', [['', 'Cliente nuevo: ' + quien(lead)]].concat(clientes.map(function (c) { return [c.id, 'Ya es cliente: ' + quien(c.lead)]; })))
      : null;
    var filas = ENTREGAS_TIPO.map(function (t) {
      return el('div', { class: 'cl-entrega' }, [
        entrada('entrega', t, { maxlength: '200', 'aria-label': 'Entrega' }), entrada('entrega_fecha', '', { type: 'date', 'aria-label': 'Fecha de ' + t })
      ]);
    });
    ventana(lead ? 'Pasar a cliente' : 'Nuevo proyecto', [
      el('p', { class: 'muted', text: quien(lead || cliente.lead) }),
      destino && campo('Cliente', destino),
      campo('Nombre del proyecto', entrada('nombre', lead ? 'Sistema comercial a medida' : '', { required: '', maxlength: '160' })),
      cotizaciones.length ? campo('Cotización de origen', cot) : null,
      el('div', { class: 'fila2' }, [campo('Valor del proyecto (CLP)', monto), campo('IVA', selector('modo', MODOS_IVA))]),
      el('p', { class: 'muted ayuda', text: 'Sin contar mensualidades: esas se agregan después, en el proyecto.' }),
      campo('Fecha de inicio', entrada('inicio', hoy(), { type: 'date' })),
      el('fieldset', null, [el('legend', { text: 'Entregas y fecha comprometida (puedes cambiarlas o dejarlas vacías)' })].concat(filas))
    ].filter(Boolean), 'Crear proyecto', async function (f) {
      var v = separarIva(Number(monto.value) || 0, f.modo.value);
      var id = await pedir(db.rpc('crear_proyecto', {
        p_nombre: f.nombre.value.trim(), p_lead: lead ? lead.id : null,
        p_cliente: lead ? (destino && destino.value) || null : cliente.id,
        p_cotizacion: cot.value || null, p_neto: v.neto, p_iva: v.iva, p_inicio: f.inicio.value || null,
        p_entregas: filas.map(function (x) { return { nombre: x.children[0].value.trim(), fecha: x.children[1].value || null }; })
      }));
      history.replaceState(null, '', '#/proyecto/' + id);
      return 'Proyecto creado. Ahora programa sus cuotas.';
    });
  }

  // ---------- Proyecto ----------
  async function vistaProyecto(id) {
    var r = await Promise.all([
      pedir(db.from('proyectos_detalle').select('*').eq('id', id).maybeSingle()),
      pedir(db.from('entregas').select('*').eq('proyecto_id', id).order('orden').order('created_at')),
      leerCobros(id)
    ]);
    var p = r[0], entregas = r[1], cobros = r[2];
    if (!p) return { nodos: [el('p', { text: 'Este proyecto no existe o fue eliminado.' }), el('a', { href: '#/', text: 'Ver clientes' })] };
    return { nodos: [
      el('a', { class: 'volver', href: '#/', text: '← Clientes y proyectos' }),
      el('div', { class: 'ficha-head' }, [
        el('h1', { text: p.nombre }),
        el('span', { class: 'badge cl-t-' + p.etapa, text: p.pausado ? 'Pausado' : etapa(p.etapa) })
      ]),
      el('p', { class: 'sub' }, [
        el('a', { href: '/panel/#/lead/' + p.cliente_lead_id, text: quien(p) }),
        (p.contactos_adicionales || []).length ? ' · socios: ' + p.contactos_adicionales.map(function (s) { return s.nombre; }).join(', ') : null,
        p.cotizacion ? ' · cotización N° ' + p.cotizacion : null
      ]),
      el('div', { class: 'ficha' }, [
        el('div', { class: 'lateral' }, [seccionCobros(p, cobros), seccionDatos(p, cobros)]),
        seccionEntregas(p, entregas)
      ])
    ] };
  }

  function seccionEntregas(p, entregas) {
    var form = el('form', { class: 'stack' }, [
      campo('Nueva entrega', entrada('nombre', '', { required: '', maxlength: '200' })),
      campo('Fecha comprometida', entrada('fecha', '', { type: 'date' })),
      el('button', { type: 'submit', class: 'btn btn-sm', text: 'Agregar' })
    ]);
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = form.querySelector('button');
      b.disabled = true;
      try {
        await pedir(db.from('entregas').insert({
          proyecto_id: p.id, nombre: form.nombre.value.trim(), fecha: form.fecha.value || null,
          orden: entregas.reduce(function (m, x) { return Math.max(m, x.orden); }, 0) + 1
        }));
        await enrutar();
        mensaje('Entrega agregada.', 'ok');
        avisarMenu();
      } catch (err) { b.disabled = false; mensaje('No se pudo guardar: ' + err.message, 'error'); }
    });
    return el('section', { class: 'card' }, [
      el('h2', { text: 'Entregas (' + p.hechas + ' de ' + p.entregas + ')' }),
      el('ul', { class: 'lista cl-bloque' }, entregas.map(function (x) {
        var atrasada = !x.entregada_el && x.fecha && x.fecha < hoy();
        return el('li', { class: x.entregada_el ? 'cl-hecha' : null }, [
          el('span', { class: 'nombre', text: x.nombre }),
          el('p', { class: atrasada ? 'vencida' : 'muted', text: x.entregada_el ? 'Entregada el ' + fecha(x.entregada_el)
            : (x.fecha ? 'Comprometida para el ' + fecha(x.fecha) + (atrasada ? ' (atrasada)' : '') : 'Sin fecha') }),
          el('div', { class: 'cl-botones' }, [
            x.entregada_el
              ? cambio('Volver a pendiente', function () { return pedir(db.from('entregas').update({ entregada_el: null }).eq('id', x.id)); }, 'Entrega pendiente otra vez.')
              : cambio('Marcar entregada', function () { return pedir(db.from('entregas').update({ entregada_el: hoy() }).eq('id', x.id)); }, 'Entrega marcada.'),
            boton('Editar', function () { editarEntrega(x); })
          ])
        ]);
      })),
      form
    ]);
  }

  function editarEntrega(x) {
    var form = ventana('Editar entrega', [
      campo('Entrega', entrada('nombre', x.nombre, { required: '', maxlength: '200' })),
      campo('Fecha comprometida', entrada('fecha', x.fecha, { type: 'date' })),
      campo('Entregada el', entrada('entregada', x.entregada_el, { type: 'date', max: hoy() }))
    ], 'Guardar', async function (f) {
      await pedir(db.from('entregas').update({ nombre: f.nombre.value.trim(), fecha: f.fecha.value || null, entregada_el: f.entregada.value || null }).eq('id', x.id));
      return 'Entrega actualizada.';
    });
    form.querySelector('.acciones').appendChild(cambio('Eliminar', async function () {
      await pedir(db.from('entregas').delete().eq('id', x.id));
      form.parentNode.close();
    }, 'Entrega eliminada.'));
  }

  function seccionDatos(p, cobros) {
    var modo = Number(p.iva) ? 'sumar' : 'no', modoM = Number(p.mensualidad_iva) ? 'sumar' : 'no';
    var pausado = el('input', { type: 'checkbox', name: 'pausado' });
    pausado.checked = p.pausado;
    var notas = el('textarea', { name: 'descripcion', rows: '3', maxlength: '5000' });
    notas.value = p.descripcion || '';
    var form = el('form', { class: 'grid-form' }, [
      el('fieldset', null, [
        el('legend', { text: 'Datos del proyecto' }),
        campo('Nombre', entrada('nombre', p.nombre, { required: '', maxlength: '160' }), 'span2'),
        campo('Etapa', selector('etapa', ETAPAS, p.etapa)),
        campo('Fecha de inicio', entrada('inicio', p.fecha_inicio, { type: 'date' })),
        campo('Valor del proyecto (CLP)', entrada('monto', Number(p.neto), Object.assign({ required: '' }, PESOS))),
        campo('IVA', selector('modo', MODOS_IVA, modo)),
        el('label', { class: 'check span2' }, [pausado, 'Pausado (sin avisos de entregas ni mensualidades nuevas)']),
        campo('Notas', notas, 'span2')
      ]),
      el('fieldset', null, [
        el('legend', { text: 'Mensualidad' }),
        el('p', { class: 'muted span2 ayuda', text: 'Para sistemas en mantención. Cada cobro aparece solo, 30 días antes de vencer. Déjala en 0 si no corresponde. Un cambio de valor se aplica a las que aún no se crean.' }),
        campo('Monto mensual (CLP)', entrada('mensual', Number(p.mensualidad_neto), PESOS)),
        campo('IVA', selector('modo_m', MODOS_IVA, modoM)),
        campo('Primer vencimiento', entrada('desde', p.mensualidad_desde, { type: 'date' })),
        campo('Hasta (opcional)', entrada('hasta', p.mensualidad_hasta, { type: 'date' }))
      ]),
      el('div', { class: 'acciones' }, [el('button', { type: 'submit', class: 'btn btn-sm', text: 'Guardar cambios' })])
    ]);
    var aviso = el('span', { class: 'msg', role: 'status' });
    form.querySelector('.acciones').appendChild(aviso);
    function fallo(t) { aviso.textContent = t; aviso.className = 'msg error'; }
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var v = separarIva(Number(form.monto.value) || 0, form.modo.value);
      var m = separarIva(Number(form.mensual.value) || 0, form.modo_m.value);
      if (m.neto && !form.desde.value) { fallo('Indica el primer vencimiento de la mensualidad.'); form.desde.focus(); return; }
      var b = form.querySelector('button[type="submit"]');
      b.disabled = true;
      aviso.className = 'msg';
      aviso.textContent = 'Guardando…';
      try {
        await pedir(db.from('proyectos').update({
          nombre: form.nombre.value.trim(), etapa: form.etapa.value, pausado: pausado.checked, fecha_inicio: form.inicio.value || null,
          descripcion: notas.value.trim() || null, neto: v.neto, iva: v.iva,
          mensualidad_neto: m.neto, mensualidad_iva: m.iva, mensualidad_desde: form.desde.value || null, mensualidad_hasta: form.hasta.value || null
        }).eq('id', p.id));
        var n = await pedir(db.rpc('generar_mensualidades', { p_proyecto: p.id }));
        await enrutar();
        mensaje('Cambios guardados.' + (n ? ' Se ' + (n === 1 ? 'creó 1 mensualidad' : 'crearon ' + n + ' mensualidades') + ' por cobrar.' : ''), 'ok');
        window.scrollTo(0, 0);
        avisarMenu();
      } catch (err) { b.disabled = false; fallo(err.message); }
    });
    // Con pagos registrados el proyecto se conserva: se cierra, no se elimina.
    if (!cobros.some(function (c) { return c.abonos.length; })) {
      form.querySelector('.acciones').appendChild(boton('Eliminar proyecto', function () {
        ventana('Eliminar proyecto', [el('p', { text: '¿Eliminar "' + p.nombre + '" con sus entregas y cobros programados? No se puede deshacer.' })], 'Eliminar definitivamente', async function () {
          await pedir(db.from('proyectos').delete().eq('id', p.id));
          history.replaceState(null, '', '#/');
          return 'Proyecto eliminado.';
        });
      }, 'btn-link btn-peligro'));
    }
    return el('section', { class: 'card' }, [form]);
  }

  // ---------- Cobros ----------
  async function leerCobros(proyecto) {
    var q = db.from('cobros_detalle').select('*').order('vencimiento').order('created_at');
    var cobros = await pedir(proyecto ? q.eq('proyecto_id', proyecto) : q.gt('saldo', 0).eq('anulado', false));
    var pagos = cobros.length ? await pedir(db.from('abonos').select('*').in('cobro_id', cobros.map(function (c) { return c.id; })).order('fecha')) : [];
    cobros.forEach(function (c) { c.abonos = pagos.filter(function (a) { return a.cobro_id === c.id; }); });
    return cobros;
  }

  function filaCobro(c, conCliente) {
    var pendiente = c.estado === 'vencido' || c.estado === 'por_vencer';
    var parcial = pendiente && Number(c.abonado) > 0;
    var datos = [
      (c.vencimiento < hoy() ? 'Venció el ' : 'Vence el ') + fecha(c.vencimiento),
      c.dias_mora > 0 ? plural(c.dias_mora, 'día de mora', 'días de mora') : null,
      c.referencia ? 'documento ' + c.referencia : null,
      pendiente && c.recordado_el ? 'recordado el ' + fmtFecha.format(new Date(c.recordado_el)) : null
    ].filter(Boolean).join(' · ');
    return el('li', { class: c.anulado ? 'cl-anulado' : null }, [
      el('div', { class: 'cl-fila' }, [
        el('div', { class: 'cl-texto' }, [
          el('span', { class: 'nombre', text: c.concepto }), ' ',
          el('span', { class: 'badge cl-e-' + c.estado, text: ESTADOS_COBRO[c.estado] + (parcial ? ' · pago parcial' : '') }),
          conCliente ? el('p', null, [el('a', { href: '#/proyecto/' + c.proyecto_id, text: quien(c) + ' · ' + c.proyecto })]) : null,
          el('p', { class: c.estado === 'vencido' ? 'vencida' : 'muted', text: datos })
        ]),
        el('div', { class: 'cl-cifra' }, [
          el('strong', { text: pesos(pendiente ? c.saldo : c.total) }),
          el('span', { class: 'muted', text: parcial ? 'saldo de ' + pesos(c.total) : (Number(c.iva) ? 'con IVA, neto ' + pesos(c.neto) : 'sin IVA') })
        ])
      ]),
      c.abonos.length ? el('ul', { class: 'cl-abonos' }, c.abonos.map(function (a) {
        return el('li', null, [
          'Pago del ' + fecha(a.fecha) + ': ' + pesos(a.monto) + (Number(a.retencion) ? ' + ' + pesos(a.retencion) + ' retenidos' : '') + (a.nota ? ' · ' + a.nota : ''),
          boton('Quitar', function () {
            ventana('Quitar pago', [el('p', { text: '¿Quitar el pago de ' + pesos(a.monto) + ' del ' + fecha(a.fecha) + '? El saldo vuelve a quedar pendiente.' })], 'Quitar pago', async function () {
              await pedir(db.from('abonos').delete().eq('id', a.id));
              return 'Pago quitado.';
            });
          })
        ]);
      })) : null,
      el('div', { class: 'cl-botones' }, pendiente
        ? [boton('Registrar pago', function () { registrarPago(c); }), boton('Preparar recordatorio', function () { recordar(c); }), boton('Editar', function () { editarCobro(c); })]
        : (c.anulado ? [cambio('Reactivar', function () { return pedir(db.from('cobros').update({ anulado: false }).eq('id', c.id)); }, 'Cobro activo otra vez.')] : []))
    ]);
  }

  function seccionCobros(p, cobros) {
    var cuotas = cobros.filter(function (c) { return c.tipo === 'cuota' && !c.anulado; });
    var falta = { neto: Number(p.neto) - suma(cuotas, 'neto'), iva: Number(p.iva) - suma(cuotas, 'iva') };
    var porProgramar = falta.neto + falta.iva;
    var vigentes = cobros.filter(function (c) { return !c.anulado; });
    return el('section', { class: 'card' }, [
      el('div', { class: 'card-head' }, [el('h2', { text: 'Cobros' }), boton('+ Otro cobro', function () { nuevoCobro(p); })]),
      el('p', { class: 'sub', text: 'Valor del proyecto: ' + montoTexto(p.neto, p.iva) + '. Pagado: ' + pesos(suma(vigentes, 'abonado')) + '. Por cobrar: ' + pesos(p.por_cobrar) +
        (Number(p.vencido) ? ', de ello vencido ' + pesos(p.vencido) : '') + '.' }),
      porProgramar > 0 && falta.neto > 0 && falta.iva >= 0 ? el('div', { class: 'duplicados cl-fila' }, [
        el('span', { text: 'Faltan ' + pesos(porProgramar) + ' por programar en cuotas.' }),
        boton('Programar cuotas', function () { programarCuotas(p, falta, cuotas.length); }, 'btn btn-sm')
      ]) : null,
      porProgramar < 0 ? el('p', { class: 'duplicados', text: 'Las cuotas suman ' + pesos(-porProgramar) + ' más que el valor del proyecto. Revisa si corresponde.' }) : null,
      cobros.length ? el('ul', { class: 'lista' }, cobros.map(function (c) { return filaCobro(c); })) : null
    ]);
  }

  function programarCuotas(p, falta, previas) {
    var opciones = [['mitades', '50% al inicio y 50% a la entrega'], ['1', 'Un solo pago']];
    for (var i = 2; i <= 12; i++) opciones.push([String(i), i + ' cuotas mensuales iguales']);
    var forma = selector('forma', opciones, 'mitades');
    var primera = entrada('primera', p.fecha_inicio && p.fecha_inicio > hoy() ? p.fecha_inicio : hoy(), { type: 'date', required: '' });
    var segunda = entrada('segunda', sumarMeses(primera.value, 1), { type: 'date', required: '' });
    var campoSegunda = campo('Vencimiento del segundo pago', segunda);
    var resumen = el('p', { class: 'muted ayuda' });
    function plan() {
      var n = forma.value === 'mitades' ? 2 : Number(forma.value), lista = [];
      var netoBase = Math.floor(falta.neto / n), ivaBase = Math.floor(falta.iva / n);
      for (var k = 0; k < n; k++) {
        var ultima = k === n - 1; // la última absorbe el redondeo
        lista.push({
          proyecto_id: p.id, tipo: 'cuota', concepto: n === 1 && !previas ? 'Pago único' : 'Cuota ' + (previas + k + 1) + ' de ' + (previas + n),
          neto: ultima ? falta.neto - netoBase * k : netoBase, iva: ultima ? falta.iva - ivaBase * k : ivaBase,
          vencimiento: forma.value === 'mitades' && k === 1 ? segunda.value : sumarMeses(primera.value, k)
        });
      }
      return lista;
    }
    function pintar() {
      campoSegunda.hidden = forma.value !== 'mitades';
      segunda.required = forma.value === 'mitades';
      if (!primera.value || (segunda.required && !segunda.value)) { resumen.textContent = ''; return; }
      resumen.textContent = plan().map(function (c) { return pesos(c.neto + c.iva) + ' el ' + fecha(c.vencimiento); }).join('; ') + '.';
    }
    [forma, primera, segunda].forEach(function (x) { x.addEventListener('input', pintar); });
    ventana('Programar cuotas', [
      el('p', { class: 'muted', text: 'Por programar: ' + montoTexto(falta.neto, falta.iva) + '.' }),
      campo('Forma de pago', forma), campo('Primer vencimiento', primera), campoSegunda, resumen
    ], 'Crear cuotas', async function () {
      await pedir(db.from('cobros').insert(plan()));
      return 'Cuotas creadas.';
    });
    pintar();
  }

  function camposCobro(c) {
    return [
      campo('Concepto', entrada('concepto', c.concepto, { required: '', maxlength: '200' })),
      el('div', { class: 'fila2' }, [
        campo('Monto (CLP)', entrada('monto', c.neto == null ? '' : Number(c.neto), Object.assign({}, PESOS, { required: '', min: '1' }))),
        campo('IVA', selector('modo', MODOS_IVA, Number(c.iva) ? 'sumar' : 'no'))
      ]),
      campo('Vencimiento', entrada('vencimiento', c.vencimiento, { type: 'date', required: '' })),
      campo('N° de boleta o factura (opcional)', entrada('referencia', c.referencia, { maxlength: '60' }))
    ];
  }
  function leerCobro(f) {
    return Object.assign(separarIva(Number(f.monto.value), f.modo.value), {
      concepto: f.concepto.value.trim(), vencimiento: f.vencimiento.value, referencia: f.referencia.value.trim() || null
    });
  }
  function nuevoCobro(p) {
    ventana('Nuevo cobro', camposCobro({ iva: p.iva, vencimiento: hoy() }), 'Crear cobro', async function (f) {
      await pedir(db.from('cobros').insert(Object.assign({ proyecto_id: p.id, tipo: 'cuota' }, leerCobro(f))));
      return 'Cobro creado.';
    });
  }
  function editarCobro(c) {
    var form = ventana('Editar cobro', camposCobro(c), 'Guardar', async function (f) {
      await pedir(db.from('cobros').update(leerCobro(f)).eq('id', c.id));
      return 'Cobro actualizado.';
    });
    if (!c.abonos.length) {
      form.querySelector('.acciones').appendChild(cambio('Anular cobro', async function () {
        await pedir(db.from('cobros').update({ anulado: true }).eq('id', c.id));
        form.parentNode.close();
      }, 'Cobro anulado. Puedes reactivarlo desde el proyecto.'));
    }
  }

  function registrarPago(c) {
    var saldo = Number(c.saldo);
    ventana('Registrar pago', [
      el('p', { class: 'muted', text: c.concepto + ' · saldo ' + pesos(saldo) }),
      campo('Monto recibido (CLP)', entrada('monto', saldo, Object.assign({}, PESOS, { required: '', max: String(saldo) }))),
      campo('Fecha del pago', entrada('fecha', hoy(), { type: 'date', required: '', max: hoy() })),
      campo('Retención del cliente (opcional)', entrada('retencion', '', Object.assign({}, PESOS, { max: String(saldo) }))),
      el('p', { class: 'muted ayuda', text: 'Si el cliente descontó la retención de una boleta de honorarios, anota aquí ese monto y arriba lo que llegó a tu cuenta. Ambos rebajan el saldo.' }),
      campo('Nota (opcional)', entrada('nota', '', { maxlength: '300' }))
    ], 'Guardar pago', async function (f) {
      var monto = Number(f.monto.value) || 0, retencion = Number(f.retencion.value) || 0;
      if (!(monto + retencion)) throw new Error('Indica el monto recibido.');
      await pedir(db.from('abonos').insert({ cobro_id: c.id, fecha: f.fecha.value, monto: monto, retencion: retencion, nota: f.nota.value.trim() || null }));
      var resto = saldo - monto - retencion;
      return resto ? 'Pago guardado. Quedan ' + pesos(resto) + ' por cobrar.' : 'Pago guardado. Este cobro quedó al día.';
    });
  }

  // Borrador del recordatorio: Felipe lo revisa y lo envía desde su correo.
  function recordar(c) {
    var vencido = c.estado === 'vencido';
    var texto = 'Hola ' + c.nombre.split(' ')[0] + ',\n\n' +
      (vencido
        ? 'Te escribo por el pago de "' + c.concepto + '" del proyecto ' + c.proyecto + ', que venció el ' + fecha(c.vencimiento) + '. El saldo pendiente es de ' + pesos(c.saldo) + '.\n\n¿Me confirmas la fecha en que podrán pagarlo? Si ya lo hicieron, envíame el comprobante para registrarlo.'
        : 'Te recuerdo que el ' + fecha(c.vencimiento) + ' vence "' + c.concepto + '" del proyecto ' + c.proyecto + ', por ' + pesos(c.saldo) + '.\n\nSi necesitas algún dato para el pago, respóndeme este correo.') +
      '\n\nSaludos,\nFelipe Rodríguez\nConsultor Senior\nHito Zero';
    var asunto = entrada('asunto', (vencido ? 'Pago pendiente' : 'Próximo vencimiento') + ': ' + c.concepto + ' · Hito Zero', { maxlength: '200' });
    var area = el('textarea', { name: 'texto', rows: '11' });
    area.value = texto;
    var abrir = el('a', { class: 'btn-link', target: '_blank', rel: 'noopener', text: 'Abrir en mi correo' });
    abrir.addEventListener('click', function () {
      abrir.href = 'mailto:' + encodeURIComponent(c.correo) + '?subject=' + encodeURIComponent(asunto.value) + '&body=' + encodeURIComponent(area.value.replace(/\n/g, '\r\n'));
    });
    abrir.href = '#';
    var copiar = boton('Copiar texto', function () {
      navigator.clipboard.writeText(area.value).then(function () { copiar.textContent = 'Copiado'; }, function () { area.select(); });
    });
    ventana('Recordatorio de pago', [
      el('p', { class: 'muted', text: 'Es un borrador: no se envía solo. ' + (c.correo ? 'Para: ' + c.correo : 'Este cliente no tiene correo guardado.') }),
      campo('Asunto', asunto), campo('Mensaje', area),
      el('div', { class: 'cl-botones' }, [
        c.correo ? abrir : null, copiar,
        el('a', { class: 'btn-link', href: '/panel/#/lead/' + c.lead_id + '/whatsapp', text: 'Ir a su WhatsApp' })
      ])
    ], 'Ya lo envié', async function () {
      var ahora = new Date();
      await pedir(db.from('cobros').update({ recordado_el: ahora.toISOString() }).eq('id', c.id));
      // La alerta descansa 3 días para no insistir de inmediato.
      await pedir(db.from('alertas_pospuestas').upsert({
        clave: (vencido ? 'cobro_vencido:' : 'cobro_por_vencer:') + c.proyecto_id + ':' + c.id + ':' + c.vencimiento,
        hasta: new Date(+ahora + 3 * 86400000).toISOString()
      }));
      return 'Anotado. Si sigue pendiente, te avisaremos en 3 días.';
    });
  }

  async function vistaCobros() {
    var r = await Promise.all([leerCobros(), pedir(db.from('abonos').select('monto').gte('fecha', hoy().slice(0, 8) + '01'))]);
    var cobros = r[0], en30 = new Date(Date.parse(hoy() + 'T12:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
    var vencidos = cobros.filter(function (c) { return c.estado === 'vencido'; });
    var proximos = cobros.filter(function (c) { return c.estado === 'por_vencer' && c.vencimiento <= en30; });
    var despues = cobros.filter(function (c) { return c.vencimiento > en30; });
    function kpi(t, v, nota, rojo) {
      return el('article', { class: 'kpi' }, [el('h3', { text: t }), el('p', { class: 'kpi-valor' + (rojo ? ' cl-rojo' : ''), text: pesos(v) }), el('p', { class: 'kpi-nota', text: nota })]);
    }
    function grupo(t, lista) {
      return lista.length ? el('section', { class: 'card cl-bloque' }, [
        el('h2', { text: t + ' (' + lista.length + ')' }),
        el('ul', { class: 'lista' }, lista.map(function (c) { return filaCobro(c, true); }))
      ]) : null;
    }
    var total = suma(cobros, 'saldo');
    return { nodos: [
      el('section', { class: 'kpis cl-kpis', 'aria-label': 'Indicadores de cobro' }, [
        kpi('Por cobrar', total, plural(cobros.length, 'cobro pendiente', 'cobros pendientes')),
        kpi('Vencido', suma(vencidos, 'saldo'), total ? Math.round(suma(vencidos, 'saldo') / total * 100) + '% de la cartera' : 'Sin cartera', vencidos.length),
        kpi('Vence en 30 días', suma(proximos, 'saldo'), plural(proximos.length, 'cobro', 'cobros')),
        kpi('Recibido este mes', suma(r[1], 'monto'), 'Sin contar retenciones')
      ]),
      cobros.length ? el('section', { class: 'card cl-bloque' }, [
        el('h2', { text: 'Cartera por días de mora' }),
        el('div', { class: 'barras', role: 'list' }, TRAMOS.map(function (t) {
          var monto = suma(cobros.filter(function (c) { return c.dias_mora >= t[1] && c.dias_mora <= t[2]; }), 'saldo');
          return el('div', { class: 'barra-fila', role: 'listitem' }, [
            el('span', { class: 'barra-etiqueta', text: t[0], title: t[0] }),
            el('span', { class: 'barra-pista' }, [el('span', { class: 'barra-valor', style: 'width:' + (monto ? Math.max(2, Math.round(monto / total * 100)) : 0) + '%' })]),
            el('span', { class: 'barra-num', text: pesos(monto) })
          ]);
        }))
      ]) : el('section', { class: 'card' }, [
        el('h2', { text: 'Sin cobros pendientes' }),
        el('p', { class: 'muted', text: 'Las cuotas y mensualidades se programan dentro de cada proyecto.' })
      ]),
      grupo('Vencidos', vencidos), grupo('Vencen en los próximos 30 días', proximos), grupo('Más adelante', despues)
    ].filter(Boolean) };
  }

  // ---------- Rutas ----------
  async function enrutar() {
    var id = ++vuelta, h = location.hash, m;
    var cobros = h === '#/cobros';
    $('tab-clientes').classList.toggle('activo', !cobros);
    $('tab-cobros').classList.toggle('activo', cobros);
    var v;
    try {
      if (cobros) v = await vistaCobros();
      else if ((m = h.match(/^#\/proyecto\/([0-9a-f-]{36})$/i))) v = await vistaProyecto(m[1]);
      else v = await vistaClientes((h.match(/^#\/lead\/([0-9a-f-]{36})$/i) || [])[1]);
    } catch (e) {
      if (id === vuelta) { $('contenido').textContent = ''; mensaje('No se pudieron cargar los datos: ' + e.message, 'error'); }
      return;
    }
    if (id !== vuelta) return;
    $('contenido').textContent = '';
    v.nodos.forEach(function (n) { $('contenido').appendChild(n); });
    if (v.despues) v.despues();
  }
  window.addEventListener('hashchange', function () { mensaje(''); enrutar(); window.scrollTo(0, 0); });

  // ---------- Inicio ----------
  async function iniciar() {
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) { location.replace('/panel/'); return; }
    var admin = await db.from('administradores').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (admin.error || !admin.data) { location.replace('/panel/'); return; }
    $('usuario').textContent = session.user.email;
    $('cargando').hidden = true;
    $('vista').hidden = false;
    await enrutar();
  }
  $('btn-salir').addEventListener('click', async function () { await db.auth.signOut(); location.replace('/panel/'); });
  db.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') location.replace('/panel/'); });
  iniciar().catch(function (e) {
    $('cargando').hidden = true;
    $('vista').hidden = false;
    mensaje('Error al cargar: ' + e.message, 'error');
  });
})();
