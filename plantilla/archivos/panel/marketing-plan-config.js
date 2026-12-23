// El plan de marketing de esta empresa: actividades, mensajes, campañas y metas propuestas.
// Es lo único que se cambia al instalar el plan en otra empresa. La lógica está en marketing-plan.js y
// marketing-resultados.js. Las cuentas para seguir y los contactos viven en la base, no aquí.
(function (raiz) {
  'use strict';

  var NOMBRE = '⟦nombre⟧ | ⟦lema⟧';
  var PERFIL = 'https://www.instagram.com/⟦instagram⟧/';

  var PLAN = {
    usuario: '⟦instagram⟧',
    perfil: PERFIL,
    codigoPais: '56',
    inicio: '⟦!mkt_inicio⟧',
    metas: ⟦!mkt_metas⟧,
    contactosPorDia: 10,
    cuentasPorDia: 5,
    // Publicaciones por semana. En las semanas indicadas (por su lunes) la meta es menor.
    publicacionesSemana: 3,
    semanasEspeciales: {},
    // Días hábiles en que no hay actividades.
    pausas: [],
    // Frase con que parten los mensajes que llegan desde el enlace del perfil (ver /agenda en vercel.json).
    fraseInstagram: 'vengo de Instagram',

    // automatica: el panel la marca solo, con lo que ya está registrado.
    diarias: [
      { id: 'contactos', titulo: 'Escribe a 10 contactos', ayuda: 'Los primeros seguidores vienen de quienes ya te conocen.', minutos: 10, automatica: 'contactos', ir: 'contactos', boton: 'Escribir ahora' },
      { id: 'comentar', titulo: 'Comenta en 5 cuentas', ayuda: 'Un aporte de verdad, no solo “buen post”. Así te descubren sus seguidores.', minutos: 10, automatica: 'cuentas', ir: 'cuentas', boton: 'Ver las de hoy' },
      { id: 'responder', titulo: 'Responde comentarios y mensajes', ayuda: 'Abre Instagram y contesta todo lo pendiente.', minutos: 5, enlace: PERFIL, boton: 'Abrir Instagram' }
    ],
    semanales: [
      { id: 'publicaciones', titulo: 'Deja aprobadas las publicaciones de la semana', ayuda: 'Al menos una debe ser un reel: es lo que más ayuda a que te descubran.', automatica: 'publicaciones', enlace: '#/piezas', boton: 'Revisar y aprobar' },
      { id: 'estado', titulo: 'Comparte una publicación en tu estado de WhatsApp y en LinkedIn', ayuda: 'Desde Instagram, toca el avión de papel de la publicación y elige dónde compartirla.', enlace: PERFIL, boton: 'Abrir Instagram' },
      { id: 'revision', titulo: 'Revisa cuánto creciste', ayuda: 'Mira arriba tus seguidores y piensa qué publicación trajo más conversación.' }
    ],
    mensuales: [
      { id: 'aliados', titulo: 'Propón dos colaboraciones', ayuda: 'Una publicación en conjunto también la ven los seguidores de la otra cuenta.', automatica: 'aliados', cuantas: 2, ir: 'cuentas', boton: 'Ver posibles aliados' }
    ],
    unicas: [
      { id: 'nombre', titulo: 'Revisa el nombre de tu perfil', ayuda: 'Te ayuda a aparecer en las búsquedas. En el celular: Editar perfil, Nombre, pega y guarda.', copiar: NOMBRE },
      { id: 'firma', titulo: 'Agrega tu Instagram a la firma del correo', ayuda: 'En Gmail: Configuración, Ver todos los ajustes, Firma.', copiar: 'Síguenos en Instagram: @⟦instagram⟧\n' + PERFIL },
      { id: 'estado-whatsapp', titulo: 'Cuéntalo en tu estado de WhatsApp', ayuda: 'Copia el texto y pégalo en un estado nuevo.', copiar: 'En ⟦nombre⟧ estamos compartiendo ideas prácticas en Instagram. Síguenos: ' + PERFIL },
      { id: 'linkedin', titulo: 'Publícalo en LinkedIn', ayuda: 'Copia el texto y cámbialo a tu gusto antes de publicar.', copiar: 'En ⟦nombre⟧ vamos a compartir ideas prácticas y gratuitas en Instagram. Te invito a seguirnos: ' + PERFIL, enlace: 'https://www.linkedin.com/feed/', boton: 'Abrir LinkedIn' }
    ],

    // Mensajes para invitar. Se alternan entre contactos para que no salgan todos iguales. {nombre} se completa solo.
    mensajes: {
      conocido: [
        'Hola {nombre}, ¿cómo estás? Te cuento que en ⟦nombre⟧ estamos compartiendo ideas prácticas en Instagram. ¿Me ayudas siguiéndonos? ' + PERFIL,
        '¡Hola {nombre}! Espero que estés muy bien. Estamos haciendo crecer el Instagram de ⟦nombre⟧ y tu apoyo me sirve mucho: ' + PERFIL
      ],
      negocio: [
        'Hola {nombre}, espero que estés bien. En ⟦nombre⟧ compartimos consejos gratuitos en Instagram. Me encantaría que nos sigas y me digas qué tema te serviría: ' + PERFIL,
        'Hola {nombre}, un gusto saludarte. Te dejo la cuenta de ⟦nombre⟧ por si te sirve lo que publicamos: ' + PERFIL
      ]
    },

    // Paso 3: cómo comentar sin que la cuenta parezca automática.
    reglasComentar: [
      'Revisa que la cuenta haya publicado en el último mes. Si no, pasa a la siguiente.',
      'Adapta cada comentario a la publicación. No pegues el mismo texto en varias cuentas.',
      'Aporta algo útil y no ofrezcas tus servicios en los comentarios.',
      'No opines en publicaciones de política: los gremios de pymes están divididos.',
      'Si Instagram muestra un aviso o bloquea una acción, detente por ese día.'
    ],

    // Paso 2. Montos propuestos para una prueba pequeña: no son precios de Meta ni prometen resultados.
    anuncios: {
      condiciones: [
        { id: 'perfil', titulo: 'Tener 9 publicaciones en el perfil', ayuda: 'Quien llega por un anuncio mira el perfil antes de seguirte.', automatica: 'perfil', cuantas: 9 },
        { id: 'ganadora', titulo: 'Tener una publicación que haya funcionado mejor que el resto', ayuda: 'Se paga por mostrar lo que ya gustó, no por probar a ciegas.' },
        { id: 'pago', titulo: 'Agregar tu tarjeta en Meta', ayuda: 'La agregas tú, directo en Meta. Hazlo solo cuando decidas partir.' }
      ],
      campanas: [
        { nombre: 'Darte a conocer', cuando: 'Cuando se cumplan las condiciones', objetivo: 'Que más personas de tu público visiten tu perfil y te sigan.', que: 'Tu mejor reel hasta esa fecha.', publico: 'El público definido en la ficha de la empresa.', diario: 3000, dias: 7, mirar: 'Cuánto cuesta cada seguidor nuevo. Si a los 4 días casi nadie visita el perfil, se detiene y se cambia el reel.' },
        { nombre: 'Conseguir conversaciones', cuando: 'Si la primera funcionó', objetivo: 'Que te escriban por WhatsApp para pedir ⟦oferta_el⟧.', que: 'La publicación que explica qué incluye.', publico: 'Personas parecidas a tus mejores clientes.', diario: 5000, dias: 14, mirar: 'Cuánto cuesta cada conversación y cuántas terminan en reunión.' },
        { nombre: 'Volver a hablarle a quien ya te vio', cuando: 'Después de las dos primeras', objetivo: 'Recordarles lo que ofreces a quienes vieron tus videos o tu perfil.', que: 'Una pieza nueva, según lo que muestren las dos primeras.', publico: 'Personas que ya interactuaron con tu cuenta.', diario: 3000, dias: 14, mirar: 'Cuántas reuniones se agendan.' }
      ],
      nota: 'Los montos son una propuesta para partir con una prueba chica. A la publicidad se le suma 19% de IVA. El costo real por seguidor o conversación solo se sabe al probar.'
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PLAN;
  else raiz.PLAN_MARKETING = PLAN;
})(this);
