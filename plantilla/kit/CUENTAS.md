# Cuentas de cada empresa

De a una, en este orden. Confirma los precios vigentes en el sitio de cada servicio antes de informarlos. Las claves (🔑) las copia la persona directo a Vercel → Settings → Environment Variables, en Production; nunca pasan por el chat.

Define primero con quien contrata **a nombre de quién queda cada cuenta y quién la paga**. El WhatsApp, el dominio y el Instagram deben ser siempre de la empresa.

## 1. Vercel (publica el sistema)
- **Plan Pro.** El plan gratuito (Hobby) no permite uso comercial.
- Proyecto nuevo conectado al repositorio privado de la empresa. Agregar el dominio de `direccion_sistema`.
- Después de agregar o cambiar una clave hay que volver a desplegar.

## 2. Supabase (base de datos)
- Un proyecto nuevo, solo para esta empresa, en plan pagado: el gratuito se pausa por inactividad y no está pensado para clientes. Región São Paulo.
- En la ficha: `supabase_id` y `supabase_llave_publica` (empieza con `sb_publishable_`).
- 🔑 `SUPABASE_SERVICE_ROLE_KEY`.
- Antes de crear usuarios, desactivar los registros públicos (Authentication → Sign In / Providers).
- Aplicar `supabase/migrations/` **en orden numérico, de a una**. Comprobar antes que el proyecto conectado sea el de esta empresa y esté vacío. Falta el número 0019: es normal. La última es `0900_empresa.sql`.
- Crear el usuario `correo_administrador` (Authentication → Users): queda como administrador solo.
- Los avisos automáticos usan una clave que la base crea sola. No hay que copiarla.

## 3. Resend (envío de correos)
- Verificar el dominio de la empresa con los registros que indica. No tocar los registros del correo que ya usa.
- 🔑 `RESEND_API_KEY`.
- Los avisos llegan a `correo_contacto`. Para cambiarlo: `CONTACT_TO`.

## 4. Claude (la asistente)
- Consola en platform.claude.com, con pago por uso y **límite mensual de gasto** definido antes de crear la clave.
- 🔑 `ANTHROPIC_API_KEY`.
- El sistema tiene además su propio tope (`asistente.tope_mensual_usd`): al alcanzarlo, la asistente se apaga y avisa.

## 5. Google Calendar (reuniones)
- Con Google Workspace: proyecto en Google Cloud, activar Calendar API, consentimiento **Interno** y un cliente OAuth web. Permisos `calendar.events` y `calendar.freebusy`.
- Con una cuenta Gmail común no existe la opción Interno, y en modo de prueba el permiso vence a los pocos días. Resolverlo antes de prometer agenda automática.
- 🔑 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`.

## 6. WhatsApp (Meta)
- Portafolio comercial de la empresa, app con WhatsApp y su número registrado. El número no puede seguir activo en la app del celular.
- En la ficha: `whatsapp_numero_id` y `whatsapp_cuenta_id`.
- Usuario del sistema con acceso a la app y a la cuenta de WhatsApp, y token sin vencimiento.
- 🔑 `WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET` y `WHATSAPP_VERIFY_TOKEN` (un texto que inventa la persona y repite en Meta).
- Webhook: `https://DIRECCION/api/whatsapp`, suscrito a `messages`.
- **La app debe estar publicada** y la cuenta de WhatsApp **suscrita a la app** (`POST /ID-DE-LA-CUENTA/subscribed_apps`). Sin eso, la prueba de Meta funciona pero los mensajes reales no llegan.
- Método de pago en Meta: lo ingresa la empresa. Meta cobra parte de los mensajes.
- Crear estas plantillas (categoría Utilidad, idioma Spanish, código `es`) y esperar su aprobación. El texto debe ser el mismo que usa el sistema:

| Nombre | Variables | Texto |
|---|---|---|
| `recordatorio_experto_24h` | {{1}} nombre, {{2}} fecha y modalidad | según `api/recordatorios.js` |
| `recordatorio_experto_15m` | {{1}} nombre, {{2}} enlace o lugar | según `api/recordatorios.js` |
| `seguimiento_cliente` | {{1}} nombre, {{2}} tema | exacto, en `api/_lib/seguimiento-whatsapp.js` |

## 7. Instagram (solo si usa Marketing)
- Cuenta profesional conectada a la página de Facebook y al mismo portafolio.
- Permisos `instagram_basic`, `instagram_content_publish` y `pages_read_engagement`.
- En la ficha: `instagram_id`. 🔑 `INSTAGRAM_TOKEN`.
- La publicación automática parte apagada. Se enciende en el panel, con aprobación.

## 8. Respaldo
- En `/panel/respaldo.html`, quien administra crea su clave y activa la copia diaria en el Google Drive de la empresa. Si pierde esa clave, las copias no se pueden abrir.
