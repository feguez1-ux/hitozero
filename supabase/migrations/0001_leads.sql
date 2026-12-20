-- Hito Zero · Sistema de leads · Paso 3.1: modelo de datos
-- Ejecutar una sola vez en Supabase: SQL Editor → New query → pegar → Run.
-- RLS queda ACTIVADO y sin políticas: nadie puede leer ni escribir desde el navegador
-- hasta el Paso 3.2 (autenticación y políticas). Solo el service role tiene acceso.

-- Tipos -------------------------------------------------------------------
create type public.lead_estado as enum
  ('nuevo', 'contactado', 'reunion', 'propuesta', 'ganado', 'perdido');

create type public.lead_origen as enum
  ('web', 'whatsapp', 'meta_lead_ads', 'referido', 'contacto_directo', 'otro');

create type public.actividad_tipo as enum
  ('nota', 'llamada', 'correo', 'whatsapp', 'reunion', 'cambio_estado', 'sistema');

-- Tabla leads ---------------------------------------------------------------
create table public.leads (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),   -- fecha de ingreso
  updated_at      timestamptz not null default now(),

  -- Contacto
  nombre          text not null check (char_length(nombre) between 1 and 120),
  empresa         text check (char_length(empresa) <= 160),
  telefono        text check (char_length(telefono) <= 30),
  correo          text check (correo is null or correo ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  industria       text check (char_length(industria) <= 80),
  mensaje         text check (char_length(mensaje) <= 5000),

  -- Procedencia
  origen          public.lead_origen not null default 'web',
  campana         text check (char_length(campana) <= 200),
  utm_source      text check (char_length(utm_source) <= 200),
  utm_medium      text check (char_length(utm_medium) <= 200),
  utm_campaign    text check (char_length(utm_campaign) <= 200),
  utm_content     text check (char_length(utm_content) <= 200),
  utm_term        text check (char_length(utm_term) <= 200),

  -- Gestión
  estado          public.lead_estado not null default 'nuevo',
  notas           text,
  responsable     uuid references auth.users (id) on delete set null,
  motivo_perdida  text,

  -- Un lead debe traer al menos una forma de contacto
  constraint leads_contacto_minimo check (telefono is not null or correo is not null)
);

comment on table public.leads is 'Prospectos comerciales de Hito Zero (web, WhatsApp, Meta, referidos).';

create index leads_estado_idx     on public.leads (estado);
create index leads_origen_idx     on public.leads (origen);
create index leads_created_at_idx on public.leads (created_at desc);
create index leads_correo_idx     on public.leads (lower(correo));
create index leads_telefono_idx   on public.leads (telefono);

-- Tabla actividades (historial de seguimiento) ------------------------------
create table public.actividades (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references public.leads (id) on delete cascade,
  created_at      timestamptz not null default now(),
  tipo            public.actividad_tipo not null default 'nota',
  descripcion     text check (char_length(descripcion) <= 5000),
  estado_anterior public.lead_estado,
  estado_nuevo    public.lead_estado,
  autor           uuid references auth.users (id) on delete set null
);

comment on table public.actividades is 'Historial de cada lead: notas, llamadas, reuniones y cambios de estado.';

create index actividades_lead_idx on public.actividades (lead_id, created_at desc);

-- Automatizaciones -----------------------------------------------------------
-- 1) updated_at se actualiza solo.
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger leads_set_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

-- 2) Cada cambio de estado queda registrado en actividades.
create or replace function public.registrar_cambio_estado()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.estado is distinct from old.estado then
    insert into public.actividades (lead_id, tipo, estado_anterior, estado_nuevo, autor)
    values (new.id, 'cambio_estado', old.estado, new.estado, auth.uid());
  end if;
  return new;
end;
$$;

create trigger leads_registrar_cambio_estado
  after update of estado on public.leads
  for each row execute function public.registrar_cambio_estado();

-- 3) El ingreso de cada lead queda como primera actividad.
create or replace function public.registrar_ingreso()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.actividades (lead_id, tipo, descripcion, estado_nuevo, autor)
  values (new.id, 'sistema', 'Lead ingresado (origen: ' || new.origen || ')', new.estado, auth.uid());
  return new;
end;
$$;

create trigger leads_registrar_ingreso
  after insert on public.leads
  for each row execute function public.registrar_ingreso();

-- Seguridad base -------------------------------------------------------------
alter table public.leads       enable row level security;
alter table public.actividades enable row level security;
-- Políticas: se definen en el Paso 3.2.
