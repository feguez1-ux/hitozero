// Función de Vercel: recibe el formulario de contacto, guarda el lead en Supabase
// y envía el aviso por correo con Resend.
//
// Variables de entorno (Vercel → Settings → Environment Variables):
//   SUPABASE_SERVICE_ROLE_KEY (obligatoria para guardar) llave secreta de Supabase
//                             (sb_secret_... o la service_role antigua). Nunca va en el navegador.
//   SUPABASE_URL              (opcional) por defecto https://oyrveduzpclurohzqfsp.supabase.co
//   RESEND_API_KEY            (obligatoria para el correo) clave de API de Resend
//   CONTACT_TO                (opcional) destino; por defecto contacto@hitozero.cl
//   CONTACT_FROM              (opcional) remitente; por defecto "Hito Zero <web@hitozero.cl>"
//   PANEL_URL                 (opcional) por defecto https://hitozero.cl/panel/
//
// El envío se considera exitoso si el lead quedó guardado O si el correo salió:
// así una falla de un servicio no hace perder el contacto.

const MAX = { nombre: 120, empresa: 160, correo: 200, telefono: 30, mensaje: 5000 };
const TIEMPO_MINIMO_MS = 3000; // menos que esto entre que carga la página y envía = bot
const MAX_ENLACES = 3;
const VENTANA_DUPLICADO_MIN = 10;
const UTM_CLAVES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

// Toma los UTM que envía el navegador, solo las claves conocidas y con largo acotado.
function leerUtm(v) {
  const out = {};
  if (!v || typeof v !== 'object') return out;
  UTM_CLAVES.forEach((k) => {
    const x = limpiar(v[k], 150).replace(/[\u0000-\u001f]/g, '');
    if (x) out[k] = x;
  });
  return out;
}

function limpiar(v, max) {
  return String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);
}

function escapar(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Link wa.me a partir del teléfono. Números chilenos de 9 dígitos reciben el prefijo 56.
function linkWhatsapp(telefono) {
  let d = String(telefono || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 9 && d[0] === '9') d = '56' + d;
  if (d.length < 10) return '';
  return 'https://wa.me/' + d;
}

function encabezadosSupabase(key) {
  const h = { apikey: key, 'Content-Type': 'application/json' };
  // Las llaves antiguas (JWT) también van como Bearer; las nuevas sb_secret_ solo en apikey.
  if (key.startsWith('eyJ')) h.Authorization = 'Bearer ' + key;
  return h;
}

// Guarda el lead. Devuelve { estado, id } con estado 'guardado', 'duplicado', 'sin_config' o 'error'.
async function guardarLead(lead) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error('SUPABASE_SERVICE_ROLE_KEY no configurada: el lead no se guardó');
    return { estado: 'sin_config' };
  }
  const url = (process.env.SUPABASE_URL || 'https://oyrveduzpclurohzqfsp.supabase.co').replace(/\/$/, '');
  const headers = encabezadosSupabase(key);
  try {
    // Evita duplicar si la misma persona envía dos veces seguidas.
    const desde = new Date(Date.now() - VENTANA_DUPLICADO_MIN * 60000).toISOString();
    const q = url + '/rest/v1/leads?select=id&limit=1&origen=eq.web' +
      '&correo=eq.' + encodeURIComponent(lead.correo) +
      '&created_at=gte.' + encodeURIComponent(desde);
    const rq = await fetch(q, { headers });
    if (rq.ok) {
      const filas = await rq.json();
      if (Array.isArray(filas) && filas.length) return { estado: 'duplicado', id: filas[0].id };
    }

    const r = await fetch(url + '/rest/v1/leads?select=id', {
      method: 'POST',
      headers: Object.assign({ Prefer: 'return=representation' }, headers),
      body: JSON.stringify(lead),
    });
    if (!r.ok) {
      console.error('Supabase error', r.status, await r.text());
      return { estado: 'error' };
    }
    const creado = await r.json().catch(() => []);
    return { estado: 'guardado', id: Array.isArray(creado) && creado[0] ? creado[0].id : null };
  } catch (err) {
    console.error('Error al guardar en Supabase', err);
    return { estado: 'error' };
  }
}

