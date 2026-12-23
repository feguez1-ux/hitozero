-- Hito Zero · Cobros: cuotas, mensualidades, abonos, mora y avisos.
-- Control interno: no emite documentos tributarios ni reemplaza la contabilidad.
-- Requiere 0023. No modifica leads ni otros datos ya guardados.

-- 1) Mensualidad del proyecto (sistemas en operación) ------------------------------------
alter table public.proyectos
  add column mensualidad_neto  numeric(14, 0) not null default 0 check (mensualidad_neto >= 0),
  add column mensualidad_iva   numeric(14, 0) not null default 0 check (mensualidad_iva >= 0),
  add column mensualidad_desde date,   -- primer vencimiento; los siguientes, el mismo día de cada mes
  add column mensualidad_hasta date,   -- vacío = sin término
  add constraint proyectos_mensualidad check (mensualidad_neto = 0 or mensualidad_desde is not null);

-- 2) Cobros y abonos ----------------------------------------------------------------------
create table public.cobros (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  proyecto_id  uuid not null references public.proyectos (id) on delete cascade,
  tipo         text not null default 'cuota' check (tipo in ('cuota', 'mensualidad')),
  concepto     text not null check (char_length(trim(concepto)) between 1 and 200),
  neto         numeric(14, 0) not null check (neto > 0),
  iva          numeric(14, 0) not null default 0 check (iva >= 0),
  total        numeric(14, 0) generated always as (neto + iva) stored,
  vencimiento  date not null,
  periodo      date,                                                    -- solo mensualidades: vencimiento original
  referencia   text check (char_length(referencia) <= 60),              -- n° de boleta o factura emitida fuera del panel
  anulado      boolean not null default false,
  recordado_el timestamptz,                                             -- último recordatorio que Felipe dijo haber enviado
  constraint cobros_periodo check ((tipo = 'mensualidad') = (periodo is not null)),
  unique (proyecto_id, periodo)                                         -- una mensualidad por mes, aunque se anule
);
comment on table public.cobros is 'Cuotas y mensualidades por cobrar. Se anulan, no se borran.';
create index cobros_vencimiento_idx on public.cobros (vencimiento) where not anulado;
create trigger cobros_set_updated_at before update on public.cobros
  for each row execute function public.set_updated_at();

create table public.abonos (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  -- restrict: un proyecto con pagos registrados no se puede eliminar.
  cobro_id    uuid not null references public.cobros (id) on delete restrict,
  fecha       date not null,
  monto       numeric(14, 0) not null check (monto >= 0),               -- lo que llegó a la cuenta
  retencion   numeric(14, 0) not null default 0 check (retencion >= 0), -- lo que el cliente retuvo (boleta de honorarios)
  nota        text check (char_length(nota) <= 300),
  constraint abonos_algo check (monto + retencion > 0)
);
comment on table public.abonos is 'Pagos recibidos, totales o parciales. monto + retencion rebaja el saldo del cobro.';
create index abonos_cobro_idx on public.abonos (cobro_id);
create index abonos_fecha_idx on public.abonos (fecha);

-- Lo abonado nunca puede superar el total, ni quedar en un cobro anulado.
create or replace function public.validar_abono()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  c public.cobros;
  v_otros numeric;
begin
  select * into c from public.cobros where id = new.cobro_id for update;
  if c.anulado then raise exception 'El cobro está anulado'; end if;
  if new.fecha > (now() at time zone 'America/Santiago')::date then raise exception 'La fecha del pago no puede ser futura'; end if;
  select coalesce(sum(a.monto + a.retencion), 0) into v_otros from public.abonos a where a.cobro_id = new.cobro_id and a.id <> new.id;
  if v_otros + new.monto + new.retencion > c.total then raise exception 'El pago supera el saldo pendiente'; end if;
  return new;
end;
$$;
create trigger abonos_validar before insert or update on public.abonos
  for each row execute function public.validar_abono();

create or replace function public.validar_cobro()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_abonado numeric;
begin
  select coalesce(sum(a.monto + a.retencion), 0) into v_abonado from public.abonos a where a.cobro_id = new.id;
  if new.anulado and v_abonado > 0 then raise exception 'Tiene pagos registrados: elimínalos antes de anular'; end if;
  if new.neto + new.iva < v_abonado then raise exception 'El monto no puede ser menor que lo ya pagado'; end if;
  return new;
