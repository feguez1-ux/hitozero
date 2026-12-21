-- Hito Zero · Fase 8.2: costos operativos y suscripciones
-- 1) suscripciones: cada servicio que paga Hito Zero (fijo, por uso o gratis),
--    con la tarjeta donde se carga. De la tarjeta se guarda SOLO la marca/emisor
--    y los últimos 4 dígitos; nunca el número completo, vencimiento ni CVV.
-- 2) cargos: cada cobro real (de los correos de cobro), para saber cuánto se ha
--    gastado en el mes y en total.
-- Los llena Claude revisando los correos de cobro (etiqueta "Cobros") y Felipe
-- puede corregirlos. El panel los lee para el Resumen.

create table public.suscripciones (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  servicio        text not null check (char_length(servicio) between 1 and 120),
  proveedor       text check (char_length(proveedor) <= 120),
  categoria       text not null default 'software'
                  check (categoria in ('infraestructura', 'software', 'ia', 'marketing', 'comunicaciones', 'dominio', 'otro')),
  plan            text check (char_length(plan) <= 120),
  modalidad       text not null default 'mensual'
                  check (modalidad in ('mensual', 'anual', 'por_uso', 'gratis')),
  monto           numeric(12, 2) check (monto >= 0),          -- monto por periodo (null = por confirmar)
  moneda          text not null default 'CLP' check (moneda in ('CLP', 'USD')),
  tope_mensual    numeric(12, 2) check (tope_mensual >= 0),   -- límite de gasto configurado (servicios por uso)
  tarjeta_marca   text check (char_length(tarjeta_marca) <= 40),
  tarjeta_ultimos4 text check (tarjeta_ultimos4 ~ '^[0-9]{4}$'),
  proximo_cobro   date,
  estado          text not null default 'activa'
                  check (estado in ('activa', 'prueba', 'pausada', 'cancelada')),
  notas           text check (char_length(notas) <= 1000)
);

comment on table public.suscripciones is 'Servicios que paga Hito Zero y tarjeta donde se cargan (solo marca y últimos 4).';

create table public.cargos (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  suscripcion_id  uuid references public.suscripciones (id) on delete set null,
  fecha           date not null,
  descripcion     text not null check (char_length(descripcion) between 1 and 200),
  monto           numeric(12, 2) not null check (monto >= 0),
  moneda          text not null default 'CLP' check (moneda in ('CLP', 'USD')),
  estado          text not null default 'pagado' check (estado in ('pagado', 'rechazado', 'reembolsado')),
  tarjeta_marca   text check (char_length(tarjeta_marca) <= 40),
  tarjeta_ultimos4 text check (tarjeta_ultimos4 ~ '^[0-9]{4}$'),
  referencia      text check (char_length(referencia) <= 120)  -- n° de boleta o recibo, para no duplicar
);

comment on table public.cargos is 'Cobros reales de cada servicio (desde los correos de cobro).';

create unique index cargos_referencia_idx on public.cargos (referencia) where referencia is not null;
create index cargos_fecha_idx on public.cargos (fecha desc);

create trigger suscripciones_updated_at before update on public.suscripciones
  for each row execute function public.set_updated_at();

alter table public.suscripciones enable row level security;
alter table public.cargos        enable row level security;

create policy suscripciones_admin on public.suscripciones
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

create policy cargos_admin on public.cargos
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

-- Permisos explícitos (este proyecto no los otorga automáticamente).
grant select, insert, update, delete on public.suscripciones, public.cargos to service_role, authenticated;
revoke all on public.suscripciones, public.cargos from anon;
revoke truncate, references, trigger on public.suscripciones, public.cargos from authenticated;
