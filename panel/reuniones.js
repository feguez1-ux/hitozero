// Reuniones de un lead: resumen destacado al abrir la ficha, formulario para anotarlo e historial.
// El guardado lo hace guardar_resumen_reunion() en la base (migración 0022), que también deja el
// próximo paso como próxima acción del lead. Lo usa panel/panel.js.
// Uso: var rs = crearReuniones({ db, el, fechaHora, fechaSimple, hoyYMD, textoError, usuario, alGuardar });
//      rs.cargar(lead); rs.abrir(); rs.ocultar();
window.crearReuniones = function (op) {
  'use strict';

  var db = op.db, el = op.el;
  var $ = function (id) { return document.getElementById(id); };
  var dlg = $('dlg-reunion'), form = $('form-resumen');
  var ESTADOS = { cancelada: 'Cancelada', realizada: 'Realizada', no_asistio: 'No asistió' };
  var CAMPOS = ['notas', 'resultado', 'acuerdos', 'siguiente_paso', 'fecha_siguiente_paso'];
  var MAX_COMPROMISOS = 20;
  var lead = null, reuniones = [], editando = null, borrador = null;

  function mensaje(id, texto, tipo) {
    $(id).textContent = texto || '';
    $(id).className = 'msg' + (tipo ? ' ' + tipo : '');
  }
  function tieneResumen(m) {
    return !!(m.resultado || m.acuerdos || m.siguiente_paso || m.notas || (m.compromisos || []).length);
  }
  // Ya ocurrió y falta anotar qué se acordó.
  function porAnotar(m) {
    return (m.estado === 'agendada' || m.estado === 'realizada') && new Date(m.fecha) <= new Date() && !tieneResumen(m);
  }
  function tipoTexto(m) { return m.tipo === 'online' ? 'Online' : 'Presencial'; }

  // Valor de un campo datetime-local (hora del dispositivo).
  function local(fecha) {
    var f = new Date(fecha);
    return new Date(f.getTime() - f.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  // Tres días después; si cae en fin de semana, el lunes.
  function fechaSugerida() {
    var f = new Date(op.hoyYMD() + 'T12:00:00Z');
    f.setUTCDate(f.getUTCDate() + 3);
    if (f.getUTCDay() === 6) f.setUTCDate(f.getUTCDate() + 2);
    if (f.getUTCDay() === 0) f.setUTCDate(f.getUTCDate() + 1);
    return f.toISOString().slice(0, 10);
  }

  // ---------- Lectura ----------
  function ocultar() {
    lead = null;
    reuniones = [];
    $('ficha-reunion').hidden = true;
    $('reuniones').textContent = '';
    mensaje('resumen-msg', '');
    mensaje('reunion-msg', '');
    if (dlg.open) dlg.close();
  }

  async function cargar(nuevoLead) {
    lead = nuevoLead;
    var id = lead.id;
    var r = await db.from('reuniones').select('*').eq('lead_id', id).order('fecha', { ascending: false });
    if (!lead || lead.id !== id) return;
    var lista = $('reuniones');
    if (r.error) {
      lista.textContent = '';
      lista.appendChild(el('li', { text: op.textoError(r.error) }));
      return;
    }
    reuniones = r.data;
    pintar();
    ajustarAgendar();
  }

  function pintar() {
    pintarDestacado();
    var lista = $('reuniones');
    lista.textContent = '';
    if (!reuniones.length) lista.appendChild(el('li', { class: 'muted', text: 'Sin reuniones registradas.' }));
    reuniones.forEach(function (m) { lista.appendChild(filaHistorial(m)); });
  }

  // ---------- Compromisos ----------
  function filaCompromiso(m, i) {
    var c = m.compromisos[i], casilla = el('input', { type: 'checkbox' });
    casilla.checked = c.hecho;
    var atrasado = !c.hecho && c.fecha && c.fecha < op.hoyYMD();
    casilla.addEventListener('change', async function () {
      var nuevos = m.compromisos.map(function (x, j) { return j === i ? Object.assign({}, x, { hecho: casilla.checked }) : x; });
      casilla.disabled = true;
      var r = await db.from('reuniones').update({ compromisos: nuevos }).eq('id', m.id);
      if (r.error) {
        casilla.checked = !casilla.checked;
        casilla.disabled = false;
        mensaje('resumen-msg', op.textoError(r.error), 'error');
        return;
      }
      m.compromisos = nuevos;
      if (lead && lead.id === m.lead_id) pintar();
    });
    return el('li', { class: c.hecho ? 'hecho' : '' }, [el('label', { class: 'check' }, [
      casilla,
      el('span', null, [
        el('span', { class: 'cp-texto', text: c.texto }),
        el('span', { class: atrasado ? 'vencida' : 'muted', text: (c.responsable === 'cliente' ? 'Cliente' : 'Nosotros') +
          (c.fecha ? ' · ' + (atrasado ? 'vencido el ' : 'para el ') + op.fechaSimple(c.fecha) : '') })
      ])
    ])]);
  }
  function listaCompromisos(m, soloPendientes) {
    var filas = [];
    (m.compromisos || []).forEach(function (c, i) { if (!soloPendientes || !c.hecho) filas.push(filaCompromiso(m, i)); });
    return filas;
  }

  function dato(titulo, contenido, clase) {
    if (!contenido || (Array.isArray(contenido) && !contenido.length)) return null;
    return el('div', { class: 'rs-dato' + (clase ? ' ' + clase : '') }, [
      el('h3', { text: titulo }),
      Array.isArray(contenido) ? el('ul', { class: 'compromisos' }, contenido) : el('p', { text: contenido })
    ]);
  }
  function textoPaso(m) {
    return m.siguiente_paso ? m.siguiente_paso + (m.fecha_siguiente_paso ? ' · ' + op.fechaSimple(m.fecha_siguiente_paso) : '') : '';
  }
  function notasOriginales(m) {
    return m.notas ? el('details', { class: 'rs-notas' }, [el('summary', { text: 'Ver notas originales' }), el('p', { text: m.notas })]) : null;
  }
  function boton(texto, clase, hacer) {
    var b = el('button', { type: 'button', class: clase, text: texto });
    b.addEventListener('click', hacer);
    return b;
  }

  // ---------- Lo último acordado, arriba en la ficha ----------
  function pintarDestacado() {
    var caja = $('ficha-reunion'), cuerpo = $('resumen-cuerpo');
    var ultima = reuniones.find(function (m) { return tieneResumen(m) && m.estado !== 'cancelada'; });
    var pendiente = reuniones.find(porAnotar);
    if (ultima && pendiente && pendiente.fecha < ultima.fecha) pendiente = null;
    cuerpo.textContent = '';
    $('resumen-lead').textContent = lead.nombre + (lead.empresa ? ' · ' + lead.empresa : '');
    $('resumen-titulo').textContent = ultima ? 'Lo último acordado' : 'Reuniones';
    $('resumen-fecha').textContent = ultima ? op.fechaHora(ultima.fecha) + ' · ' + tipoTexto(ultima) : '';
    if (pendiente) {
      cuerpo.appendChild(el('p', { class: 'rs-pendiente', text: 'Falta anotar qué se acordó en la reunión del ' + op.fechaHora(pendiente.fecha) + '.' }));
    }
    if (ultima) {
      cuerpo.appendChild(el('div', { class: 'rs-datos' }, [
        dato('Próximo paso', textoPaso(ultima), 'rs-paso'),
        dato('De qué se trató', ultima.resultado),
        dato('Acuerdos', ultima.acuerdos),
        dato('Compromisos', listaCompromisos(ultima))
      ]));
      var anteriores = [];
      reuniones.forEach(function (m) { if (m !== ultima) anteriores = anteriores.concat(listaCompromisos(m, true)); });
      if (anteriores.length) cuerpo.appendChild(dato('Compromisos pendientes de reuniones anteriores', anteriores));
      var notas = notasOriginales(ultima);
      if (notas) cuerpo.appendChild(notas);
    } else if (!pendiente) {
      cuerpo.appendChild(el('p', { class: 'muted', text: 'Después de cada reunión, anota aquí qué se acordó. Lo verás siempre al abrir esta ficha.' }));
    }
    var acciones = $('resumen-acciones');
    acciones.textContent = '';
    if (ultima) acciones.appendChild(boton('Editar', 'btn-link', function () { abrir(ultima); }));
    acciones.appendChild(boton('Anotar reunión', 'btn btn-sm', function () { abrir(); }));
    caja.hidden = false;
  }

  // ---------- Historial ----------
  function filaHistorial(m) {
    var detalle = tipoTexto(m) + (ESTADOS[m.estado] ? ' · ' + ESTADOS[m.estado] : new Date(m.fecha) > new Date() ? ' · Agendada' : '') +
      (m.agendada_por === 'agente' ? ' · agendada por la asistente' : '') + (m.confirmada ? ' · confirmada' : '');
    var cabeza = [el('strong', { text: op.fechaHora(m.fecha) }), el('span', { class: 'muted', text: ' · ' + detalle })];
    if (tieneResumen(m)) {
      return el('li', null, [el('details', null, [
        el('summary', null, cabeza),
        dato('Próximo paso', textoPaso(m)),
        dato('De qué se trató', m.resultado),
        dato('Acuerdos', m.acuerdos),
        dato('Compromisos', listaCompromisos(m)),
        notasOriginales(m),
        boton('Editar', 'btn-link', function () { abrir(m); })
      ])]);
    }
    return el('li', null, [
      el('div', null, cabeza),
      m.meet_url && m.estado === 'agendada' ? el('p', null, [el('a', { href: m.meet_url, target: '_blank', rel: 'noopener', text: 'Abrir Google Meet' })]) : null,
      m.lugar ? el('p', null, [el('b', { text: 'Lugar: ' }), m.lugar]) : null,
      porAnotar(m) ? boton('Anotar qué se acordó', 'btn-link', function () { abrir(m); }) : null
    ]);
  }

  // ---------- Formulario ----------
  function filasCompromiso() { return Array.prototype.slice.call($('rs-compromisos').children); }
  function agregarCompromiso(c) {
    var texto = el('input', { maxlength: '250', 'data-campo': 'texto', placeholder: 'Ej.: enviar la propuesta' });
    var quien = el('select', { 'data-campo': 'responsable' }, [el('option', { value: 'nosotros', text: 'Nosotros' }), el('option', { value: 'cliente', text: 'Cliente' })]);
    var fecha = el('input', { type: 'date', 'data-campo': 'fecha' });
    if (c) { texto.value = c.texto; quien.value = c.responsable; fecha.value = c.fecha || ''; }
    var quitar = boton('Quitar', 'btn-link', function () { fila.remove(); actualizarBoton(); $('btn-compromiso').focus(); });
    var fila = el('div', { class: 'compromiso' }, [
      el('label', { class: 'cp-que' }, ['Compromiso', texto]), el('label', null, ['Responsable', quien]), el('label', null, ['Fecha', fecha]), quitar
    ]);
    fila.dataset.hecho = c && c.hecho ? '1' : '';
    $('rs-compromisos').appendChild(fila);
    actualizarBoton();
    return texto;
  }
  function actualizarBoton() { $('btn-compromiso').hidden = filasCompromiso().length >= MAX_COMPROMISOS; }
  function leerCompromisos() {
    return filasCompromiso().map(function (f) {
      var v = function (c) { return f.querySelector('[data-campo="' + c + '"]').value.trim(); };
      return { texto: v('texto'), responsable: v('responsable'), fecha: v('fecha') || null, hecho: !!f.dataset.hecho };
    }).filter(function (c) { return c.texto; });
  }
  $('btn-compromiso').addEventListener('click', function () { agregarCompromiso().focus(); });

  function leerFormulario() {
    var d = { fecha: form.fecha.value, tipo: form.tipo.value, compromisos: leerCompromisos() };
    CAMPOS.forEach(function (c) { d[c] = form[c].value.trim(); });
    return d;
  }
  function llenar(d) {
    form.fecha.value = d.fecha;
    form.tipo.value = d.tipo;
    CAMPOS.forEach(function (c) { form[c].value = d[c] || ''; });
    if (!form.fecha_siguiente_paso.value) form.fecha_siguiente_paso.value = fechaSugerida();
    $('rs-compromisos').textContent = '';
    (d.compromisos || []).forEach(agregarCompromiso);
    actualizarBoton();
  }
  function conContenido(d) {
    return !!(d.notas || d.resultado || d.acuerdos || d.siguiente_paso || d.compromisos.length);
  }

  // Muestra la reunión elegida (null = una que no estaba agendada).
  function elegir(m) {
    editando = m;
    form.fecha.value = local(m ? m.fecha : Date.now());
    form.tipo.value = m ? m.tipo : 'presencial';
  }

  // Sin reunión indicada, toma la última que quedó sin anotar; si no hay, crea una nueva.
  function abrir(m) {
    if (!lead) return;
    var sinAnotar = reuniones.filter(porAnotar);
    if (!m) m = sinAnotar[0] || null;
    var conResumen = !!m && tieneResumen(m);
    $('rs-titulo').textContent = conResumen ? 'Editar resumen' : 'Anotar reunión';
    $('rs-lead').textContent = lead.nombre + (lead.empresa ? ' · ' + lead.empresa : '');

    // La lista para elegir reunión aparece solo si hay alguna agendada sin anotar.
    var cual = form.cual;
    cual.textContent = '';
    sinAnotar.forEach(function (x) { cual.appendChild(el('option', { value: x.id, text: op.fechaHora(x.fecha) + ' · ' + tipoTexto(x) })); });
    cual.appendChild(el('option', { value: '', text: 'Otra reunión' }));
    $('rs-cual').hidden = conResumen || !sinAnotar.length;

    llenar(Object.assign({}, m || {}, { fecha: '', tipo: 'presencial' }));
    elegir(m);
    cual.value = m && !conResumen ? m.id : '';
    $('rs-ordenar').open = !conResumen;
    // Si cerró sin guardar, recupera lo que tenía escrito.
    if (borrador && borrador.lead === lead.id && borrador.id === (m ? m.id : null)) {
      editando = borrador.editando;
      cual.value = editando && !conResumen ? editando.id : '';
      llenar(borrador.datos);
    }
    var actual = lead.proxima_accion;
    $('rs-reemplaza').textContent = actual && !conResumen ? 'Reemplaza la próxima acción actual: ' + actual : '';
    mensaje('rs-msg', '');
    dlg.dataset.id = m ? m.id : '';
    dlg.returnValue = '';
    dlg.showModal();
    dlg.scrollTop = 0;
  }

  form.cual.addEventListener('change', function () {
    elegir(reuniones.find(function (m) { return m.id === form.cual.value; }) || null);
  });
  $('rs-cancelar').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('close', function () {
    if (dlg.returnValue === 'guardado') { borrador = null; return; }
    var d = leerFormulario();
    borrador = lead && conContenido(d) ? { lead: lead.id, id: dlg.dataset.id || null, editando: editando, datos: d } : null;
  });

  $('btn-ordenar').addEventListener('click', function () {
    var texto = form.notas.value.trim();
    if (!texto) { mensaje('rs-msg-orden', 'Pega o dicta tus notas primero.', 'error'); form.notas.focus(); return; }
    var antes = leerFormulario();
    var d = window.ordenarNotas(texto, { base: (antes.fecha || '').slice(0, 10) || op.hoyYMD(), cliente: lead.nombre, empresa: lead.empresa });
    // Lo que ya escribió a mano no se pisa.
    llenar({
      fecha: antes.fecha, tipo: antes.tipo, notas: form.notas.value,
      resultado: antes.resultado || d.resultado,
      acuerdos: antes.acuerdos || d.acuerdos,
      compromisos: antes.compromisos.length ? antes.compromisos : d.compromisos,
      siguiente_paso: antes.siguiente_paso || d.siguiente_paso,
      fecha_siguiente_paso: antes.siguiente_paso ? antes.fecha_siguiente_paso : d.fecha_siguiente_paso
    });
    mensaje('rs-msg-orden', 'Listo. Revisa abajo y corrige lo que haga falta.', 'ok');
    form.resultado.scrollIntoView({ block: 'center' });
  });

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!lead) return;
    var d = leerFormulario(), actual = lead, b = $('rs-guardar');
    if (!d.fecha_siguiente_paso) d.fecha_siguiente_paso = fechaSugerida();
    if (!d.fecha) { mensaje('rs-msg', 'Indica la fecha y hora de la reunión.', 'error'); return; }
    if (new Date(d.fecha) > new Date()) { mensaje('rs-msg', 'La reunión aún no ocurre: revisa la fecha y la hora.', 'error'); form.fecha.focus(); return; }
    if (!conContenido(d)) { mensaje('rs-msg', 'Escribe al menos de qué se trató la reunión.', 'error'); return; }
    b.disabled = true;
    mensaje('rs-msg', 'Guardando…');
    var r = await db.rpc('guardar_resumen_reunion', {
      p_lead: actual.id, p_reunion: editando ? editando.id : null, p_fecha: new Date(d.fecha).toISOString(), p_tipo: d.tipo,
      p_resultado: d.resultado, p_acuerdos: d.acuerdos, p_compromisos: d.compromisos, p_siguiente_paso: d.siguiente_paso,
      p_fecha_siguiente_paso: d.siguiente_paso ? d.fecha_siguiente_paso : null, p_notas: d.notas
    });
    b.disabled = false;
    if (r.error) { mensaje('rs-msg', op.textoError(r.error), 'error'); return; }
    dlg.close('guardado');
    window.dispatchEvent(new Event('hz-alertas-cambio'));
    if (!lead || lead.id !== actual.id) return;
    var cambio = r.data[0].proxima_actualizada;
    var avanzo = r.data[0].etapa !== actual.estado, cambios = { estado: r.data[0].etapa };
    if (cambio) Object.assign(cambios, { proxima_accion: d.siguiente_paso, fecha_proxima_accion: d.fecha_siguiente_paso });
    op.alGuardar(cambios);
    await cargar(lead);
    mensaje('resumen-msg', 'Resumen guardado.' + (cambio ? ' Te avisaré el ' + op.fechaSimple(d.fecha_siguiente_paso) + '.' : '') +
      (avanzo ? ' El cliente pasó a Diagnóstico en el Embudo.' : ''), 'ok');
  });

  // ---------- Agendar una reunión futura (queda en Google Calendar, ver api/calendario.js) ----------
  var agendar = $('form-reunion');
  function ajustarAgendar() {
    var correo = lead && lead.correo;
    $('reunion-direccion').hidden = agendar.tipo.value !== 'presencial';
    agendar.invitar.disabled = !correo;
    $('reunion-invitar').textContent = correo ? 'Enviarle la invitación a ' + correo : 'No tiene correo guardado: avísale tú la hora';
  }
  agendar.tipo.addEventListener('change', ajustarAgendar);
  agendar.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!lead) return;
    var f = agendar, b = f.querySelector('button'), actual = lead;
    if (!f.fecha.value) { mensaje('reunion-msg', 'Indica la fecha y hora.', 'error'); return; }
    if (new Date(f.fecha.value) < new Date()) { mensaje('reunion-msg', 'Esa fecha ya pasó. Para una reunión realizada usa "Anotar reunión".', 'error'); return; }
    if (f.tipo.value === 'presencial' && !f.direccion.value.trim()) { mensaje('reunion-msg', 'Escribe la dirección de la reunión.', 'error'); return; }
    b.disabled = true;
    mensaje('reunion-msg', 'Agendando…');
    var d;
    try {
      var s = await db.auth.getSession();
      var r = await fetch('/api/calendario', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.data.session.access_token },
        body: JSON.stringify({
          accion: 'agendar', lead_id: actual.id, inicio: f.fecha.value.slice(0, 16), presencial: f.tipo.value === 'presencial',
          direccion: f.direccion.value, invitar: f.invitar.checked && !f.invitar.disabled
        })
      });
      d = await r.json();
    } catch (err) { d = { error: 'No hay conexión con el calendario. Revisa tu Google Calendar antes de intentar de nuevo.' }; }
    b.disabled = false;
    if (!d.ok) { mensaje('reunion-msg', d.error || 'No se pudo agendar.', 'error'); return; }
    window.dispatchEvent(new Event('hz-alertas-cambio'));
    if (!lead || lead.id !== actual.id) return;
    f.reset();
    ajustarAgendar();
    mensaje('reunion-msg', 'Reunión agendada en tu Google Calendar.' + d.movidas.map(function (m) { return ' Moví "' + m.titulo + '" al ' + op.fechaHora(m.a) + '.'; }).join('') +
      d.fallidas.map(function (m) { return ' No pude mover "' + m.titulo + '": muévela tú.'; }).join('') + (d.invitado ? '' : ' Avísale la hora al cliente.'), 'ok');
    cargar(lead);
    op.alGuardar(d.estado === actual.estado ? null : { estado: d.estado });
  });

  return { cargar: cargar, abrir: abrir, ocultar: ocultar };
};