end;
$$;
create trigger cobros_validar before update on public.cobros
  for each row execute function public.validar_cobro();

-- 3) Mensualidades: crea las que vencen en los próximos 30 días (y las atrasadas que falten) ---
create or replace function public.generar_mensualidades(p_proyecto uuid default null)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Santiago')::date;
  v_n   integer;
begin
  insert into public.cobros (proyecto_id, tipo, concepto, neto, iva, vencimiento, periodo)
  select p.id, 'mensualidad',
         'Mensualidad ' || (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from f.dia)::integer]
           || ' ' || extract(year from f.dia),
         p.mensualidad_neto, p.mensualidad_iva, f.dia, f.dia
  from public.proyectos p
  -- Se suma siempre desde la fecha inicial: del 31 pasa al 28 o 30 y vuelve al 31.
  cross join lateral (
    select (p.mensualidad_desde + make_interval(months => n))::date as dia
    from generate_series(0, greatest(0, (extract(year from age(v_hoy + 31, p.mensualidad_desde)) * 12
                                       + extract(month from age(v_hoy + 31, p.mensualidad_desde)))::integer + 1)) n
  ) f
  where (p_proyecto is null or p.id = p_proyecto)
    and p.mensualidad_neto > 0 and not p.pausado and p.etapa <> 'cerrado'
    and f.dia <= v_hoy + 30
    and (p.mensualidad_hasta is null or f.dia <= p.mensualidad_hasta)
    -- Si cambia el día de cobro, no duplica un mes que ya tiene mensualidad.
    and not exists (select 1 from public.cobros c where c.proyecto_id = p.id
                    and date_trunc('month', c.periodo::timestamp) = date_trunc('month', f.dia::timestamp))
  on conflict (proyecto_id, periodo) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
select cron.schedule('mensualidades', '15 9 * * *', 'select public.generar_mensualidades();');

-- 4) Vistas para el panel (security_invoker: se aplica RLS) --------------------------------
create view public.cobros_detalle with (security_invoker = true) as
select c.*, x.abonado, c.total - x.abonado as saldo,
       case when c.anulado or c.total = x.abonado then 0 else greatest(0, h.hoy - c.vencimiento) end as dias_mora,
       case when c.anulado then 'anulado'
            when c.total = x.abonado then 'pagado'
            when c.vencimiento < h.hoy then 'vencido'
            else 'por_vencer' end as estado,
       p.nombre as proyecto, p.cliente_id, l.id as lead_id, l.nombre, l.empresa, l.correo
from public.cobros c
join public.proyectos p on p.id = c.proyecto_id
join public.clientes k on k.id = p.cliente_id
join public.leads l on l.id = k.lead_id
cross join lateral (select coalesce(sum(a.monto + a.retencion), 0) as abonado from public.abonos a where a.cobro_id = c.id) x
cross join (select (now() at time zone 'America/Santiago')::date as hoy) h;

create view public.proyectos_detalle with (security_invoker = true) as
select p.*, k.lead_id as cliente_lead_id, l.nombre as contacto, l.empresa, l.correo, l.telefono, l.contactos_adicionales,
       e.total as entregas, e.hechas, s.nombre as proxima_entrega, s.fecha as proxima_fecha,
       q.programado, q.por_cobrar, q.vencido
from public.proyectos p
join public.clientes k on k.id = p.cliente_id
join public.leads l on l.id = k.lead_id
cross join lateral (
  select count(*) as total, count(x.entregada_el) as hechas from public.entregas x where x.proyecto_id = p.id
) e
left join lateral (
  select x.nombre, x.fecha from public.entregas x
  where x.proyecto_id = p.id and x.entregada_el is null order by x.fecha nulls last, x.orden limit 1
) s on true
cross join lateral (
  select coalesce(sum(c.total) filter (where c.tipo = 'cuota' and not c.anulado), 0) as programado,
         coalesce(sum(c.saldo) filter (where not c.anulado), 0) as por_cobrar,
         coalesce(sum(c.saldo) filter (where c.estado = 'vencido'), 0) as vencido
  from public.cobros_detalle c where c.proyecto_id = p.id
) q;

-- 5) Avisos: se suman a los comerciales en la misma lista, contador y correo diario ---------
alter table public.alertas_config
  add column dias_entrega smallint not null default 3 check (dias_entrega between 0 and 60),
  add column dias_cobro   smallint not null default 5 check (dias_cobro between 0 and 60);

