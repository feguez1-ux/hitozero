-- Hito Zero · Plan de marketing con casillas y seguidores reales (panel /panel/marketing.html#/plan)
-- 1) marketing_seguidores: una lectura por día de lo que informa Instagram. La escribe /api/seguidores.
-- 2) marketing_plan_hechos: casillas marcadas. Las actividades se definen en panel/marketing-plan-config.js.
-- 3) marketing_contactos: personas a las que se invita por WhatsApp. DATOS PERSONALES: solo el administrador.
-- 4) marketing_cuentas: cuentas de Instagram para seguir y posibles aliados.
-- 5) marketing_config: punto de partida y metas de seguidores.
-- Nada de esto envía mensajes, sigue cuentas ni gasta en anuncios.

-- 1) Seguidores por día -------------------------------------------------------------------
create table public.marketing_seguidores (
  fecha         date primary key,                                   -- día en Chile
  seguidores    integer not null check (seguidores >= 0),            -- última lectura de ese día
  publicaciones integer check (publicaciones >= 0),
  leido_at      timestamptz not null default now()
);
comment on table public.marketing_seguidores is 'Seguidores que informa Instagram. Un día sin fila es un día sin lectura: no se estima.';

-- 2) Casillas -----------------------------------------------------------------------------
create table public.marketing_plan_hechos (
  tarea     text not null check (char_length(tarea) between 1 and 60),
  periodo   text not null check (periodo ~ '^(unica|\d{4}-\d{2}|\d{4}-\d{2}-\d{2})$'),  -- única vez, mes, o día (en las semanales, el lunes)
  hecho_at  timestamptz not null default now(),
  primary key (tarea, periodo)
);
comment on table public.marketing_plan_hechos is 'Una fila por casilla marcada. Al desmarcarla se borra.';

-- 3) Contactos ----------------------------------------------------------------------------
create table public.marketing_contactos (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  nombre      text not null check (char_length(btrim(nombre)) between 1 and 80),
  telefono    text not null unique check (telefono ~ '^[1-9]\d{9,14}$'),  -- con código de país, solo dígitos
  grupo       text not null default 'conocido' check (grupo in ('conocido', 'negocio')),
  abierto_at  timestamptz,                    -- se abrió WhatsApp con el mensaje escrito
  enviado_at  timestamptz                     -- confirmado como enviado por la persona
);
comment on table public.marketing_contactos is 'Datos personales. Solo administradores: no copiar al repositorio ni a archivos compartidos.';

-- 4) Cuentas para seguir y aliados -----------------------------------------------------------
create table public.marketing_cuentas (
  id            text primary key check (char_length(id) between 1 and 80),
  orden         smallint not null default 100,
  dia           smallint not null default 1 check (dia >= 1),         -- día hábil del plan en que toca
  nombre        text not null check (char_length(nombre) between 1 and 120),
  usuario       text not null check (usuario ~ '^[A-Za-z0-9._]{1,30}$'),
  tipo          text not null default '' check (char_length(tipo) <= 40),
  objetivo      text not null default 'seguir_y_comentar' check (objetivo in ('seguir_y_comentar', 'colaborar')),
  por_que       text not null default '' check (char_length(por_que) <= 500),
  idea          text not null default '' check (char_length(idea) <= 1000),
  mensaje       text not null default '' check (char_length(mensaje) <= 1500),
  verificacion  text not null default 'por_confirmar' check (verificacion in ('comprobada', 'por_confirmar')),
  nota          text not null default '' check (char_length(nota) <= 500),   -- qué revisar antes de seguirla
  fuente        text not null default '' check (char_length(fuente) <= 500),
  seguida_at    timestamptz,
  comentada_at  timestamptz,
  escrita_at    timestamptz                                           -- aliados: se le envió la propuesta
);
comment on table public.marketing_cuentas is 'Las prepara Claude. Seguir, comentar y escribir lo hace siempre la persona.';

-- 5) Partida y metas ------------------------------------------------------------------------
alter table public.marketing_config
  add column plan_inicio         date,
  add column seguidores_inicio   integer check (seguidores_inicio >= 0),
  add column metas_seguidores    jsonb check (jsonb_typeof(metas_seguidores) = 'array' and jsonb_array_length(metas_seguidores) <= 12);
comment on column public.marketing_config.metas_seguidores is '[{"fecha": "2027-01-21", "meta": 50}]. Null = se muestran las propuestas, sin confirmar.';

-- Dato informado por Felipe el 22 de diciembre de 2026.
update public.marketing_config set plan_inicio = '2026-12-22', seguidores_inicio = 5 where id = 1;

-- Seguridad: solo administradores -----------------------------------------------------------
alter table public.marketing_seguidores  enable row level security;
alter table public.marketing_plan_hechos enable row level security;
alter table public.marketing_contactos   enable row level security;
alter table public.marketing_cuentas     enable row level security;

create policy marketing_seguidores_admin on public.marketing_seguidores
  for select to authenticated using ((select public.es_admin()));
create policy marketing_plan_hechos_admin on public.marketing_plan_hechos
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy marketing_contactos_admin on public.marketing_contactos
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy marketing_cuentas_admin on public.marketing_cuentas
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));

revoke all on public.marketing_seguidores, public.marketing_plan_hechos, public.marketing_contactos, public.marketing_cuentas
  from anon, authenticated;
grant select on public.marketing_seguidores to authenticated;
grant select, insert, update, delete on public.marketing_plan_hechos, public.marketing_contactos to authenticated;
grant select, update on public.marketing_cuentas to authenticated;
grant select, insert, update on public.marketing_seguidores to service_role;

-- Lectura automática, una vez por hora (mismo secreto que las demás tareas) ----------------------
create or replace function public.llamar_seguidores()
returns void language plpgsql security definer set search_path = '' as $$
declare
  secreto text;
begin
  select decrypted_secret into secreto from vault.decrypted_secrets where name = 'cron_secret';
  if secreto is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://www.hitozero.cl/api/seguidores',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secreto, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;
revoke execute on function public.llamar_seguidores() from public, anon, authenticated;

select cron.schedule('leer-seguidores', '52 * * * *', 'select public.llamar_seguidores();');
