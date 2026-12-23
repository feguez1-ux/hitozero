-- Hito Zero · Avisos en el celular y el computador cuando un cliente escribe por WhatsApp
-- 1) avisos_dispositivos: equipos donde Felipe activó los avisos (se maneja en Alertas).
-- 2) avisos_claves: par de claves con que el servidor firma los avisos. Lo crea el servidor
--    la primera vez; solo él puede leerlo.
-- 3) avisos_ultimos + aviso_debe_sonar(): evita que una ráfaga de mensajes suene varias veces.

create table public.avisos_dispositivos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 1 and 80),
  endpoint    text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 2000),
  p256dh      text not null check (char_length(p256dh) between 1 and 200),
  auth        text not null check (char_length(auth) between 1 and 100),
  created_at  timestamptz not null default now()
);

create index avisos_dispositivos_user on public.avisos_dispositivos (user_id);

comment on table public.avisos_dispositivos is 'Equipos que reciben un aviso cuando un cliente escribe por WhatsApp.';

create table public.avisos_claves (
  id          smallint primary key default 1 check (id = 1),
  publica     text not null,
  privada     text not null,
  created_at  timestamptz not null default now()
);

comment on table public.avisos_claves is 'Claves con que el servidor firma los avisos. Si se borran, hay que volver a activar cada equipo.';

create table public.avisos_ultimos (
  lead_id  uuid primary key references public.leads (id) on delete cascade,
  sono_at  timestamptz not null default now(),
  espera   boolean not null default false
);

comment on table public.avisos_ultimos is 'Último aviso con sonido de cada cliente.';

-- true = el aviso suena; false = solo actualiza en silencio el que ya está en pantalla.
-- Suena si pasaron 2 minutos desde el último, o si recién ahora el cliente quedó esperando a Felipe.
create or replace function public.aviso_debe_sonar(p_lead_id uuid, p_espera boolean)
returns boolean
language sql
volatile
security invoker
set search_path = ''
as $$
  with marcado as (
    insert into public.avisos_ultimos as u (lead_id, espera)
    values (p_lead_id, p_espera)
    on conflict (lead_id) do update set sono_at = now(), espera = excluded.espera
      where u.sono_at < now() - interval '2 minutes' or (excluded.espera and not u.espera)
    returning 1
  )
  select exists (select 1 from marcado);
$$;

-- Seguridad y permisos explícitos (este proyecto no los otorga automáticamente) -------
alter table public.avisos_dispositivos enable row level security;
alter table public.avisos_claves       enable row level security;
alter table public.avisos_ultimos      enable row level security;

create policy avisos_dispositivos_admin on public.avisos_dispositivos
  for all to authenticated
  using ((select public.es_admin()) and user_id = (select auth.uid()))
  with check ((select public.es_admin()) and user_id = (select auth.uid()));

revoke all on public.avisos_dispositivos, public.avisos_claves, public.avisos_ultimos from anon, authenticated;
grant select, insert, delete on public.avisos_dispositivos to authenticated;
grant select, delete on public.avisos_dispositivos to service_role;
grant select, insert on public.avisos_claves to service_role;
grant select, insert, update on public.avisos_ultimos to service_role;

revoke execute on function public.aviso_debe_sonar(uuid, boolean) from public, anon, authenticated;
grant  execute on function public.aviso_debe_sonar(uuid, boolean) to service_role;
