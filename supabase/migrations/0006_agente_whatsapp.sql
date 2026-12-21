-- Hito Zero · Agente de WhatsApp que agenda reuniones
-- 1) whatsapp_conversacion: historial completo (entrantes y salientes) de cada lead.
--    El agente lo usa como memoria y el panel lo muestra como chat.
-- 2) leads.agente_activo: interruptor por lead. Si el agente deriva a Felipe
--    (o Felipe lo pausa desde el panel), deja de responder en ese lead.
-- 3) reuniones: datos del evento de Google Calendar y control de recordatorios.
-- Escriben las funciones de Vercel (service_role). El panel lee y Felipe responde.

-- 1) Conversación ------------------------------------------------------------------
create table public.whatsapp_conversacion (
  id          bigint generated always as identity primary key,
  lead_id     uuid not null references public.leads (id) on delete cascade,
  created_at  timestamptz not null default now(),
  direccion   text not null check (direccion in ('entrante', 'saliente')),
  autor       text not null check (autor in ('cliente', 'agente', 'felipe', 'sistema')),
  texto       text not null check (char_length(texto) <= 5000),
  wamid       text check (char_length(wamid) <= 200),
  plantilla   text check (char_length(plantilla) <= 100)   -- nombre de la plantilla Meta, si se usó
);

comment on table public.whatsapp_conversacion is 'Mensajes de WhatsApp de cada lead (cliente, agente IA, Felipe), en orden.';

create index whatsapp_conversacion_lead_idx on public.whatsapp_conversacion (lead_id, created_at);

alter table public.whatsapp_conversacion enable row level security;

create policy whatsapp_conversacion_admin on public.whatsapp_conversacion
  for select to authenticated using ((select public.es_admin()));

-- 2) Interruptor del agente por lead ------------------------------------------------
alter table public.leads
  add column agente_activo  boolean not null default true,
  add column agente_motivo  text check (char_length(agente_motivo) <= 500);  -- por qué se pausó

comment on column public.leads.agente_activo is 'Si es false, el agente IA no responde a este lead (lo atiende Felipe).';

-- 3) Reuniones agendadas por el agente ---------------------------------------------
alter table public.reuniones
  add column estado            text not null default 'agendada'
                               check (estado in ('agendada', 'cancelada', 'realizada', 'no_asistio')),
  add column duracion_min      smallint not null default 30 check (duracion_min between 10 and 240),
  add column google_event_id   text check (char_length(google_event_id) <= 200),
  add column meet_url          text check (char_length(meet_url) <= 300),
  add column lugar             text check (char_length(lugar) <= 300),     -- presencial (solo Osorno)
  add column agendada_por      text not null default 'felipe' check (agendada_por in ('felipe', 'agente')),
  add column confirmada        boolean not null default false,
  add column recordatorio_24h  timestamptz,   -- cuándo se envió
  add column recordatorio_15m  timestamptz;

create index reuniones_pendientes_idx on public.reuniones (fecha)
  where estado = 'agendada';

-- Permisos explícitos (este proyecto no los otorga automáticamente) ----------------
grant select, insert, update, delete on public.whatsapp_conversacion to service_role;
grant select on public.whatsapp_conversacion to authenticated;
revoke truncate, references, trigger on public.whatsapp_conversacion from anon, authenticated;
revoke all on public.whatsapp_conversacion from anon;

-- 4) Control de costos y encendido general del agente --------------------------------
-- Una sola fila de configuración: interruptor general, tope mensual y horario.
create table public.agente_config (
  id                 smallint primary key default 1 check (id = 1),
  activo             boolean not null default true,          -- apaga el agente para todos los leads
  tope_mensual_usd   numeric(8, 2) not null default 15 check (tope_mensual_usd >= 0),
  modelo             text not null default 'claude-sonnet-5-5' check (char_length(modelo) <= 60),
  duracion_min       smallint not null default 30 check (duracion_min between 10 and 240),
  -- Horario de reuniones por día ISO (1 = lunes … 7 = domingo), hora de Santiago.
  horario            jsonb not null default
    '{"1":["09:00","17:00"],"2":["09:00","17:00"],"3":["09:00","17:00"],"4":["09:00","17:00"],"5":["09:00","14:00"]}',
  updated_at         timestamptz not null default now()
);

comment on table public.agente_config is 'Configuración del agente IA: encendido, tope de gasto mensual, modelo y horario.';

insert into public.agente_config (id) values (1);

create trigger agente_config_updated_at before update on public.agente_config
  for each row execute function public.set_updated_at();

-- Uso de la API de Claude por cada respuesta del agente (tokens y costo estimado).
create table public.agente_uso (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  lead_id         uuid references public.leads (id) on delete set null,
  modelo          text not null check (char_length(modelo) <= 60),
  input_tokens    integer not null default 0,
  output_tokens   integer not null default 0,
  cache_read      integer not null default 0,
  cache_write     integer not null default 0,
  costo_usd       numeric(10, 5) not null default 0
);

comment on table public.agente_uso is 'Consumo de la API de Claude por respuesta del agente, para el contador de gasto.';

create index agente_uso_fecha_idx on public.agente_uso (created_at);

-- Gasto del mes en curso (hora de Santiago).
create or replace function public.agente_gasto_mes()
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(costo_usd), 0)
  from public.agente_uso
  where created_at >= date_trunc('month', now() at time zone 'America/Santiago') at time zone 'America/Santiago';
$$;

alter table public.agente_config enable row level security;
alter table public.agente_uso    enable row level security;

create policy agente_config_admin on public.agente_config
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

create policy agente_uso_admin_lee on public.agente_uso
  for select to authenticated using ((select public.es_admin()));

grant select, update on public.agente_config to service_role, authenticated;
grant select, insert on public.agente_uso to service_role;
grant select on public.agente_uso to authenticated;
revoke all on public.agente_config, public.agente_uso from anon;
revoke execute on function public.agente_gasto_mes() from public, anon;
grant execute on function public.agente_gasto_mes() to service_role, authenticated;
