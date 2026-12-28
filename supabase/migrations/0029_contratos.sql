-- Hito Zero · Contrato de servicios desde el cotizador (panel → Plantillas).
-- 1) propuestas.contrato: datos de las partes y cláusulas cambiadas para ese cliente. Vacío: contrato base (api/_lib/contrato.js).
--    Va aparte de "datos" para que guardar o duplicar una propuesta en el cotizador no lo toque.
-- 2) documentos_enviados acepta la plantilla "contrato".

alter table public.propuestas add column contrato jsonb
  check (contrato is null or (jsonb_typeof(contrato) = 'object' and pg_column_size(contrato) < 100000));

alter table public.documentos_enviados drop constraint documentos_enviados_plantilla_check;
alter table public.documentos_enviados add constraint documentos_enviados_plantilla_check
  check (plantilla in ('reunion', 'seguimiento', 'cotizacion', 'nda', 'contrato'));
