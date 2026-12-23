// Documentos para clientes (hitozero.cl/panel/documentos.html).
// Elige cliente y plantilla, revisa la vista previa (generada por /api/documento con
// el mismo formato que se envía) y envía. Solo se edita el correo del cliente.
// Acepta ?lead=<id> para abrir con un cliente ya elegido.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var TZ = 'America/Santiago';
  var PLANTILLAS = [
    { id: 'reunion', nombre: 'Agendar reunión de diagnóstico', desc: 'Invitación a una reunión de 30 minutos por Google Meet, sin costo.' },
    { id: 'cotizacion', nombre: 'Cotización', desc: 'Correo + PDF con número correlativo. Usa el monto estimado del lead.', pdf: true },
    { id: 'nda', nombre: 'Acuerdo de confidencialidad', desc: 'Correo + PDF del acuerdo recíproco, firmado por Hito Zero.', pdf: true },
    { id: 'seguimiento', nombre: 'Seguimiento de propuesta', desc: 'Recordatorio cordial para saber si revisó la propuesta.' }
  ];
  var NOMBRES = {};
  PLANTILLAS.forEach(function (p) { NOMBRES[p.id] = p.nombre; });

  var db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var leads = [], leadActual = null, plantilla = null, vistaOk = false, urlsPdf = [];
  var fmtFechaHora = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });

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
  function mensaje(t, tipo) { var m = $('doc-msg'); m.textContent = t || ''; m.className = 'msg' + (tipo ? ' ' + tipo : ''); }
  function etiquetaLead(l) { return l.nombre + (l.empresa ? ' · ' + l.empresa : ''); }

  async function token() {
    var s = await db.auth.getSession();
    return s.data && s.data.session ? s.data.session.access_token : '';
  }
  async function api(datos) {
    var r = await fetch('/api/documento', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await token()) },
      body: JSON.stringify(datos)
    });
    var j = await r.json().catch(function () { return { ok: false, error: 'Respuesta inválida del servidor (' + r.status + ')' }; });
    if (!r.ok || !j.ok) throw new Error(j.error || ('Error ' + r.status));
    return j;
  }

  // ---------- Clientes ----------
  function pintarLeads() {
    var filtro = $('buscar').value.trim().toLowerCase();
    var sel = $('lead');
    while (sel.firstChild) sel.removeChild(sel.firstChild);
    leads.filter(function (l) { return !filtro || etiquetaLead(l).toLowerCase().indexOf(filtro) >= 0; })
      .forEach(function (l) {
        var o = el('option', { value: l.id, text: etiquetaLead(l) });
        if (leadActual && leadActual.id === l.id) o.selected = true;
        sel.appendChild(o);
      });
  }
  function elegirLead(id) {
    leadActual = leads.filter(function (l) { return l.id === id; })[0] || null;
    $('para').value = leadActual && leadActual.correo ? leadActual.correo : '';
    actualizarVista();
  }

  // ---------- Plantillas ----------
  function pintarPlantillas() {
    var cont = $('plantillas');
    PLANTILLAS.forEach(function (p) {
      var input = el('input', { type: 'radio', name: 'plantilla', value: p.id });
      input.addEventListener('change', function () { plantilla = p.id; actualizarVista(); });
      cont.appendChild(el('label', { class: 'plantilla' }, [input, el('span', null, [
        el('strong', { text: p.nombre + (p.pdf ? ' (PDF)' : '') }), el('span', { class: 'muted', text: p.desc })
      ])]));
    });
  }

  // ---------- Vista previa ----------
  function limpiarVista() {
    urlsPdf.forEach(function (u) { URL.revokeObjectURL(u); });
    urlsPdf = [];
    $('vista-adjuntos').textContent = '';
    $('vista-asunto').textContent = '';
    $('vista-correo').hidden = true;
    $('vista-vacia').hidden = false;
  }
  async function actualizarVista() {
    vistaOk = false;
    $('btn-enviar').disabled = true;
    limpiarVista();
    mensaje('');
    if (!leadActual || !plantilla) return;
    var pedido = leadActual.id + plantilla;
    $('vista-vacia').textContent = 'Preparando vista previa…';
    try {
      var j = await api({ accion: 'vista', plantilla: plantilla, lead_id: leadActual.id });
      if (pedido !== (leadActual && leadActual.id) + plantilla) return; // cambió la selección
      $('vista-asunto').textContent = 'Asunto: ' + j.asunto;
      // <base>: un clic en los enlaces del correo no reemplaza la vista previa (el sandbox bloquea la ventana nueva).
      $('vista-correo').srcdoc = j.html.replace('<body', '<head><base target="_blank"></head><body');
      $('vista-correo').hidden = false;
      $('vista-vacia').hidden = true;
      (j.adjuntos || []).forEach(function (a) {
        var bytes = Uint8Array.from(atob(a.base64), function (c) { return c.charCodeAt(0); });
        var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        urlsPdf.push(url);
        $('vista-adjuntos').appendChild(el('a', { href: url, target: '_blank', rel: 'noopener', class: 'adjunto', text: '📎 ' + a.nombre + ' (ver PDF)' }));
      });
      if (plantilla === 'cotizacion') $('vista-adjuntos').appendChild(el('p', { class: 'muted', text: 'El número definitivo de la cotización se asigna al enviar.' }));
      vistaOk = true;
      $('btn-enviar').disabled = false;
    } catch (e) {
      $('vista-vacia').textContent = e.message;
    }
  }

  // ---------- Envío ----------
  $('form-doc').addEventListener('submit', function (e) {
    e.preventDefault();
    var para = $('para').value.trim();
    if (!vistaOk || !leadActual || !plantilla) return;
    if (!$('para').checkValidity() || !para) { mensaje('Revisa el correo del cliente.', 'error'); return; }
    $('confirmar-texto').textContent = '“' + NOMBRES[plantilla] + '” para ' + etiquetaLead(leadActual) + ' a ' + para + '.';
    $('dlg-confirmar').showModal();
  });
  $('dlg-confirmar').addEventListener('close', async function () {
    if ($('dlg-confirmar').returnValue !== 'ok') return;
    var boton = $('btn-enviar');
    boton.disabled = true;
    mensaje('Enviando…');
    try {
      var j = await api({ accion: 'enviar', plantilla: plantilla, lead_id: leadActual.id, para: $('para').value.trim() });
      mensaje('Enviado' + (j.numero ? ' (cotización N° ' + j.numero + ')' : '') + '. Quedó en el historial del lead.', 'ok');
      if (!leadActual.correo) leadActual.correo = $('para').value.trim();
      cargarHistorial();
    } catch (err) {
      mensaje(err.message, 'error');
    }
    boton.disabled = false;
  });

  // ---------- Historial ----------
  async function cargarHistorial() {
    var r = await db.from('documentos_enviados').select('created_at,plantilla,para,numero,leads(id,nombre,empresa)').order('created_at', { ascending: false }).limit(25);
    var tb = $('historial-envios');
    while (tb.firstChild) tb.removeChild(tb.firstChild);
    var filas = r.data || [];
    if (r.error) { tb.appendChild(el('tr', null, [el('td', { colspan: '4', class: 'vacio', text: 'No se pudo cargar: ' + r.error.message })])); return; }
    if (!filas.length) { tb.appendChild(el('tr', null, [el('td', { colspan: '4', class: 'vacio', text: 'Aún no has enviado documentos.' })])); return; }
    filas.forEach(function (d) {
      tb.appendChild(el('tr', null, [
        el('td', { text: fmtFechaHora.format(new Date(d.created_at)) }),
        el('td', null, [d.leads ? el('a', { href: '/panel/#/lead/' + d.leads.id, text: etiquetaLead(d.leads) }) : '—']),
        el('td', { text: (NOMBRES[d.plantilla] || d.plantilla) + (d.numero ? ' N° ' + d.numero : '') }),
        el('td', { text: d.para })
      ]));
    });
  }

  // ---------- Inicio ----------
  async function iniciar() {
    var s = await db.auth.getSession();
    var session = s.data && s.data.session;
    if (!session) { location.replace('/panel/'); return; }
    var admin = await db.from('administradores').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (admin.error || !admin.data) { location.replace('/panel/'); return; }
    $('usuario').textContent = session.user.email;
    try { localStorage.setItem('hz_no_contar', '1'); } catch (e) {}
    $('cargando').hidden = true;
    $('vista-docs').hidden = false;

    pintarPlantillas();
    var r = await db.from('leads').select('id,nombre,empresa,correo,estado,updated_at').order('updated_at', { ascending: false });
    leads = r.data || [];
    var inicial = new URLSearchParams(location.search).get('lead');
    if (inicial) elegirLead(inicial);
    pintarLeads();
    cargarHistorial();
  }

  $('buscar').addEventListener('input', pintarLeads);
  $('lead').addEventListener('change', function () { elegirLead($('lead').value); });
  $('btn-salir').addEventListener('click', async function () { await db.auth.signOut(); location.replace('/panel/'); });
  db.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') location.replace('/panel/'); });

  iniciar().catch(function (e) {
    $('cargando').hidden = true;
    $('vista-docs').hidden = false;
    mensaje('Error al cargar: ' + e.message, 'error');
  });
})();
