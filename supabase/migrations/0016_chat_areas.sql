-- Hito Zero · Chat por áreas del panel (la primera es Marketing)
-- 1) area_config: encendido, modelo y tope de gasto mensual de cada área. Parte APAGADO.
-- 2) area_conversaciones y area_mensajes: historial de cada chat.
-- 3) agente_uso.area: separa el gasto de WhatsApp del gasto de cada chat.
-- El chat solo guarda borradores: no aprueba, no publica y no gasta en anuncios.

-- 1) Configuración por área ------------------------------------------------------------------
create table public.area_config (
  area              text primary key check (area ~ '^[a-z][a-z_]{1,29}$'),
  nombre            text not null check (char_length(btrim(nombre)) between 1 and 60),
  activo            boolean not null default false,
  modelo            text not null default 'claude-sonnet-5-6' check (modelo in ('claude-sonnet-5-6', 'claude-opus-5-6')),
  tope_mensual_usd  numeric(8, 2) not null default 20 check (tope_mensual_usd between 0 and 200),
  updated_at        timestamptz not null default now()
);
comment on table public.area_config is 'Chat de cada área del panel: encendido, modelo y tope de gasto mensual.';
create trigger area_config_updated_at before update on public.area_config
  for each row execute function public.set_updated_at();
insert into public.area_config (area, nombre) values ('marketing', 'Marketing');

-- 2) Historial ---------------------------------------------------------------------------------
create table public.area_conversaciones (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  area        text not null references public.area_config (area),
  titulo      text not null check (char_length(btrim(titulo)) between 1 and 120)
);
create index area_conversaciones_area_idx on public.area_conversaciones (area, updated_at desc);
create trigger area_conversaciones_updated_at before update on public.area_conversaciones
  for each row execute function public.set_updated_at();

create table public.area_mensajes (
  id               bigint generated always as identity primary key,
  created_at       timestamptz not null default now(),
  conversacion_id  uuid not null references public.area_conversaciones (id) on delete cascade,
  autor            text not null check (autor in ('usuario', 'asistente')),
  texto            text not null check (char_length(texto) between 1 and 40000),
  -- Lo que el chat guardó: [{"accion": "creada"|"cambiada", "id": "...", "titulo": "...", "tipo": "..."}]
  acciones         jsonb not null default '[]' check (jsonb_typeof(acciones) = 'array')
);
create index area_mensajes_conversacion_idx on public.area_mensajes (conversacion_id, id);

-- 3) Gasto separado por área ---------------------------------------------------------------------
-- Lo ya registrado, y lo que registre la asistente, queda como 'whatsapp'.
alter table public.agente_uso add column area text not null default 'whatsapp' check (char_length(area) <= 30);
create index agente_uso_area_fecha_idx on public.agente_uso (area, created_at);

create or replace function public.area_gasto_mes(p_area text)
returns numeric language sql stable set search_path = '' as $$
  select coalesce(sum(costo_usd), 0)
  from public.agente_uso
  where area = p_area
    and created_at >= date_trunc('month', now() at time zone 'America/Santiago') at time zone 'America/Santiago';
$$;

-- El tope de WhatsApp sigue contando solo WhatsApp.
create or replace function public.agente_gasto_mes()
returns numeric language sql stable set search_path = '' as $$
  select public.area_gasto_mes('whatsapp');
$$;

-- Seguridad: solo administradores ------------------------------------------------------------------
alter table public.area_config         enable row level security;
alter table public.area_conversaciones enable row level security;
alter table public.area_mensajes       enable row level security;

create policy area_config_admin on public.area_config
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy area_conversaciones_admin on public.area_conversaciones
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy area_mensajes_admin on public.area_mensajes
  for select to authenticated using ((select public.es_admin()));

revoke all on public.area_config, public.area_conversaciones, public.area_mensajes from anon, authenticated;
grant select on public.area_config, public.area_conversaciones, public.area_mensajes to authenticated;
grant update (activo, tope_mensual_usd, modelo) on public.area_config to authenticated;
grant delete on public.area_conversaciones to authenticated;

-- Este proyecto no da permisos automáticos a service_role: van explícitos.
grant select on public.area_config to service_role;
grant select, insert, update on public.area_conversaciones to service_role;
grant select, insert on public.area_mensajes to service_role;
grant select on public.marketing_skills, public.marketing_config to service_role;
grant select, insert, update on public.marketing_piezas to service_role;

revoke execute on function public.area_gasto_mes(text) from public, anon;
grant execute on function public.area_gasto_mes(text) to service_role, authenticated;
