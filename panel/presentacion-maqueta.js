// Maqueta de ejemplo para la presentación: se arma según los servicios de la propuesta y se puede tocar.
// No se conecta a nada: los nombres y mensajes son ficticios.
(function (raiz) {
  'use strict';

  function el(tag, clase, texto) {
    var n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto != null) n.textContent = texto;
    return n;
  }
  function boton(clase, texto, hacer) {
    var b = el('button', clase, texto);
    b.type = 'button';
    b.addEventListener('click', hacer);
    return b;
  }

  // ---------- WhatsApp ----------
  // Conversación guiada. Al agendar o pedir contacto, el cliente aparece en el tablero.
  function chat(empresa, tieneAgenda, alCaptar) {
    var caja = el('div', 'telefono'), mensajes = el('div', 'mensajes'), opciones = el('div', 'opciones');
    mensajes.setAttribute('role', 'log');
    var cabeza = el('div', 'telefono-cab');
    cabeza.append(el('strong', null, empresa), el('small', null, 'Asistente virtual · responde a toda hora'));
    caja.append(cabeza, mensajes, opciones);
    function decir(quien, texto) {
      mensajes.append(el('p', quien, texto));
      mensajes.scrollTop = mensajes.scrollHeight;
    }
    function ofrecer(lista) {
      opciones.textContent = '';
      lista.forEach(function (o) {
        opciones.append(boton('', o[0], function () {
          decir('cliente', o[0]);
          opciones.textContent = '';
          setTimeout(function () {
            o[1]();
            var primero = opciones.querySelector('button');
            if (primero) primero.focus({ preventScroll: true });
          }, 500);
        }));
      });
    }
    function cerrar(texto, etapa) {
      decir('empresa', texto);
      alCaptar(etapa);
      ofrecer([['Empezar de nuevo', partir]]);
    }
    function proponer() {
      if (!tieneAgenda) { cerrar('Listo, Camila. Le avisé a una persona del equipo para que te contacte hoy.', 0); return; }
      decir('empresa', '¿Qué horario te acomoda para conversarlo con una persona del equipo?');
      ofrecer(['Martes a las 10:00', 'Miércoles a las 16:30'].map(function (h) {
        return [h, function () { cerrar('Agendado: ' + h.toLowerCase() + '. Te enviaré un recordatorio antes de la reunión.', 1); }];
      }));
    }
    function partir() {
      mensajes.textContent = '';
      decir('cliente', 'Hola, soy Camila. Vi su página y quiero más información.');
      decir('empresa', 'Hola, Camila. Soy el asistente virtual de ' + empresa + '. ¿Qué necesitas?');
      ofrecer([
        ['Quiero una cotización', function () { decir('empresa', 'Con gusto. Para cotizar bien, necesitamos conocer un poco tu caso.'); proponer(); }],
        ['Tengo una duda', function () { decir('empresa', 'Cuéntame. Si no tengo la respuesta, te derivo con una persona del equipo.'); proponer(); }]
      ]);
    }
    partir();
    return caja;
  }

  // ---------- Tablero de clientes ----------
  function tablero() {
    var ETAPAS = ['Nuevo', 'Reunión', 'Cotizado', 'Ganado'];
    var gente = [{ nombre: 'Pedro Soto', dato: 'Llegó por la web', etapa: 0 }, { nombre: 'Laura Díaz', dato: 'Reunión el jueves', etapa: 1 }, { nombre: 'Comercial Norte', dato: 'Cotización enviada', etapa: 2 }];
    var caja = el('div', 'tablero');
    function pintar(foco) {
      caja.textContent = '';
      ETAPAS.forEach(function (nombre, i) {
        var col = el('div', 'columna'), suyos = gente.filter(function (g) { return g.etapa === i; });
        col.append(el('h4', null, nombre + ' · ' + suyos.length));
        suyos.forEach(function (g) {
          var ultima = i === ETAPAS.length - 1;
          var ficha = boton('ficha' + (g.nueva ? ' nueva' : ''), null, function () { if (!ultima) { g.etapa++; g.nueva = false; g.dato = ['', 'Reunión por confirmar', 'Cotización enviada', 'Cliente nuevo'][g.etapa]; pintar(g); } });
          ficha.append(el('strong', null, g.nombre), el('small', null, g.dato));
          if (!ultima) ficha.append(el('span', null, 'Pasar a ' + ETAPAS[i + 1] + ' →'));
          col.append(ficha);
          if (g === foco) setTimeout(function () { ficha.focus({ preventScroll: true }); });
        });
        caja.append(col);
      });
    }
    pintar();
    return {
      nodo: caja,
      captar: function (etapa) {
        gente = gente.filter(function (g) { return g.nombre !== 'Camila Rojas'; });
        gente.unshift({ nombre: 'Camila Rojas', dato: etapa ? 'Agendó por WhatsApp' : 'Escribió por WhatsApp', etapa: etapa, nueva: true });
        pintar();
      }
    };
  }

  // ---------- Publicaciones ----------
  function publicaciones(empresa) {
    var caja = el('div', 'publicaciones');
    ['Conoce a ' + empresa, 'Una duda frecuente', 'Así trabajamos', 'Un consejo útil', 'Nuestro equipo', 'Agenda tu visita'].forEach(function (t, i) {
      var b = boton('pieza p' + i, null, function () {
        var si = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(si));
        estado.textContent = si ? 'Aprobada ✓' : 'Tocar para aprobar';
      });
      var estado = el('small', null, 'Tocar para aprobar');
      b.setAttribute('aria-pressed', 'false');
      b.append(el('strong', null, t), estado);
      caja.append(b);
    });
    return caja;
  }

  // Devuelve el ejemplo completo, con una pestaña por área contratada.
  raiz.MaquetaEjemplo = function (servicios, cliente) {
    var empresa = cliente || 'tu empresa';
    var tiene = function () { return [].some.call(arguments, function (id) { return servicios.some(function (s) { return s.id === id; }); }); };
    var conCrm = servicios.some(function (s) { return s.opcionDe === 'crm'; }), partes = [], crm = conCrm ? tablero() : null;
    if (tiene('agente-whatsapp')) partes.push(['WhatsApp', 'Responde como si fueras un cliente. Toca una opción.' + (crm ? ' Al terminar, mira la pestaña Clientes.' : ''), chat(empresa, tiene('agenda'), function (e) { if (crm) { crm.captar(e); aviso(); } })]);
    if (crm) partes.push(['Clientes', 'Cada persona que escribe queda ordenada. Toca una ficha para avanzarla.', crm.nodo]);
    if (tiene('contenido-12', 'agente-marketing', 'estrategia-grafica', 'perfiles-redes')) partes.push(['Publicaciones', 'Revisas cada publicación antes de que salga. Toca para aprobarla.', publicaciones(empresa)]);

    var caja = el('div', 'ejemplo');
    if (!partes.length) {
      caja.append(el('p', 'bajada', 'Aquí te mostraremos la maqueta de tu proyecto. Veamos primero qué incluye.'));
      return caja;
    }
    var barra = el('div', 'pestanas'), ayuda = el('p', 'ayuda'), cuerpo = el('div', 'cuerpo'), botones = [];
    function aviso() { botones.forEach(function (b, i) { if (partes[i][0] === 'Clientes') { b.classList.add('novedad'); b.textContent = 'Clientes · 1 nuevo'; } }); }
    function mostrar(n) {
      botones.forEach(function (b, i) { b.setAttribute('aria-pressed', String(i === n)); });
      botones[n].classList.remove('novedad');
      botones[n].textContent = partes[n][0];
      ayuda.textContent = partes[n][1];
      partes.forEach(function (p, i) { p[2].hidden = i !== n; });
    }
    partes.forEach(function (p, i) {
      var b = boton('', p[0], function () { mostrar(i); });
      botones.push(b);
      barra.append(b);
      cuerpo.append(p[2]);
    });
    caja.append(barra, ayuda, cuerpo, el('p', 'aparte', 'Ejemplo con nombres y mensajes ficticios. El diseño final se define contigo.'));
    mostrar(0);
    return caja;
  };
})(window);