-- La función vigente pasa a llamarse alertas_comerciales(), sin cambiar su contenido.
alter function public.alertas_activas() rename to alertas_comerciales;

-- La clave parte con "tipo:proyecto:", para que el panel enlace al proyecto.
create function public.alertas_proyectos()
returns table (
  tipo text, clave text, lead_id uuid, nombre text, empresa text, telefono text, reunion_id uuid, detalle text,
  situacion text, sugerencia text, accion text, proxima_sugerida date, fecha timestamptz, pospuesta_hasta timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  with cfg as (
    select c.dias_entrega, c.dias_cobro, (now() at time zone 'America/Santiago')::date as hoy
    from public.alertas_config c where c.id = 1
  ),
  avisos as (
    select 'ganado_sin_proyecto' as tipo, 'ganado_sin_proyecto:' || l.id as clave, l.id as lead_id,
           'Ganado: falta crear su proyecto' as detalle, l.updated_at as fecha
    from public.leads l
    where l.estado = 'ganado'
      and not exists (select 1 from public.clientes c where c.lead_id = l.id)
      and not exists (select 1 from public.proyectos p where p.lead_id = l.id)
    union all
    select 'entrega', 'entrega:' || p.id || ':' || e.id || ':' || e.fecha, k.lead_id,
           p.nombre || ' · ' || e.nombre, e.fecha::timestamp at time zone 'America/Santiago'
    from public.entregas e
    join public.proyectos p on p.id = e.proyecto_id
    join public.clientes k on k.id = p.cliente_id
    cross join cfg
    where e.entregada_el is null and e.fecha <= cfg.hoy + cfg.dias_entrega
      and not p.pausado and p.etapa <> 'cerrado'
    union all
    select case when c.estado = 'vencido' then 'cobro_vencido' else 'cobro_por_vencer' end,
           case when c.estado = 'vencido' then 'cobro_vencido:' else 'cobro_por_vencer:' end || c.proyecto_id || ':' || c.id || ':' || c.vencimiento,
           c.lead_id,
           c.concepto || ' · ' || c.proyecto || ' · saldo $' || replace(to_char(c.saldo, 'FM999,999,999,999'), ',', '.')
             || case when c.dias_mora > 0 then ' · ' || c.dias_mora || case when c.dias_mora = 1 then ' día' else ' días' end || ' de mora' else '' end,
           c.vencimiento::timestamp at time zone 'America/Santiago'
    from public.cobros_detalle c
    cross join cfg
    where c.estado in ('vencido', 'por_vencer') and c.vencimiento <= cfg.hoy + cfg.dias_cobro
  )
  select a.tipo, a.clave, l.id, l.nombre, l.empresa, l.telefono, null::uuid, a.detalle,
         null::text, null::text, null::text, null::date, a.fecha, p.hasta
  from avisos a
  join public.leads l on l.id = a.lead_id
  left join public.alertas_pospuestas p on p.clave = a.clave and p.hasta > now();
$$;

create function public.alertas_activas()
returns table (
  tipo text, clave text, lead_id uuid, nombre text, empresa text, telefono text, reunion_id uuid, detalle text,
  situacion text, sugerencia text, accion text, proxima_sugerida date, fecha timestamptz, pospuesta_hasta timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select * from public.alertas_comerciales()
  union all
  select * from public.alertas_proyectos()
  order by 13;
$$;

-- 6) Seguridad y permisos explícitos --------------------------------------------------------
alter table public.cobros enable row level security;
alter table public.abonos enable row level security;
create policy cobros_admin on public.cobros for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
create policy abonos_admin on public.abonos for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

revoke all on public.cobros, public.abonos, public.cobros_detalle, public.proyectos_detalle from anon, authenticated;
grant select, insert, update, delete on public.cobros, public.abonos to authenticated, service_role;
grant select on public.cobros_detalle, public.proyectos_detalle to authenticated, service_role;
revoke execute on function public.validar_abono(), public.validar_cobro() from public, anon, authenticated;
revoke execute on function public.generar_mensualidades(uuid), public.alertas_comerciales(), public.alertas_proyectos(),
  public.alertas_activas() from public, anon;
grant execute on function public.generar_mensualidades(uuid), public.alertas_comerciales(), public.alertas_proyectos(),
  public.alertas_activas() to authenticated, service_role;
