-- Hito Zero · Sistema de leads · Paso 6.2: webhook de WhatsApp
-- Agrega lo que necesita la función de Vercel api/whatsapp.js:
--   1) Registro de mensajes ya procesados (Meta reintenta los webhooks; así no
--      se duplican actividades).
--   2) Búsqueda de un lead por teléfono sin importar el formato guardado
--      (+56 9 1234 5678, 56912345678, 9 1234 5678...).
-- Solo el service_role (funciones de Vercel) tiene acceso. El panel no lo necesita.

-- 1) Mensajes de WhatsApp procesados --------------------------------------------
create table public.whatsapp_mensajes (
  wamid       text primary key check (char_length(wamid) <= 200),  -- id del mensaje en WhatsApp
  lead_id     uuid references public.leads (id) on delete cascade,
  wa_id       text not null check (char_length(wa_id) <= 30),      -- número del remitente
  created_at  timestamptz not null default now()
);

comment on table public.whatsapp_mensajes is 'Mensajes entrantes de WhatsApp ya procesados por el webhook (evita duplicados).';

create index whatsapp_mensajes_lead_idx on public.whatsapp_mensajes (lead_id, created_at desc);

alter table public.whatsapp_mensajes enable row level security;
-- Sin políticas: solo service_role (que no pasa por RLS) puede usarla.

grant select, insert, update, delete on public.whatsapp_mensajes to service_role;

-- 2) Lead más reciente con ese teléfono ------------------------------------------
-- Compara los últimos 9 dígitos (celular chileno sin código de país), que es lo
-- que identifica al número aunque se haya escrito con o sin +56, espacios o guiones.
create or replace function public.lead_por_telefono(p_telefono text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select l.id
  from public.leads l
  where l.telefono is not null
    and length(regexp_replace(p_telefono, '\D', '', 'g')) >= 8
    and right(regexp_replace(l.telefono, '\D', '', 'g'), 9)
        = right(regexp_replace(p_telefono, '\D', '', 'g'), 9)
  order by l.created_at desc
  limit 1;
$$;

comment on function public.lead_por_telefono(text) is 'Id del lead más reciente cuyo teléfono coincide en los últimos 9 dígitos.';

revoke all on function public.lead_por_telefono(text) from public, anon, authenticated;
grant execute on function public.lead_por_telefono(text) to service_role;
