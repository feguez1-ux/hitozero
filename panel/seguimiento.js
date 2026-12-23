// Seguimiento de leads: aviso, sugerencia y acciones. Lo comparten Embudo, ficha y Alertas.
// Las reglas (plazos y sugerencias) están en la base: seguimiento_leads(), migración 0018.
// Uso: var sg = crearSeguimiento(db, el); sg.bloque(fila, alCambiar) devuelve el recuadro listo.
window.crearSeguimiento = function (db, el) {
  'use strict';

  var TZ = 'America/Santiago';
  var PLANTILLAS = { reunion: 'Preparar correo', seguimiento: 'Preparar correo', cotizacion: 'Preparar cotización' };
  var QUE_PASO = [
    ['no_contesto', 'Llamé, no contestó'], ['respondio', 'Respondió'],
    ['posponer:1', 'Recordar en 1 día'], ['posponer:3', 'Recordar en 3 días'], ['posponer:7', 'Recordar en 1 semana']
  ];
  var fmtFecha = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });

  function ymd(f) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(f); }
  function fechaLarga(dia) { return fmtFecha.format(new Date(dia + 'T12:00:00Z')); }

  // Medianoche de Santiago del día de f, como instante ISO (así vuelve antes del correo de las 8:30).
  function inicioDelDia(f) {
    var offset = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
      .formatToParts(f).find(function (x) { return x.type === 'timeZoneName'; }).value.replace('GMT', '') || '+00:00';
    return new Date(ymd(f) + 'T00:00:00' + offset).toISOString();
  }

  // Teléfono en formato internacional sin "+". Los celulares chilenos pueden venir sin 56.
  function numero(telefono) {
    var d = String(telefono || '').replace(/\D/g, '');
    if (d.length === 9) d = '56' + d;
    return d.length >= 10 ? d : null;
  }

  // Todas las filas por lead, o null si no se pudo leer.
  async function leer() {
    var r = await db.rpc('seguimiento_leads');
    if (r.error) { console.error('seguimiento_leads', r.error.message); return null; }
    var mapa = {};
    r.data.forEach(function (s) { mapa[s.lead_id] = s; });
    return mapa;
  }

  function enlace(s) {
    var n = numero(s.telefono);
    if (s.accion === 'responder') return el('a', { class: 'sg-accion', href: '/panel/#/lead/' + s.lead_id + '/whatsapp', text: 'Responder' });
    if (s.accion === 'llamar') return n ? el('a', { class: 'sg-accion', href: 'tel:+' + n, text: 'Llamar', title: s.telefono }) : null;
    // A su ficha, para que salga del número de la empresa. Un enlace wa.me usaría el WhatsApp del equipo.
    if (s.accion === 'whatsapp') return el('a', { class: 'sg-accion', href: '/panel/#/lead/' + s.lead_id + '/whatsapp', text: 'Escribir por WhatsApp' });
    if (PLANTILLAS[s.accion]) return el('a', { class: 'sg-accion', href: '/panel/documentos.html?lead=' + s.lead_id + '&plantilla=' + s.accion, text: PLANTILLAS[s.accion] });
    return null;
  }

  // "Respondió": pide el próximo paso y cuándo. Devuelve { accion, fecha } o null si cancela.
  function pedirPaso(s) {
    return new Promise(function (resolve) {
      var accion = el('input', { name: 'accion', maxlength: '300', required: '', placeholder: 'Ej.: enviar cotización' });
      var fecha = el('input', { name: 'fecha', type: 'date', required: '', min: ymd(new Date()) });
      fecha.value = s.proxima_sugerida || ymd(new Date());
      var dlg = el('dialog', { class: 'dialogo' }, [
        el('form', { method: 'dialog', class: 'stack' }, [
          el('h2', { text: s.nombre + ' respondió' }),
          el('label', null, ['¿Cuál es el próximo paso?', accion]),
          el('label', null, ['¿Cuándo?', fecha]),
          el('div', { class: 'acciones' }, [
            el('button', { type: 'submit', value: 'ok', class: 'btn btn-sm', text: 'Guardar' }),
            el('button', { type: 'submit', value: 'cancelar', class: 'btn-link', formnovalidate: '', text: 'Cancelar' })
          ])
        ])
      ]);
      dlg.addEventListener('close', function () {
        dlg.remove();
        resolve(dlg.returnValue === 'ok' && accion.value.trim() ? { accion: accion.value.trim(), fecha: fecha.value } : null);
      });
      document.body.appendChild(dlg);
      dlg.showModal();
      accion.focus();
    });
  }

  // Guarda lo elegido y devuelve el texto de confirmación (null si se canceló). Lanza error si falla.
  async function registrar(s, que) {
    if (que.indexOf('posponer:') === 0) {
      var hasta = new Date(Date.now() + Number(que.split(':')[1]) * 86400000);
      var p = await db.from('alertas_pospuestas').upsert({ clave: s.clave, hasta: inicioDelDia(hasta) });
      if (p.error) throw p.error;
      return s.nombre + ': te lo recordaré el ' + fechaLarga(ymd(hasta)) + '.';
    }
    var paso = null;
    if (que === 'respondio') {
      paso = await pedirPaso(s);
      if (!paso) return null;
    }
    var r = await db.rpc('registrar_contacto', { p_lead: s.lead_id, p_que: que, p_accion: paso && paso.accion, p_fecha: paso && paso.fecha });
    if (r.error) throw r.error;
    return s.nombre + ': anotado.' + (r.data ? ' Próximo seguimiento el ' + fechaLarga(r.data) + '.' : '');
  }

  function selector(s, alCambiar, error) {
    var sel = el('select', { class: 'sg-que', 'aria-label': '¿Qué pasó con ' + s.nombre + '?' }, [el('option', { value: '', text: '¿Qué pasó?' })]);
    QUE_PASO.forEach(function (o) {
      if (o[0].indexOf('posponer') === 0 && (!s.tipo || s.pospuesta_hasta)) return; // solo se pospone lo pendiente
      sel.appendChild(el('option', { value: o[0], text: o[1] }));
    });
    sel.addEventListener('change', async function () {
      var que = sel.value;
      if (!que) return;
      sel.disabled = true;
      error.textContent = '';
      try {
        var texto = await registrar(s, que);
        if (texto) { window.dispatchEvent(new Event('hz-alertas-cambio')); alCambiar(texto); return; }
      } catch (e) {
        error.textContent = 'No se pudo guardar: ' + e.message;
      }
      sel.value = '';
      sel.disabled = false;
    });
    return sel;
  }

  function bloque(s, alCambiar) {
    var error = el('div', { class: 'msg error', role: 'alert' });
    var pendiente = s.tipo && !s.pospuesta_hasta;
    return el('div', { class: 'sg' + (pendiente ? ' sg-pendiente' : '') }, [
      el('div', { class: 'sg-situacion', text: s.situacion }),
      s.sugerencia ? el('div', { class: 'sg-sugerencia', text: s.sugerencia }) : null,
      el('div', { class: 'sg-acciones' }, [enlace(s), selector(s, alCambiar, error)]),
      error
    ]);
  }

  return { leer: leer, bloque: bloque };
};
