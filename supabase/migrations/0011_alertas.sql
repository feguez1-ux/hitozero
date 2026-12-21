-- Hito Zero · Alertas comerciales del panel (hitozero.cl/panel/alertas.html)
-- 1) alertas_config: plazos y encendido del correo diario (una sola fila, editable en el panel).
-- 2) alertas_pospuestas: alertas que Felipe ocultó hasta una fecha.
-- 3) alertas_activas(): calcula las alertas en el momento, a partir de leads, reuniones,
--    documentos y WhatsApp. No se guardan: al resolver el pendiente, la alerta desaparece sola.
--    La usan el panel y el correo diario, para que ambos muestren siempre lo mismo.
-- 4) Correo diario: lunes a viernes a las 8:30 de Santiago, Supabase llama a /api/alertas.

-- 1) Configuración ------------------------------------------------------------------
create table public.alertas_config (
  id                   smallint primary key default 1 check (id = 1),
  horas_sin_contactar  smallint not null default 24 check (horas_sin_contactar between 1 and 720),
  dias_cotizacion      smallint not null default 3  check (dias_cotizacion between 1 and 90),
  horas_reunion        smallint not null default 24 check (horas_reunion between 1 and 168),
  correo_diario        boolean not null default true,
  ultimo_correo        date not null default '2000-01-01',  -- último día en que se envió (evita mandarlo dos veces)
  updated_at           timestamptz not null default now()
);

comment on table public.alertas_config is 'Plazos de las alertas comerciales y encendido del correo diario.';

insert into public.alertas_config (id) values (1);

create trigger alertas_config_updated_at before update on public.alertas_config
  for each row execute function public.set_updated_at();

-- 2) Pospuestas ---------------------------------------------------------------------
create table public.alertas_pospuestas (
  clave       text primary key check (char_length(clave) between 1 and 200),
  hasta       timestamptz not null,
  created_at  timestamptz not null default now()
);

comment on table public.alertas_pospuestas is 'Alertas ocultas hasta una fecha. La clave la genera alertas_activas().';

