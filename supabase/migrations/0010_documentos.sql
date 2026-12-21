-- Hito Zero · Documentos y correos tipo enviados a clientes desde el panel.
-- Cada envío queda registrado (y además como actividad "correo" en el historial del lead).
-- Escribe solo api/documento.js (service_role); el panel lee.

create sequence public.cotizacion_numero;

create table public.documentos_enviados (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  lead_id     uuid not null references public.leads (id) on delete cascade,
  plantilla   text not null check (plantilla in ('reunion', 'seguimiento', 'cotizacion', 'nda')),
  para        text not null check (para ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  asunto      text not null check (char_length(asunto) <= 200),
  numero      text check (char_length(numero) <= 40),          -- n° de cotización
  monto       numeric(14, 0) check (monto >= 0),               -- monto cotizado (CLP)
  resend_id   text check (char_length(resend_id) <= 100),
  autor       uuid references auth.users (id) on delete set null
);

comment on table public.documentos_enviados is 'Correos y documentos tipo enviados a cada lead desde el panel.';

create index documentos_enviados_lead_idx on public.documentos_enviados (lead_id, created_at desc);

alter table public.documentos_enviados enable row level security;

create policy documentos_enviados_admin_lee on public.documentos_enviados
  for select to authenticated using ((select public.es_admin()));

-- Número correlativo de cotización (lo pide la función de Vercel al enviar).
create or replace function public.siguiente_cotizacion()
returns bigint
language sql
security invoker
set search_path = ''
as $$ select nextval('public.cotizacion_numero'); $$;

grant select, insert on public.documentos_enviados to service_role;
grant select on public.documentos_enviados to authenticated;
revoke all on public.documentos_enviados from anon;
revoke truncate, references, trigger on public.documentos_enviados from authenticated;
grant usage on sequence public.cotizacion_numero to service_role;
revoke execute on function public.siguiente_cotizacion() from public, anon, authenticated;
grant execute on function public.siguiente_cotizacion() to service_role;
