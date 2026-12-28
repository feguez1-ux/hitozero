-- Hito Zero · Aviso para el cierre del día (Mi semana, en el Resumen).
-- Lo envía /api/recordatorios, que ya corre cada 5 minutos: no hay tareas nuevas.
alter table public.alertas_config
  add column cierre_hora   time default '20:00',              -- hora de Santiago; vacía = sin aviso
  add column ultimo_cierre date not null default '2000-01-01'; -- día del último aviso, para enviarlo una vez