-- 3) Cálculo ------------------------------------------------------------------------
-- security invoker: en el panel se aplica RLS (solo administradores).
create or replace function public.alertas_activas()
returns table (
  tipo             text,
  clave            text,
  lead_id          uuid,
  nombre           text,
  empresa          text,
  reunion_id       uuid,
  detalle          text,
  fecha            timestamptz,   -- desde cuándo está pendiente (o cuándo es la reunión)
  pospuesta_hasta  timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with cfg as (
    select * from public.alertas_config where id = 1
  ),
  abiertos as (
    select * from public.leads where estado not in ('ganado', 'perdido')
  ),
  -- Último mensaje de cada conversación, sin contar los automáticos del sistema.
  ultimo_mensaje as (
    select distinct on (w.lead_id) w.id, w.lead_id, w.autor, w.texto, w.created_at
    from public.whatsapp_conversacion w
    where w.autor <> 'sistema'
    order by w.lead_id, w.created_at desc, w.id desc
  ),
  ultima_cotizacion as (
    select distinct on (d.lead_id) d.id, d.lead_id, d.numero, d.created_at
    from public.documentos_enviados d
    where d.plantilla = 'cotizacion'
    order by d.lead_id, d.created_at desc
  ),
  alertas as (
    -- El cliente escribió por WhatsApp y nadie le ha respondido: porque la asistente está
    -- pausada en ese lead, o porque pasaron 30 minutos y no contestó.
    select 'whatsapp' as tipo, 'whatsapp:' || m.id as clave, l.id as lead_id, l.nombre, l.empresa,
           null::uuid as reunion_id, left(m.texto, 200) as detalle, m.created_at as fecha
    from ultimo_mensaje m
    join public.leads l on l.id = m.lead_id
    where m.autor = 'cliente'
      and l.estado <> 'perdido'
      and (not l.agente_activo or m.created_at < now() - interval '30 minutes')
      and not exists (
        select 1 from public.actividades a
        where a.lead_id = l.id and a.created_at > m.created_at
          and a.tipo in ('nota', 'llamada', 'correo', 'reunion'))

    union all
    select 'reunion_proxima', 'reunion_proxima:' || r.id, l.id, l.nombre, l.empresa, r.id,
           case when r.tipo = 'online' then 'Online' else 'Presencial' || coalesce(' en ' || r.lugar, '') end
             || case when r.confirmada then ' · confirmada por el cliente' else ' · sin confirmar' end,
           r.fecha
    from public.reuniones r
    join public.leads l on l.id = r.lead_id
    cross join cfg
    where r.estado = 'agendada' and r.fecha > now()
      and r.fecha <= now() + make_interval(hours => cfg.horas_reunion)

    union all
    -- Reunión que ya pasó y quedó sin resultado (últimos 30 días).
    select 'reunion_sin_resultado', 'reunion_sin_resultado:' || r.id, l.id, l.nombre, l.empresa, r.id,
           'Falta registrar cómo resultó', r.fecha
    from public.reuniones r
    join public.leads l on l.id = r.lead_id
    where r.estado = 'agendada' and nullif(trim(r.resultado), '') is null
      and r.fecha + make_interval(mins => r.duracion_min) < now()
      and r.fecha > now() - interval '30 days'

    union all
    select 'seguimiento', 'seguimiento:' || l.id || ':' || l.fecha_proxima_accion, l.id, l.nombre, l.empresa, null,
           coalesce(nullif(trim(l.proxima_accion), ''), 'Sin detalle'),
           l.fecha_proxima_accion::timestamp at time zone 'America/Santiago'
    from abiertos l
    where l.fecha_proxima_accion <= (now() at time zone 'America/Santiago')::date

    union all
    select 'sin_contactar', 'sin_contactar:' || l.id, l.id, l.nombre, l.empresa, null,
           coalesce(left(l.mensaje, 200), 'Sin mensaje'), l.created_at
    from abiertos l
    cross join cfg
    where l.estado = 'nuevo' and l.created_at < now() - make_interval(hours => cfg.horas_sin_contactar)

    union all
    -- Cotización enviada y sin movimiento desde entonces. Si el lead tiene fecha de próxima
    -- acción, ya está planificado: avisa "seguimiento" cuando corresponda.
    select 'cotizacion', 'cotizacion:' || c.id, l.id, l.nombre, l.empresa, null,
           'Cotización' || coalesce(' N° ' || c.numero, '') || ' enviada el '
             || to_char(c.created_at at time zone 'America/Santiago', 'DD-MM-YYYY'),
           u.ultimo
    from ultima_cotizacion c
    join abiertos l on l.id = c.lead_id
    cross join cfg
    cross join lateral (
      select greatest(c.created_at, max(a.created_at)) as ultimo
      from public.actividades a
      where a.lead_id = l.id and a.tipo <> 'sistema'
    ) u
    where l.fecha_proxima_accion is null
      and u.ultimo < now() - make_interval(days => cfg.dias_cotizacion)
  )
  select a.tipo, a.clave, a.lead_id, a.nombre, a.empresa, a.reunion_id, a.detalle, a.fecha,
         p.hasta
  from alertas a
  left join public.alertas_pospuestas p on p.clave = a.clave and p.hasta > now()
  order by a.fecha;
$$;

-- 4) Correo diario ------------------------------------------------------------------
-- La función de Vercel pregunta aquí si el secreto recibido es el correcto. Así el secreto
-- vive en un solo lugar (Vault) y no hay que copiarlo a Vercel.
create or replace function public.cron_secreto_valido(p_secreto text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'cron_secret' and decrypted_secret = p_secreto
  );
$$;

create or replace function public.llamar_alertas()
returns void language plpgsql security definer set search_path = '' as $$
declare
  secreto text;
begin
  -- pg_cron trabaja en hora UTC y Chile cambia de hora: la tarea corre a las 11:30 y 12:30 UTC
  -- y solo continúa la que cae a las 8:30 de Santiago.
  if extract(hour from now() at time zone 'America/Santiago') <> 8 then
    return;
  end if;
  delete from public.alertas_pospuestas where hasta < now() - interval '30 days';
  select decrypted_secret into secreto from vault.decrypted_secrets where name = 'cron_secret';
  if secreto is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://www.hitozero.cl/api/alertas',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secreto, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;

select cron.schedule('alertas-diarias', '30 11,12 * * 1-5', 'select public.llamar_alertas();');

-- Seguridad y permisos explícitos (este proyecto no los otorga automáticamente) -------
alter table public.alertas_config     enable row level security;
alter table public.alertas_pospuestas enable row level security;

create policy alertas_config_admin on public.alertas_config
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

create policy alertas_pospuestas_admin on public.alertas_pospuestas
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

revoke all on public.alertas_config, public.alertas_pospuestas from anon, authenticated;
grant select, update on public.alertas_config to service_role, authenticated;
grant select, insert, update, delete on public.alertas_pospuestas to service_role, authenticated;

revoke execute on function public.alertas_activas() from public, anon;
grant  execute on function public.alertas_activas() to service_role, authenticated;
revoke execute on function public.cron_secreto_valido(text) from public, anon, authenticated;
grant  execute on function public.cron_secreto_valido(text) to service_role;
revoke execute on function public.llamar_alertas() from public, anon, authenticated;
