// Chat por áreas del panel. Se monta en <section id="v-chat"> de la página de cada área.
// La página avisa con el evento "hz:vista" { vista: 'chat', pieza: id | null } cuando se abre.
// Para otra área: definir window.HZ_AREA (clave, nombre, ideas, enlace) antes de cargar este archivo.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://oyrveduzpclurohzqfsp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_oZMUcBuuPNbNmFetXhnsKw_rrSyWz8q';
  var AREA = window.HZ_AREA || {
    clave: 'marketing',
    nombre: 'Marketing',
    ideas: [
      '¿Qué me conviene publicar esta semana y por qué?',
      'Prepara un carrusel sobre clientes que nadie vuelve a llamar',
      'Propón una promoción para enero, sin anuncios pagados'
    ],
    enlace: function (accion) { return '/panel/marketing.html#/piezas?pieza=' + accion.id; }
  };
  var TIPOS = { publicacion: 'Publicación', reel: 'Reel', historia: 'Historia', campana: 'Campaña', plan: 'Plan' };
  var MODELOS = { 'claude-sonnet-5-6': 'Sonnet 5.6 (menor costo)', 'claude-opus-5-6': 'Opus 5.6 (más capaz, el doble de costo)' };

  var db = null, raiz = null, ui = {}, config = null, gasto = 0;
  var conversaciones = [], actual = null, mensajes = [], pieza = null, enviando = false, carga = 0;

  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (k === 'click') n.addEventListener('click', attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (hijos || []).forEach(function (h) { if (h) n.appendChild(typeof h === 'string' ? document.createTextNode(h) : h); });
    return n;
  }
  function aviso(nodo, texto, tipo) { nodo.textContent = texto || ''; nodo.className = 'msg' + (tipo ? ' ' + tipo : ''); }
  function usd(n) { return 'US$ ' + Number(n).toFixed(2).replace('.', ','); }

  // Formato mínimo y seguro (sin HTML): títulos con #, viñetas, listas numeradas y **negrita**.
  function enLinea(nodo, t) {
    t.split(/\*\*(.+?)\*\*/).forEach(function (p, i) {
      if (p) nodo.appendChild(i % 2 ? el('strong', { text: p }) : document.createTextNode(p));
    });
    return nodo;
  }
  function prosa(cont, t) {
    var lista = null;
    String(t).split('\n').forEach(function (linea) {
      var l = linea.trim(), m;
      if ((m = l.match(/^[-*]\s+(.*)$/))) {
        if (!lista) cont.appendChild(lista = el('ul'));
        lista.appendChild(enLinea(el('li'), m[1]));
        return;
      }
      lista = null;
      if (!l) return;
      if ((m = l.match(/^#{1,6}\s+(.*)$/))) cont.appendChild(enLinea(el('h3'), m[1]));
      else cont.appendChild(enLinea(el('p'), l));
    });
  }

  // ---------- Pantalla ----------
  function construir() {
    raiz.textContent = '';
    ui.lista = el('ul', { class: 'ca-lista', 'aria-label': 'Conversaciones' });
    ui.gasto = el('p', { class: 'ca-gasto' });
    ui.barra = el('span');
    ui.activo = el('input', { type: 'checkbox' });
    ui.tope = el('input', { type: 'number', min: '0', max: '200', step: '1' });
    ui.modelo = el('select', {}, Object.keys(MODELOS).map(function (k) { return el('option', { value: k, text: MODELOS[k] }); }));
    ui.ajusteMsg = el('span', { class: 'msg', role: 'status' });
    var ajustes = el('form', { class: 'stack' }, [
      el('label', { class: 'check' }, [ui.activo, ' Chat encendido']),
      el('label', {}, ['Tope mensual (US$)', ui.tope]),
      el('label', {}, ['Modelo', ui.modelo]),
      el('p', { class: 'muted', text: 'Se paga con los créditos de la consola de Claude, aparte de tu plan Pro y de Meta. Al llegar al tope, el chat se detiene.' }),
      el('button', { type: 'submit', class: 'btn btn-sm', text: 'Guardar' }),
      ui.ajusteMsg
    ]);
    ajustes.addEventListener('submit', guardarAjustes);
    ui.ajustes = el('details', { class: 'ca-ajustes' }, [el('summary', { text: 'Gasto y ajustes' }), ajustes]);

    ui.hilo = el('div', { class: 'ca-hilo', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversación' });
    ui.sobre = el('div', { class: 'ca-sobre' });
    ui.texto = el('textarea', { rows: '1', maxlength: '8000', 'aria-label': 'Mensaje', placeholder: 'Pide una idea, un texto o un cambio…' });
    ui.enviar = el('button', { type: 'submit', class: 'btn btn-sm', text: 'Enviar' });
    ui.msg = el('span', { class: 'msg', role: 'status' });
    ui.form = el('form', { class: 'ca-form' }, [ui.sobre, el('div', { class: 'fila' }, [ui.texto, ui.enviar]), ui.msg]);
    ui.form.addEventListener('submit', function (e) { e.preventDefault(); enviar(); });
    ui.texto.addEventListener('input', ajustarAlto);
    ui.texto.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); enviar(); }
    });

    raiz.appendChild(el('div', { class: 'ca' }, [
      el('aside', { class: 'ca-lado' }, [
        el('button', { type: 'button', class: 'btn btn-sm', text: '+ Nueva conversación', click: function () { if (!enviando) abrir(null); } }),
        ui.lista,
        el('section', { class: 'card' }, [ui.gasto, el('div', { class: 'gasto-barra' }, [ui.barra]), ui.ajustes])
      ]),
      el('section', { class: 'card ca-caja' }, [ui.hilo, ui.form])
    ]));
  }
  function ajustarAlto() { ui.texto.style.height = 'auto'; ui.texto.style.height = Math.min(ui.texto.scrollHeight + 2, 180) + 'px'; }

  function disponible() { return config && config.activo && gasto < Number(config.tope_mensual_usd); }
  function pintarEstado() {
    var tope = Number(config.tope_mensual_usd);
    ui.gasto.textContent = 'Este mes: ' + usd(gasto) + ' de ' + usd(tope);
    ui.barra.style.width = Math.min(100, tope ? gasto / tope * 100 : 100) + '%';
    ui.barra.className = gasto >= tope * 0.8 ? 'alto' : '';
    ui.activo.checked = config.activo;
    ui.tope.value = tope;
    ui.modelo.value = config.modelo;
    var si = disponible();
    ui.texto.disabled = !si;
    ui.enviar.disabled = !si || enviando;
    if (!config.activo) aviso(ui.msg, 'El chat está apagado y no genera gasto. Se enciende en “Gasto y ajustes”.');
    else if (!si) aviso(ui.msg, 'El chat llegó a su tope de este mes. Se reanuda el próximo mes o si subes el tope.', 'error');
    else if (!enviando) aviso(ui.msg, '');
  }
  function pintarSobre() {
    ui.sobre.textContent = '';
    ui.sobre.hidden = !pieza;
    if (!pieza) return;
    ui.sobre.appendChild(el('span', { text: 'Conversando sobre: ' + pieza.titulo }));
    ui.sobre.appendChild(el('button', { type: 'button', class: 'btn-link', text: 'Quitar', click: function () { pieza = null; pintarSobre(); } }));
  }
  function pintarLista() {
    ui.lista.textContent = '';
    conversaciones.forEach(function (c) {
      ui.lista.appendChild(el('li', { class: c.id === actual ? 'elegida' : '' }, [
        el('button', { type: 'button', class: 'ca-conv', title: c.titulo, text: c.titulo, click: function () { if (!enviando) abrir(c.id); } }),
        el('button', { type: 'button', class: 'ca-borrar', 'aria-label': 'Eliminar la conversación ' + c.titulo, text: '×', click: function () { eliminar(c); } })
      ]));
    });
  }
  function nodoMensaje(m) {
    if (m.autor === 'usuario') return el('div', { class: 'ca-msj ca-usuario', text: m.texto });
    var n = el('div', { class: 'ca-msj ca-asistente' });
    prosa(n, m.texto);
    (m.acciones || []).forEach(function (a) {
      n.appendChild(el('a', { class: 'ca-accion', href: AREA.enlace(a) }, [
        el('span', {}, [el('strong', { text: a.titulo }), el('span', { class: 'muted', text: (TIPOS[a.tipo] || '') + (a.accion === 'creada' ? ' nueva, por revisar' : ' con cambios, por revisar') })]),
        el('span', { class: 'ir', text: 'Revisar' })
      ]));
    });
    return n;
  }
  function pintarHilo() {
    ui.hilo.textContent = '';
    if (!mensajes.length) {
      ui.hilo.appendChild(el('div', { class: 'ca-inicio' }, [
        el('h2', { text: '¿Qué hacemos en ' + AREA.nombre + '?' }),
        el('p', { class: 'sub', text: 'Lo que prepare queda por revisar. Nada se publica ni se paga desde aquí.' }),
        el('div', { class: 'ca-ideas' }, AREA.ideas.map(function (t) {
          var b = el('button', { type: 'button', class: 'ca-idea', text: t, click: function () { ui.texto.value = t; ajustarAlto(); ui.texto.focus(); } });
          b.disabled = !disponible();
          return b;
        }))
      ]));
      return;
    }
    mensajes.forEach(function (m) { ui.hilo.appendChild(nodoMensaje(m)); });
    if (enviando) ui.hilo.appendChild(el('p', { class: 'ca-pensando', text: 'Trabajando en tu pedido… puede tardar un minuto.' }));
    ui.hilo.scrollTop = ui.hilo.scrollHeight;
  }

  // ---------- Acciones ----------
  async function abrir(id) {
    var turno = ++carga;
    actual = id; mensajes = [];
    pintarLista(); pintarHilo(); pintarEstado();
    if (!id) { ui.texto.focus(); return; }
    var r = await db.from('area_mensajes').select('autor,texto,acciones').eq('conversacion_id', id).order('id');
    if (turno !== carga) return; // se abrió otra mientras cargaba
    if (r.error) { aviso(ui.msg, 'No se pudo cargar la conversación. Vuelve a intentarlo.', 'error'); return; }
    mensajes = r.data;
    pintarHilo();
  }
  async function enviar() {
    var texto = ui.texto.value.trim();
    if (!texto || enviando || !disponible()) return;
    enviando = true;
    mensajes.push({ autor: 'usuario', texto: texto });
    ui.texto.value = ''; ajustarAlto();
    pintarEstado(); pintarHilo();
    var j = null, error = '';
    try {
      var s = await db.auth.getSession();
      var r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (s.data.session ? s.data.session.access_token : '') },
        body: JSON.stringify({ area: AREA.clave, conversacion: actual, texto: texto, pieza: pieza ? pieza.id : null })
      });
      j = await r.json();
      if (!j.ok) error = j.error;
    } catch (e) {
      error = 'Se cortó la conexión. Antes de repetir el pedido, recarga la página: puede que haya alcanzado a guardarse.';
    }
    enviando = false;
    if (error) {
      mensajes.pop();
      if (!ui.texto.value) ui.texto.value = texto;
      ajustarAlto();
    } else {
      actual = j.conversacion;
      gasto = j.gasto;
      mensajes.push({ autor: 'asistente', texto: j.respuesta, acciones: j.acciones });
      if (j.acciones.length) window.dispatchEvent(new CustomEvent('hz:chat-guardo', { detail: { area: AREA.clave, acciones: j.acciones } }));
      await cargarLista();
    }
    pintarEstado(); pintarHilo();
    if (error) aviso(ui.msg, error, 'error');
    ui.texto.focus();
  }
  async function eliminar(c) {
    if (enviando || !window.confirm('Se eliminará la conversación “' + c.titulo + '”. Las piezas que guardó no se borran.')) return;
    var r = await db.from('area_conversaciones').delete().eq('id', c.id);
    if (r.error) { aviso(ui.msg, 'No se pudo eliminar. Vuelve a intentarlo.', 'error'); return; }
    conversaciones = conversaciones.filter(function (x) { return x.id !== c.id; });
    if (actual === c.id) abrir(null); else pintarLista();
  }
  async function guardarAjustes(e) {
    e.preventDefault();
    var tope = Number(ui.tope.value);
    if (ui.tope.value === '' || !(tope >= 0 && tope <= 200)) { aviso(ui.ajusteMsg, 'El tope va de 0 a 200 dólares.', 'error'); return; }
    var r = await db.from('area_config').update({ activo: ui.activo.checked, tope_mensual_usd: tope, modelo: ui.modelo.value }).eq('area', AREA.clave).select().single();
    if (r.error) { aviso(ui.ajusteMsg, 'No se pudo guardar. Vuelve a intentarlo.', 'error'); return; }
    config = r.data;
    pintarEstado(); pintarHilo();
    aviso(ui.ajusteMsg, 'Guardado.', 'ok');
  }
  async function cargarLista() {
    var r = await db.from('area_conversaciones').select('id,titulo').eq('area', AREA.clave).order('updated_at', { ascending: false }).limit(50);
    if (!r.error) conversaciones = r.data;
    pintarLista();
  }

  // ---------- Inicio ----------
  var listo = null;
  async function iniciar() {
    raiz = document.getElementById('v-chat');
    if (!db) db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    raiz.textContent = '';
    raiz.appendChild(el('p', { class: 'muted', text: 'Cargando…' }));
    var rs = await Promise.all([
      db.from('area_config').select('*').eq('area', AREA.clave).maybeSingle(),
      db.rpc('area_gasto_mes', { p_area: AREA.clave })
    ]);
    if (rs[0].error || rs[1].error || !rs[0].data) throw new Error('sin configuración');
    config = rs[0].data;
    gasto = Number(rs[1].data) || 0;
    construir();
    pintarEstado(); pintarSobre(); pintarHilo();
    await cargarLista();
  }
  async function mostrar(idPieza) {
    if (!document.getElementById('v-chat')) return;
    if (!listo) listo = iniciar();
    try { await listo; } catch (e) {
      listo = null;
      raiz.textContent = '';
      raiz.appendChild(el('p', { class: 'vacio-caja', text: 'No se pudo cargar el chat. Revisa tu conexión y vuelve a abrir esta pestaña.' }));
      return;
    }
    if (idPieza && (!pieza || pieza.id !== idPieza)) {
      var r = await db.from('marketing_piezas').select('id,titulo').eq('id', idPieza).maybeSingle();
      if (r.data) { pieza = r.data; if (!enviando) abrir(null); }
    }
    pintarSobre();
  }
  window.ChatArea = { mostrar: mostrar };
  window.addEventListener('hz:vista', function (e) { if (e.detail && e.detail.vista === 'chat') mostrar(e.detail.pieza); });
})();
