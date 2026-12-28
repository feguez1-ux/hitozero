// Página donde el cliente revisa su cotización, la acepta o hace una consulta (ver api/cotizacion.js).
// Con &vista=1 (desde el panel) se ve igual, pero no cuenta como apertura ni permite aceptar o consultar.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var parametros = new URLSearchParams(location.search);
  var token = parametros.get('c') || '', soloVista = parametros.get('vista') === '1';
  var actual = null;
  var fmt = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long', timeStyle: 'short', hourCycle: 'h23' });

  async function api(datos) {
    var r = await fetch('/api/cotizacion', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ c: token }, datos))
    });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok || !j.ok) {
      var e = new Error(j.error || 'No pudimos cargar la información. Inténtalo de nuevo en unos minutos.');
      e.cotizacion = j.cotizacion;
      throw e;
    }
    return j;
  }

  function lista(id, textos) {
    $(id).textContent = '';
    textos.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; $(id).appendChild(li); });
  }

  function tabla(id, filas) {
    $(id).textContent = '';
    filas.forEach(function (f) {
      var tr = $(id).insertRow();
      tr.insertCell().textContent = f[0];
      tr.insertCell().textContent = f[1];
    });
  }

  function pintar(c) {
    actual = c;
    var d = c.contenido;
    $('numero').textContent = 'Cotización N° ' + c.numero;
    $('titulo').textContent = 'Propuesta para ' + (d.empresa || d.contacto);
    $('fechas').textContent = 'Emitida el ' + d.fecha + ' · Válida hasta el ' + d.vence;
    $('total').textContent = d.total;
    $('servicio').textContent = d.servicio;
    lista('etapas', d.etapas);
    lista('condiciones', d.condiciones);
    $('t-etapas').hidden = !d.etapas.length;
    $('t-etapas').textContent = d.servicios ? 'Etapas y semanas estimadas' : 'Etapas incluidas';
    tabla('detalle', d.detalle.concat([['Total', d.total]]));
    // Cotizaciones hechas con el cotizador: servicios explicados y pago mensual.
    $('servicios').textContent = '';
    (d.servicios || []).forEach(function (s) {
      var caja = $('servicios').appendChild(document.createElement('details'));
      caja.appendChild(document.createElement('summary')).textContent = s.nombre;
      caja.appendChild(document.createElement('p')).textContent = s.resumen;
      var ul = caja.appendChild(document.createElement('ul'));
      s.incluye.forEach(function (t) { ul.appendChild(document.createElement('li')).textContent = t; });
      if ((s.fuera || []).length) caja.appendChild(document.createElement('p')).textContent = 'No incluye: ' + s.fuera.join('; ') + '.';
      if (s.aparte) caja.appendChild(document.createElement('p')).textContent = 'Aparte: ' + s.aparte;
    });
    $('caja-plan').hidden = $('fila-mensual').hidden = !d.plan;
    if (d.plan) {
      $('t-valor').textContent = $('t-total').textContent = 'Pago inicial, una vez';
      $('mensual').textContent = d.plan.valor;
      tabla('plan-detalle', d.plan.detalle.concat([['Total mensual', d.plan.valor]]));
      lista('plan-incluye', d.plan.incluye);
      $('plan-inicio').textContent = d.plan.inicio;
      $('planes').hidden = !d.planes.length;
      $('planes-lista').textContent = '';
      d.planes.forEach(function (x) {
        $('planes-lista').appendChild(document.createElement('h3')).textContent = x.nombre + (x.elegido ? ' (propuesto)' : '') + ': ' + x.valor + ' al mes';
        var ul = $('planes-lista').appendChild(document.createElement('ul'));
        x.incluye.forEach(function (t) { ul.appendChild(document.createElement('li')).textContent = t; });
      });
    }
    $('pdf').href = '/api/cotizacion?c=' + encodeURIComponent(token);
    $('declaracion').textContent = c.declaracion;
    $('caja-aceptar').hidden = c.estado !== 'vigente';
    var aviso = $('aviso'), texto = c.aviso;
    if (c.estado === 'aceptada') {
      texto = 'Cotización aceptada por ' + c.aceptada_por + ' el ' + fmt.format(new Date(c.aceptada_at)) + '. Te contactaremos para coordinar el pago inicial y la fecha de inicio.';
    }
    if (soloVista) texto = (texto ? texto + ' ' : '') + 'Vista de Hito Zero: así la ve el cliente. Desde aquí no se puede aceptar ni consultar.';
    aviso.textContent = texto || '';
    aviso.hidden = !texto;
    aviso.className = 'aviso' + (c.estado === 'aceptada' ? ' ok' : '');
    if (soloVista) document.querySelectorAll('form button').forEach(function (b) { b.disabled = true; });
    $('carga').hidden = true;
    $('cotizacion').hidden = false;
  }

  // Los filtros de correo abren los enlaces solos. Solo cuenta como apertura si la página
  // estuvo a la vista 3 segundos y alguien movió, tocó o escribió. Sigue siendo una señal aproximada.
  // Tampoco cuenta el navegador donde se usa el panel (hz_no_contar).
  function vigilarApertura() {
    try { if (soloVista || localStorage.getItem('hz_no_contar')) return; } catch (e) { /* sin almacenamiento */ }
    var visibles = 0, gesto = false, eventos = ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'];
    function anotar(e) { if (e.isTrusted) gesto = true; }
    eventos.forEach(function (n) { window.addEventListener(n, anotar, { passive: true }); });
    var reloj = setInterval(function () {
      if (document.visibilityState === 'visible') visibles++;
      if (visibles < 3 || !gesto) return;
      clearInterval(reloj);
      eventos.forEach(function (n) { window.removeEventListener(n, anotar); });
      api({ accion: 'abrir' }).catch(function () {});
    }, 1000);
  }

  function alEnviar(form, armar, listo) {
    form.addEventListener('input', function () { form.querySelector('.msg').textContent = ''; });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (soloVista) return;
      var msg = form.querySelector('.msg'), boton = form.querySelector('button');
      msg.className = 'msg';
      msg.textContent = '';
      var datos = armar(form);
      if (typeof datos === 'string') { msg.textContent = datos; return; }
      boton.disabled = true;
      try { listo(await api(datos), form, msg); }
      catch (err) {
        msg.textContent = err.message;
        if (err.cotizacion) { pintar(err.cotizacion); $('aviso').scrollIntoView({ block: 'center' }); }
      }
      boton.disabled = false;
    });
  }

  alEnviar($('form-aceptar'), function (f) {
    if (f.nombre.value.trim().length < 3) { f.nombre.focus(); return 'Escribe tu nombre y apellido.'; }
    if (!f.acepto.checked) return 'Marca la casilla para aceptar la cotización.';
    return { accion: 'aceptar', nombre: f.nombre.value, acepto: true, huella: actual.huella };
  }, function (r) {
    pintar(r.cotizacion);
    $('aviso').scrollIntoView({ block: 'center' });
  });

  alEnviar($('form-consulta'), function (f) {
    if (f.nombre.value.trim().length < 3) { f.nombre.focus(); return 'Escribe tu nombre y apellido.'; }
    if (f.mensaje.value.trim().length < 3) { f.mensaje.focus(); return 'Escribe tu consulta.'; }
    return { accion: 'consultar', nombre: f.nombre.value, mensaje: f.mensaje.value };
  }, function (r, f, msg) {
    f.mensaje.value = '';
    msg.className = 'msg ok';
    msg.textContent = 'Recibimos tu consulta. Te responderemos a la brevedad.';
  });

  api({ accion: 'ver' }).then(function (r) { pintar(r.cotizacion); vigilarApertura(); })
    .catch(function (e) { $('carga').textContent = e.message; });
})();
