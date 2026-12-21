-- Hito Zero · Sistema de leads · Paso 4.4: registro de clics en la web
-- Guarda eventos de la web (por ahora, el clic en el botón de WhatsApp) con la
-- página y el origen de la visita (UTM), para medir en la Fase 8 cuántos
-- contactos llegan por WhatsApp y desde qué campaña.
-- Escribe solo la función de Vercel api/evento.js (service_role). El panel lee.

create table public.eventos_web (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  tipo          text not null check (tipo in ('whatsapp_click')),
  pagina        text check (char_length(pagina) <= 300),
  referencia    text check (char_length(referencia) <= 300),
  utm_source    text check (char_length(utm_source) <= 150),
  utm_medium    text check (char_length(utm_medium) <= 150),
  utm_campaign  text check (char_length(utm_campaign) <= 150),
  utm_content   text check (char_length(utm_content) <= 150),
  utm_term      text check (char_length(utm_term) <= 150)
);

comment on table public.eventos_web is 'Eventos de hitozero.cl (clic en WhatsApp) con página y UTM, para medición.';

create index eventos_web_tipo_fecha_idx on public.eventos_web (tipo, created_at desc);

alter table public.eventos_web enable row level security;

create policy eventos_web_admin_lee on public.eventos_web
  for select to authenticated using ((select public.es_admin()));

-- Este proyecto no otorga permisos automáticos: se dan explícitamente.
grant select, insert on public.eventos_web to service_role;
grant select on public.eventos_web to authenticated;
revoke truncate, references, trigger on public.eventos_web from anon, authenticated;
