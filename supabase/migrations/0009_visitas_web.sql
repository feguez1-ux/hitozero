-- Hito Zero · Fase 8.3: contador propio de visitas a hitozero.cl
-- Usa la misma tabla eventos_web con un tipo nuevo, 'visita'. Sin cookies ni
-- identificadores personales: se guarda la página, el origen (UTM o sitio de
-- referencia), si es la primera visita del navegador en 30 días y el tipo de
-- dispositivo. Escribe solo api/evento.js (service_role); el panel lee.

alter table public.eventos_web drop constraint eventos_web_tipo_check;
alter table public.eventos_web add constraint eventos_web_tipo_check
  check (tipo in ('whatsapp_click', 'visita'));

alter table public.eventos_web
  add column nueva        boolean,
  add column dispositivo  text check (dispositivo in ('movil', 'escritorio'));

comment on column public.eventos_web.nueva is 'Visita: true si es la primera de ese navegador en 30 días (visitante nuevo).';
