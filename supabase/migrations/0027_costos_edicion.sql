-- Hito Zero · Costos editables desde el panel (Resumen).
-- Felipe agrega, modifica y elimina servicios y cobros a mano. La revisión semanal
-- de correos de cobro NO debe pisar ni volver a crear lo que él tocó:
--   editado_a_mano: la fila la creó o cambió Felipe; la revisión no la modifica.
--   eliminado_at:   borrado desde el panel (se oculta, pero queda para que la
--                   revisión vea la referencia y no lo vuelva a cargar).
-- No borra ni cambia datos existentes.

alter table public.suscripciones
  add column editado_a_mano boolean not null default false,
  add column eliminado_at   timestamptz;

alter table public.cargos
  add column editado_a_mano boolean not null default false,
  add column eliminado_at   timestamptz;

comment on column public.suscripciones.editado_a_mano is 'Creado o cambiado por Felipe en el panel: la revisión automática no lo modifica.';
comment on column public.suscripciones.eliminado_at   is 'Eliminado desde el panel: oculto, y la revisión automática no lo vuelve a crear.';
comment on column public.cargos.editado_a_mano is 'Creado o cambiado por Felipe en el panel: la revisión automática no lo modifica.';
comment on column public.cargos.eliminado_at   is 'Eliminado desde el panel: oculto, y la revisión automática no lo vuelve a crear.';

create index cargos_vigentes_idx on public.cargos (fecha desc) where eliminado_at is null;
