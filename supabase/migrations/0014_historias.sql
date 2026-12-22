-- Hito Zero · Historias de Instagram en la publicación automática
-- Una pieza "historia" lleva una o más imágenes verticales que salen de a una, en orden.
-- Rigen las mismas reglas de 0013: solo piezas aprobadas, en su fecha y hora, con el interruptor encendido.

alter table public.marketing_piezas drop constraint marketing_piezas_tipo_check;
alter table public.marketing_piezas add constraint marketing_piezas_tipo_check
  check (tipo in ('publicacion', 'reel', 'historia', 'campana', 'plan'));

alter table public.marketing_piezas add column ig_avance smallint not null default 0 check (ig_avance >= 0);
comment on column public.marketing_piezas.ig_avance is 'Historias: cuántas imágenes de la pieza ya salieron.';

-- Si cambian las imágenes de una historia, se parte de nuevo por la primera.
create or replace function public.marketing_historia_reinicia()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.ig_avance := 0;
  return new;
end;
$$;
create trigger marketing_historia_reinicia before update on public.marketing_piezas
  for each row when (old.tipo = 'historia' and new.medios is distinct from old.medios)
  execute function public.marketing_historia_reinicia();

-- Igual que en 0013, y ahora incluye las historias.
create or replace function public.marketing_por_publicar()
returns setof public.marketing_piezas language sql stable set search_path = '' as $$
  select p.* from public.marketing_piezas p
   where p.tipo in ('publicacion', 'reel', 'historia')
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
