-- Hito Zero · Sistema de leads · Paso 3.2 (complemento): permisos de tabla
-- Este proyecto de Supabase no entrega permisos automáticos a las tablas nuevas
-- para los roles de la API. Se otorgan explícitamente aquí; RLS (0002) sigue
-- decidiendo QUÉ filas ve cada uno.
--   * authenticated: el panel (solo administradores, por RLS).
--   * service_role: funciones de Vercel (formulario web, webhooks). No pasa por RLS.
--   * anon: sin permisos.

grant select, insert, update, delete on public.leads, public.actividades, public.reuniones to authenticated;
grant select on public.administradores to authenticated;

grant select, insert, update, delete on public.leads, public.actividades, public.reuniones,
  public.administradores to service_role;
