-- Hito Zero · Sistema de leads · Paso 3.2: seguridad (autenticación + RLS)
-- El usuario frodriguez@hitozero.cl puede crearse antes o después (ver trigger al final).
-- Ejecutar después de 0001_leads.sql, en SQL Editor → New query → Run.
--
-- Modelo de acceso:
--   * anon (visitantes de la web): sin acceso a ninguna tabla.
--   * authenticated: solo los usuarios de la lista public.administradores.
--   * El formulario web y los webhooks escribirán desde funciones de Vercel con la
--     clave service_role (que no pasa por RLS y nunca se expone en el navegador).

-- Lista de usuarios autorizados para el panel ---------------------------------
create table public.administradores (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.administradores enable row level security;

-- ¿El usuario de la sesión es administrador?
-- security definer: consulta la lista sin depender de sus propias políticas.
create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.administradores where user_id = (select auth.uid())
  );
$$;

revoke execute on function public.es_admin() from public, anon;
grant  execute on function public.es_admin() to authenticated;

-- Cada administrador puede ver su propia fila (útil para que el panel lo confirme).
create policy administradores_ver_propio on public.administradores
  for select to authenticated using (user_id = (select auth.uid()));

-- Sin acceso para visitantes anónimos -----------------------------------------
revoke all on public.leads, public.actividades, public.reuniones, public.administradores from anon;

-- Políticas: solo administradores ----------------------------------------------
create policy leads_admin on public.leads
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

create policy actividades_admin on public.actividades
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

create policy reuniones_admin on public.reuniones
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

-- Las funciones de triggers no deben poder llamarse directo desde la API.
revoke execute on function public.registrar_cambio_estado(), public.registrar_ingreso(),
  public.registrar_reunion(), public.set_updated_at() from public, anon, authenticated;

-- Alta del único administrador -------------------------------------------------
-- Si el usuario ya existe, se agrega ahora; si se crea después en
-- Authentication → Users, el trigger lo agrega automáticamente.
create or replace function public.alta_admin_hitozero()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if lower(new.email) = 'frodriguez@hitozero.cl' then
    insert into public.administradores (user_id) values (new.id) on conflict do nothing;
  end if;
  return new;
end;
$$;

revoke execute on function public.alta_admin_hitozero() from public, anon, authenticated;

create trigger alta_admin_hitozero
  after insert on auth.users
  for each row execute function public.alta_admin_hitozero();

insert into public.administradores (user_id)
select id from auth.users where lower(email) = 'frodriguez@hitozero.cl'
on conflict do nothing;
