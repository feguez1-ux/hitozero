-- Hito Zero · Clientes, proyectos y entregas (hitozero.cl/panel/clientes.html)
-- Un lead Ganado pasa a cliente sin copiar sus datos: clientes solo apunta al lead, y nombre,
-- correo, teléfono y socios se siguen leyendo y editando en su ficha.
-- No modifica leads, reuniones ni documentos ya guardados.

-- 1) Tablas ---------------------------------------------------------------------------
create table public.clientes (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  -- restrict: no se puede eliminar un lead que ya es cliente (se perderían proyectos y cobros).
  lead_id     uuid not null unique references public.leads (id) on delete restrict
);
comment on table public.clientes is 'Leads ganados que pasaron a cliente. Los datos de contacto están en leads.';

create table public.proyectos (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  cliente_id    uuid not null references public.clientes (id) on delete restrict,
  lead_id       uuid references public.leads (id) on delete set null,   -- negocio que lo originó
  cotizacion    text check (char_length(cotizacion) <= 40),              -- número de la cotización de origen
  nombre        text not null check (char_length(trim(nombre)) between 1 and 160),
  descripcion   text check (char_length(descripcion) <= 5000),
  etapa         text not null default 'por_iniciar' check (etapa in
                  ('por_iniciar', 'diagnostico', 'diseno', 'implementacion', 'acompanamiento', 'operacion', 'cerrado')),
  pausado       boolean not null default false,
  fecha_inicio  date,
  -- Valor del proyecto en CLP, sin las mensualidades. El IVA se guarda aparte: 0 = sin IVA.
  neto          numeric(14, 0) not null default 0 check (neto >= 0),
  iva           numeric(14, 0) not null default 0 check (iva >= 0),
  total         numeric(14, 0) generated always as (neto + iva) stored
);
comment on table public.proyectos is 'Proyectos de cada cliente. operacion = sistema entregado y en mantención.';
create index proyectos_cliente_idx on public.proyectos (cliente_id);
create index proyectos_lead_idx on public.proyectos (lead_id);
create trigger proyectos_set_updated_at before update on public.proyectos
  for each row execute function public.set_updated_at();

create table public.entregas (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  proyecto_id  uuid not null references public.proyectos (id) on delete cascade,
  nombre       text not null check (char_length(trim(nombre)) between 1 and 200),
  fecha        date,                                   -- fecha comprometida
  entregada_el date,                                   -- vacío = pendiente
  orden        smallint not null default 0
);
comment on table public.entregas is 'Entregas comprometidas de cada proyecto.';
create index entregas_proyecto_idx on public.entregas (proyecto_id, orden);
create index entregas_pendientes_idx on public.entregas (fecha) where entregada_el is null;

-- 2) Pasar a cliente y crear el proyecto, todo o nada -----------------------------------
-- p_cliente: agrega el proyecto a un cliente existente. Sin él, usa (o crea) el cliente del lead.
-- p_entregas: [{"nombre": "...", "fecha": "AAAA-MM-DD" o null}]
create or replace function public.crear_proyecto(
  p_nombre text, p_lead uuid default null, p_cliente uuid default null, p_cotizacion text default null,
  p_neto numeric default 0, p_iva numeric default 0, p_inicio date default null, p_entregas jsonb default '[]'::jsonb
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_cliente  uuid := p_cliente;
  v_proyecto uuid;
  v_estado   public.lead_estado;
begin
  if p_lead is not null then
    select estado into v_estado from public.leads where id = p_lead for update;
    if not found then raise exception 'Lead no encontrado'; end if;
    if v_estado <> 'ganado' then raise exception 'El lead debe estar en Ganado para pasar a cliente'; end if;
  end if;
  if v_cliente is null then
    if p_lead is null then raise exception 'Falta indicar el cliente'; end if;
    insert into public.clientes (lead_id) values (p_lead) on conflict (lead_id) do nothing;
    select id into v_cliente from public.clientes where lead_id = p_lead;
  end if;
  insert into public.proyectos (cliente_id, lead_id, cotizacion, nombre, neto, iva, fecha_inicio)
  values (v_cliente, p_lead, nullif(trim(p_cotizacion), ''), trim(p_nombre), p_neto, p_iva, p_inicio)
  returning id into v_proyecto;

  insert into public.entregas (proyecto_id, nombre, fecha, orden)
  select v_proyecto, trim(e.valor ->> 'nombre'), nullif(e.valor ->> 'fecha', '')::date, e.n
  from jsonb_array_elements(p_entregas) with ordinality as e (valor, n)
  where nullif(trim(e.valor ->> 'nombre'), '') is not null;

  insert into public.actividades (lead_id, tipo, descripcion, autor)
  select coalesce(p_lead, c.lead_id), 'sistema', 'Proyecto creado: ' || trim(p_nombre), auth.uid()
  from public.clientes c where c.id = v_cliente;
  return v_proyecto;
end;
$$;

-- 3) Seguridad y permisos explícitos (este proyecto no los otorga automáticamente) -------
alter table public.clientes  enable row level security;
alter table public.proyectos enable row level security;
alter table public.entregas  enable row level security;
create policy clientes_admin on public.clientes for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
create policy proyectos_admin on public.proyectos for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
create policy entregas_admin on public.entregas for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

revoke all on public.clientes, public.proyectos, public.entregas from anon, authenticated;
grant select, insert, update, delete on public.clientes, public.proyectos, public.entregas to authenticated, service_role;
revoke execute on function public.crear_proyecto(text, uuid, uuid, text, numeric, numeric, date, jsonb) from public, anon;
grant execute on function public.crear_proyecto(text, uuid, uuid, text, numeric, numeric, date, jsonb) to authenticated;
