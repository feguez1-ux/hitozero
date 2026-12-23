-- Hito Zero · Resumen de cada reunión en la ficha del lead.
-- Aprovecha la tabla reuniones: resultado = de qué se trató, acuerdos y siguiente_paso ya existían.
-- 1) reuniones: compromisos, fecha del siguiente paso y notas originales.
-- 2) guardar_resumen_reunion(): guarda el resumen y, en la misma operación, deja el próximo paso
--    como próxima acción del lead. Así avisa una sola vez (alerta "seguimiento" de la 0018).
--    Si el lead aún estaba antes de la reunión (hasta Reunión agendada), pasa a Diagnóstico.
-- Compatible con el panel ya publicado. No modifica leads ni reuniones guardadas.
-- Las notas pueden ser confidenciales: solo las lee un administrador (RLS de la 0002).

-- 1) Datos nuevos ---------------------------------------------------------------------
alter table public.reuniones
  add column fecha_siguiente_paso date,
  add column notas text check (char_length(notas) <= 50000),
  add column compromisos jsonb not null default '[]'::jsonb
  constraint reuniones_compromisos check (
    jsonb_typeof(compromisos) = 'array'
    and jsonb_array_length(compromisos) <= 20
    and jsonb_array_length(compromisos) = jsonb_array_length(jsonb_path_query_array(
      compromisos,
      '$[*] ? (@.texto like_regex "^.{1,250}$" && (@.responsable == "nosotros" || @.responsable == "cliente")
               && (@.fecha == null || @.fecha like_regex "^\\d{4}-\\d{2}-\\d{2}$")
               && (@.hecho == true || @.hecho == false))'
    ))
  );

comment on column public.reuniones.resultado is 'De qué se trató la reunión o el proyecto.';
comment on column public.reuniones.compromisos is
  'Quién hace qué: [{"texto","responsable":"nosotros|cliente","fecha":"AAAA-MM-DD"|null,"hecho"}], máximo 20.';
comment on column public.reuniones.notas is 'Notas originales pegadas por el administrador. Confidenciales.';

-- 2) Guardar el resumen ----------------------------------------------------------------
-- p_reunion: reunión existente (agendada o ya resumida); null crea una nueva.
-- Devuelve la reunión, si el próximo paso quedó como próxima acción del lead y la etapa del lead.
create or replace function public.guardar_resumen_reunion(
  p_lead uuid,
  p_reunion uuid,
  p_fecha timestamptz,
  p_tipo public.reunion_tipo,
  p_resultado text,
  p_acuerdos text,
  p_compromisos jsonb,
  p_siguiente_paso text,
  p_fecha_siguiente_paso date,
  p_notas text
)
returns table (reunion_id uuid, proxima_actualizada boolean, etapa public.lead_estado)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_lead   public.leads;
  v_antes  public.reuniones;
  v_id     uuid;
  v_paso   text := nullif(trim(p_siguiente_paso), '');
  v_fecha  date;
  v_cambia boolean := false;
  v_nuevo  boolean;   -- primera vez que se anota el resumen de esta reunión
  v_ultima boolean;   -- no hay otra reunión realizada más reciente
begin
  if p_fecha is null or p_fecha > now() then
    raise exception 'La reunión aún no ocurre: revisa la fecha y la hora.';
  end if;
  if nullif(trim(p_resultado), '') is null and nullif(trim(p_acuerdos), '') is null and v_paso is null
     and nullif(trim(p_notas), '') is null and coalesce(jsonb_array_length(p_compromisos), 0) = 0 then
    raise exception 'Escribe al menos de qué se trató la reunión.';
  end if;
  select * into v_lead from public.leads where id = p_lead for update;
  if not found then
    raise exception 'Lead no encontrado';
  end if;
  if p_reunion is not null then
    select * into v_antes from public.reuniones where id = p_reunion and lead_id = p_lead for update;
    if not found then
      raise exception 'Reunión no encontrada';
    end if;
  end if;
  v_nuevo := v_antes.id is null or (v_antes.resultado is null and v_antes.acuerdos is null and v_antes.siguiente_paso is null
                                    and v_antes.notas is null and v_antes.compromisos = '[]'::jsonb);
  v_ultima := not exists (
    select 1 from public.reuniones r
    where r.lead_id = p_lead and r.id is distinct from p_reunion and r.estado = 'realizada' and r.fecha > p_fecha);
  if v_nuevo and v_ultima and v_lead.estado in ('nuevo', 'contactado', 'reunion_agendada') then
    v_lead.estado := 'diagnostico';
    update public.leads set estado = v_lead.estado where id = p_lead;   -- el cambio queda en el historial
  end if;
  if v_paso is not null then
    v_fecha := coalesce(p_fecha_siguiente_paso, public.proximo_habil(coalesce(public.plazo_etapa(v_lead.estado), 3)));
  end if;

  if p_reunion is null then
    insert into public.reuniones (lead_id, fecha, tipo, estado, resultado, acuerdos, compromisos,
                                  siguiente_paso, fecha_siguiente_paso, notas, autor)
    values (p_lead, p_fecha, p_tipo, 'realizada', nullif(trim(p_resultado), ''), nullif(trim(p_acuerdos), ''),
            coalesce(p_compromisos, '[]'::jsonb), v_paso, v_fecha, nullif(trim(p_notas), ''), auth.uid())
    returning id into v_id;   -- el trigger reuniones_registrar la deja en el historial
  else
    v_id := v_antes.id;
    update public.reuniones
    set fecha = p_fecha, tipo = p_tipo, estado = 'realizada',
        resultado = nullif(trim(p_resultado), ''), acuerdos = nullif(trim(p_acuerdos), ''),
        compromisos = coalesce(p_compromisos, '[]'::jsonb),
        siguiente_paso = v_paso, fecha_siguiente_paso = v_fecha, notas = nullif(trim(p_notas), '')
    where id = v_id;
    if v_antes.estado = 'agendada' then
      insert into public.actividades (lead_id, tipo, descripcion, autor)
      values (p_lead, 'reunion', 'Reunión realizada el '
              || to_char(p_fecha at time zone 'America/Santiago', 'DD-MM-YYYY HH24:MI') || ': resumen guardado', auth.uid());
    end if;
  end if;

  -- El próximo paso pasa al lead solo si es nuevo o cambió, y si no hay una reunión realizada
  -- más reciente. Corregir un resumen antiguo no debe pisar lo que está vigente.
  if v_paso is not null and v_ultima
     and v_lead.estado not in ('ganado', 'perdido')
     and (v_antes.siguiente_paso, v_antes.fecha_siguiente_paso) is distinct from (v_paso, v_fecha) then
    update public.leads set proxima_accion = left(v_paso, 300), fecha_proxima_accion = v_fecha where id = p_lead;
    v_cambia := true;
  end if;
  return query select v_id, v_cambia, v_lead.estado;
end;
$$;

-- Permisos explícitos --------------------------------------------------------------------
revoke execute on function public.guardar_resumen_reunion(uuid, uuid, timestamptz, public.reunion_tipo, text, text, jsonb, text, date, text)
  from public, anon;
grant execute on function public.guardar_resumen_reunion(uuid, uuid, timestamptz, public.reunion_tipo, text, text, jsonb, text, date, text)
  to authenticated;
grant select, insert, update, delete on public.reuniones to authenticated, service_role;
revoke all on public.reuniones from anon;
