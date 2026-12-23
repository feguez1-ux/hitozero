-- Hito Zero · Publicación automática en Instagram (@hitozero_ia)
-- Una pieza sale sola solo si: está aprobada, tiene imágenes o video, llegó su fecha y hora, y
-- el interruptor "publicacion_automatica" (panel → Marketing → Skills y metas) está encendido.
-- La publica /api/publicar, que Supabase llama cada 5 minutos solo cuando hay algo pendiente.

-- 1) Datos de cada pieza ------------------------------------------------------------------
alter table public.marketing_piezas
  add column hora          time not null default '09:00',          -- hora de Chile
  add column medios        jsonb not null default '[]' check (jsonb_typeof(medios) = 'array' and jsonb_array_length(medios) <= 10),
  add column portada       text not null default '' check (char_length(portada) <= 500),  -- reels
  add column ig_estado     text not null default 'pendiente'
                           check (ig_estado in ('pendiente', 'preparando', 'enviando', 'publicada', 'error', 'manual')),
  add column ig_contenedor text,
  add column ig_huella     text,          -- contenido con que se preparó el contenedor
  add column ig_turno      timestamptz,   -- evita que dos ejecuciones trabajen la misma pieza
  add column ig_intentos   smallint not null default 0,
  add column ig_error      text not null default '',
  add column ig_media_id   text,
  add column ig_link       text not null default '',
  add column publicada_at  timestamptz;

comment on column public.marketing_piezas.medios is 'Lista [{"url": "...", "tipo": "imagen"|"video", "alt": "..."}]. Las rutas que parten con / son del sitio.';
comment on column public.marketing_piezas.ig_estado is 'manual = nunca se publica sola.';

alter table public.marketing_config add column publicacion_automatica boolean not null default false;

-- Imágenes de las piezas que Felipe ya aprobó (las vio antes de aprobar). La del 22 se sube a mano.
update public.marketing_piezas set ig_estado = 'manual', medios = (
  select jsonb_agg(jsonb_build_object('url', '/publicaciones/2026-12-22/' || n || '.jpg', 'tipo', 'imagen') order by n) from generate_series(1, 6) n)
 where fecha = '2026-12-22' and tipo = 'publicacion';
update public.marketing_piezas set medios = '[{"url": "/publicaciones/2026-12-23/1.jpg", "tipo": "imagen", "alt": "Frase \"Primero diagnosticar. Después construir.\" sobre fondo azul marino."}]'
 where fecha = '2026-12-23' and tipo = 'publicacion';

-- 2) Una pieza aprobada que cambia fuera del panel vuelve a revisión -------------------------
create or replace function public.marketing_reabrir_si_cambia()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.estado = 'aprobada' and new.estado = 'aprobada' and auth.uid() is null
     and (new.texto, new.medios, new.portada, new.tipo) is distinct from (old.texto, old.medios, old.portada, old.tipo) then
    new.estado := 'borrador';
  end if;
  return new;
end;
$$;
create trigger marketing_piezas_reabrir before update on public.marketing_piezas
  for each row execute function public.marketing_reabrir_si_cambia();

-- 3) Qué toca publicar ahora ----------------------------------------------------------------
-- Margen de 3 horas: si algo falla más tiempo que eso, no sale a deshora y el panel lo avisa.
create or replace function public.marketing_por_publicar()
returns setof public.marketing_piezas language sql stable set search_path = '' as $$
  select p.* from public.marketing_piezas p
   where p.tipo in ('publicacion', 'reel')
     and p.estado = 'aprobada'
     and (p.ig_turno is null or p.ig_turno < now() - interval '6 minutes')
     and (
       p.ig_estado = 'enviando'
       or (p.ig_estado in ('pendiente', 'preparando')
           and jsonb_array_length(p.medios) > 0
           and (p.fecha + p.hora) at time zone 'America/Santiago' between now() - interval '3 hours' and now()
           and exists (select 1 from public.marketing_config c where c.id = 1 and c.publicacion_automatica))
     )
   order by p.fecha, p.hora
   limit 3;
$$;
revoke execute on function public.marketing_por_publicar() from public, anon, authenticated;
grant execute on function public.marketing_por_publicar() to service_role;

-- 4) Tarea cada 5 minutos (usa el mismo secreto que los recordatorios) ------------------------
create or replace function public.llamar_publicar()
returns void language plpgsql security definer set search_path = '' as $$
declare
  secreto text;
begin
  if not exists (select 1 from public.marketing_por_publicar()) then
    return;
  end if;
  select decrypted_secret into secreto from vault.decrypted_secrets where name = 'cron_secret';
  if secreto is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://www.hitozero.cl/api/publicar',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secreto, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke execute on function public.llamar_publicar() from public, anon, authenticated;

select cron.schedule('publicar-instagram', '*/5 * * * *', 'select public.llamar_publicar();');

-- 5) Archivos subidos desde el panel (videos e imágenes) ---------------------------------------
-- Lectura pública por link: Instagram necesita descargar el archivo. Solo el administrador sube o borra.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marketing', 'marketing', true, 52428800, '{image/jpeg,video/mp4,video/quicktime}')
on conflict (id) do nothing;

create policy marketing_archivos_admin on storage.objects
  for all to authenticated
  using (bucket_id = 'marketing' and (select public.es_admin()))
  with check (bucket_id = 'marketing' and (select public.es_admin()));
