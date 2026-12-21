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
