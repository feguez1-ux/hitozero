-- Hito Zero · Sistema de leads · Paso 3.1: modelo de datos (tubo comercial)
-- Ejecutar una sola vez en Supabase: SQL Editor → New query → pegar → Run.
-- RLS queda ACTIVADO y sin políticas: nadie puede leer ni escribir desde el navegador
-- hasta el Paso 3.2 (autenticación y políticas). Solo el service role tiene acceso.

-- Tipos -------------------------------------------------------------------
create type public.lead_estado as enum
  ('nuevo', 'contactado', 'reunion_agendada', 'diagnostico', 'propuesta',
   'negociacion', 'ganado', 'perdido');

create type public.tamano_empresa as enum
  ('micro', 'pequena', 'mediana', 'grande');   -- clasificación por ventas (SII / CORFO)

create type public.reunion_tipo as enum ('presencial', 'online');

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
  comuna          text check (char_length(comuna) <= 80),
  ciudad          text check (char_length(ciudad) <= 80),
  tamano_empresa  public.tamano_empresa,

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
  monto_estimado  numeric(14, 0) check (monto_estimado >= 0),        -- CLP, valor de la consultoría
  probabilidad    smallint check (probabilidad between 0 and 100),    -- % de cierre
  proxima_accion        text check (char_length(proxima_accion) <= 300),
  fecha_proxima_accion  date,
  motivo_perdida  text check (char_length(motivo_perdida) <= 1000),

  -- Un lead debe traer al menos una forma de contacto
  constraint leads_contacto_minimo check (telefono is not null or correo is not null),
  -- Un lead perdido debe indicar por qué
  constraint leads_motivo_perdida check (estado <> 'perdido' or nullif(trim(motivo_perdida), '') is not null)
);

comment on table public.leads is 'Prospectos comerciales de Hito Zero (web, WhatsApp, Meta, referidos).';

create index leads_estado_idx     on public.leads (estado);
create index leads_origen_idx     on public.leads (origen);
create index leads_created_at_idx on public.leads (created_at desc);
create index leads_correo_idx     on public.leads (lower(correo));
create index leads_telefono_idx   on public.leads (telefono);
create index leads_proxima_idx    on public.leads (fecha_proxima_accion)
  where estado not in ('ganado', 'perdido');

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

-- Tabla reuniones (visitas y reuniones con el lead) --------------------------
create table public.reuniones (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references public.leads (id) on delete cascade,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  fecha           timestamptz not null,
  tipo            public.reunion_tipo not null default 'presencial',
  resultado       text check (char_length(resultado) <= 2000),
  acuerdos        text check (char_length(acuerdos) <= 5000),
  siguiente_paso  text check (char_length(siguiente_paso) <= 1000),
  autor           uuid references auth.users (id) on delete set null
);

comment on table public.reuniones is 'Visitas y reuniones (presenciales u online) con cada lead.';

create index reuniones_lead_idx  on public.reuniones (lead_id, fecha desc);
create index reuniones_fecha_idx on public.reuniones (fecha);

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

create trigger reuniones_set_updated_at
  before update on public.reuniones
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

-- 4) Cada reunión registrada queda en el historial.
create or replace function public.registrar_reunion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.actividades (lead_id, tipo, descripcion, autor)
  values (new.lead_id, 'reunion',
          'Reunión ' || new.tipo || ' el ' || to_char(new.fecha at time zone 'America/Santiago', 'DD-MM-YYYY HH24:MI'),
          auth.uid());
  return new;
end;
$$;

create trigger reuniones_registrar
  after insert on public.reuniones
  for each row execute function public.registrar_reunion();

-- Seguridad base -------------------------------------------------------------
alter table public.leads       enable row level security;
alter table public.actividades enable row level security;
alter table public.reuniones   enable row level security;
-- Políticas: se definen en el Paso 3.2.
