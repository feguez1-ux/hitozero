# ⟦nombre⟧

Sistema comercial de ⟦nombre⟧: panel de clientes, asistente de WhatsApp, cotizaciones y seguimiento.

- Sitio: ⟦url⟧
- Panel: ⟦url⟧/panel/
- Base de datos: `supabase/migrations/`, en orden numérico. Respaldo y recuperación: `supabase/RESPALDO.md`.
- Lo que sabe la asistente: `api/_lib/empresa.json` (datos) y `api/_lib/conocimiento.js` (instrucciones).

Es un sitio estático con funciones de Vercel, sin paso de compilación. Las claves van solo en Vercel (Settings → Environment Variables).