// Envía el aviso por correo. Devuelve true si salió.
async function enviarCorreo({ nombre, empresa, correo, telefono, mensaje, utm }, leadId) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('RESEND_API_KEY no configurada: no se envió el correo');
    return false;
  }
  const to = process.env.CONTACT_TO || 'contacto@hitozero.cl';
  const from = process.env.CONTACT_FROM || 'Hito Zero <web@hitozero.cl>';

  const fuente = utm.utm_source
    ? utm.utm_source + (utm.utm_medium ? ' / ' + utm.utm_medium : '')
    : 'Directo';
  const campana = utm.utm_campaign || '—';

  const panel = (process.env.PANEL_URL || 'https://hitozero.cl/panel/').replace(/\/?$/, '/');
  const linkLead = leadId ? panel + '#/lead/' + leadId : panel;
  const wa = linkWhatsapp(telefono);

  const texto =
    'Nueva solicitud de consultoría gratuita desde hitozero.cl\n\n' +
    'Nombre: ' + nombre + '\n' +
    'Empresa: ' + (empresa || '—') + '\n' +
    'Correo: ' + correo + '\n' +
    'Teléfono: ' + (telefono || '—') + '\n' +
    'Fuente: ' + fuente + '\n' +
    'Campaña: ' + campana + '\n\n' +
    'Mensaje:\n' + mensaje + '\n\n' +
    'Ver en el panel: ' + linkLead + '\n' +
    (wa ? 'WhatsApp: ' + wa + '\n' : '') +
    (leadId ? '' : '\nOJO: este lead no quedó guardado en el panel. Regístralo a mano.\n');

  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#061443">' +
    '<h2 style="margin:0 0 12px">Nueva solicitud de consultoría gratuita</h2>' +
    '<p><b>Nombre:</b> ' + escapar(nombre) + '<br>' +
    '<b>Empresa:</b> ' + escapar(empresa || '—') + '<br>' +
    '<b>Correo:</b> <a href="mailto:' + escapar(correo) + '">' + escapar(correo) + '</a><br>' +
    '<b>Teléfono:</b> ' + escapar(telefono || '—') + '</p>' +
    '<p><b>Fuente:</b> ' + escapar(fuente) + '<br>' +
    '<b>Campaña:</b> ' + escapar(campana) + '</p>' +
    '<p><b>Mensaje:</b><br>' + escapar(mensaje).replace(/\n/g, '<br>') + '</p>' +
    '<p style="margin:18px 0">' +
    '<a href="' + escapar(linkLead) + '" style="background:#061443;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Ver en el panel</a>' +
    (wa ? ' &nbsp; <a href="' + escapar(wa) + '" style="background:#25d366;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Escribir por WhatsApp</a>' : '') +
    '</p>' +
    (leadId ? '' : '<p style="color:#b42318"><b>Ojo:</b> este lead no quedó guardado en el panel. Regístralo a mano.</p>') +
    '<p style="color:#6b7a99;font-size:12px">Enviado desde el formulario de hitozero.cl</p></div>';

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: correo,
        subject: 'Nuevo lead web: ' + nombre + (empresa ? ' (' + empresa + ')' : ''),
        text: texto,
        html,
      }),
    });
    if (!r.ok) {
      console.error('Resend error', r.status, await r.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('Error de envío', err);
    return false;
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Método no permitido' });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }

  // Anti-spam 1: campo oculto que una persona nunca completa.
  if (body.sitio) return res.status(200).json({ ok: true });
  // Anti-spam 2: envío demasiado rápido desde que cargó la página.
  const t = Number(body.t);
  if (Number.isFinite(t) && t >= 0 && t < TIEMPO_MINIMO_MS) return res.status(200).json({ ok: true });

  const nombre = limpiar(body.nombre, MAX.nombre);
  const empresa = limpiar(body.empresa, MAX.empresa);
  const correo = limpiar(body.correo, MAX.correo).toLowerCase();
  const telefono = limpiar(body.telefono, MAX.telefono);
  const mensaje = limpiar(body.mensaje, MAX.mensaje);

  if (!nombre || !mensaje || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    return res.status(400).json({ ok: false, error: 'Revisa tu nombre, correo y mensaje.' });
  }
  if (telefono) {
    const digitos = telefono.replace(/\D/g, '');
    if (!/^[+\d\s().-]+$/.test(telefono) || digitos.length < 8 || digitos.length > 15) {
      return res.status(400).json({ ok: false, error: 'Revisa tu teléfono (ej.: +56 9 1234 5678).' });
    }
  }
  // Anti-spam 3: mensajes con muchos enlaces.
  const enlaces = (mensaje.match(/https?:\/\/|www\./gi) || []).length;
  if (enlaces > MAX_ENLACES) return res.status(200).json({ ok: true });

  const utm = leerUtm(body.utm);
  const datos = { nombre, empresa, correo, telefono, mensaje, utm };

  const resultado = await guardarLead({
      nombre,
      empresa: empresa || null,
      correo,
      telefono: telefono || null,
      mensaje,
      origen: 'web',
      campana: utm.utm_campaign || null,
      utm_source: utm.utm_source || null,
      utm_medium: utm.utm_medium || null,
      utm_campaign: utm.utm_campaign || null,
      utm_content: utm.utm_content || null,
      utm_term: utm.utm_term || null,
  });

  // Aviso por correo con link directo a la ficha. Si es un reenvío de la misma
  // persona en pocos minutos, no se repite el aviso.
  const guardado = resultado.estado === 'guardado' || resultado.estado === 'duplicado';
  const correoEnviado = resultado.estado === 'duplicado' ? true : await enviarCorreo(datos, resultado.id);

  if (!guardado && !correoEnviado) {
    return res.status(502).json({ ok: false, error: 'No se pudo enviar' });
  }
  return res.status(200).json({ ok: true });
};
