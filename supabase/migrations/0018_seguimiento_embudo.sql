-- Hito Zero · Seguimiento en el embudo: a quién retomar, hace cuánto no responde y qué hacer.
-- 1) actividades.resultado: si en ese contacto el cliente respondió o no.
-- 2) alertas_config: plazo en días por etapa (reemplaza los plazos sueltos de la 0011).
-- 3) seguimiento_leads(): situación, sugerencia y alerta de cada lead abierto (reglas, sin IA).
-- 4) alertas_activas(): ahora usa seguimiento_leads(), con una sola alerta comercial por lead.
-- 5) registrar_contacto(): anota qué pasó y reprograma el próximo seguimiento.
-- No modifica ningún lead guardado.

-- 1) Resultado del contacto -----------------------------------------------------------
alter table public.actividades
  add column resultado text check (resultado in ('sin_respuesta', 'respondio'));

comment on column public.actividades.resultado is 'Lo que indicó Felipe: el cliente no contestó o respondió. Vacío = no se sabe.';

-- 2) Plazos por etapa -----------------------------------------------------------------
alter table public.alertas_config
  drop column horas_sin_contactar,
  drop column dias_cotizacion,
  add column dias_nuevo             smallint not null default 1 check (dias_nuevo between 1 and 60),
  add column dias_contactado        smallint not null default 3 check (dias_contactado between 1 and 60),
  add column dias_reunion_agendada  smallint not null default 2 check (dias_reunion_agendada between 1 and 60),
  add column dias_diagnostico       smallint not null default 3 check (dias_diagnostico between 1 and 60),
  add column dias_propuesta         smallint not null default 3 check (dias_propuesta between 1 and 60),
  add column dias_negociacion       smallint not null default 2 check (dias_negociacion between 1 and 60);

-- Días sin movimiento permitidos en una etapa.
create or replace function public.plazo_etapa(p_estado public.lead_estado)
returns integer
language sql stable security invoker set search_path = ''
as $$
  select case p_estado
    when 'nuevo' then c.dias_nuevo
    when 'contactado' then c.dias_contactado
    when 'reunion_agendada' then c.dias_reunion_agendada
    when 'diagnostico' then c.dias_diagnostico
    when 'propuesta' then c.dias_propuesta
    when 'negociacion' then c.dias_negociacion
  end::integer
  from public.alertas_config c where c.id = 1;
$$;

-- Hoy + n días en Santiago; si cae en fin de semana, el lunes.
create or replace function public.proximo_habil(p_dias integer)
returns date
language sql stable set search_path = ''
as $$
  select d + case extract(isodow from d)::integer when 6 then 2 when 7 then 1 else 0 end
  from (select (now() at time zone 'America/Santiago')::date + p_dias as d) x;
$$;

create or replace function public.hace_dias(p_dias integer)
returns text
language sql immutable set search_path = ''
as $$
  select case when p_dias <= 0 then 'hoy' when p_dias = 1 then 'ayer' else 'hace ' || p_dias || ' días' end;
$$;

-- 3) Seguimiento por lead -------------------------------------------------------------
-- Qué se sabe de cada contacto:
--   * salida:    correo (Plantillas o anotado), llamada o WhatsApp enviado.
--   * respuesta: Felipe marcó "Respondió", el cliente escribió al WhatsApp de la empresa
--                o se realizó una reunión.
-- Las respuestas por correo no llegan al sistema: por eso el texto dice "sin respuesta registrada"
-- y solo dice "no contestó" cuando Felipe lo marcó.
create or replace function public.seguimiento_leads()
returns table (
  lead_id          uuid,
  nombre           text,
  empresa          text,
  telefono         text,
  estado           public.lead_estado,
  tipo             text,         -- whatsapp | seguimiento | retomar | null (nada pendiente)
  clave            text,
  fecha            timestamptz,  -- desde cuándo está pendiente
  situacion        text,
  detalle          text,         -- próxima acción anotada por Felipe, o el mensaje del cliente
  sugerencia       text,
  accion           text,         -- responder | llamar | whatsapp | reunion | seguimiento | cotizacion
  proxima_sugerida date,
  pospuesta_hasta  timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with hoy as (
    select (now() at time zone 'America/Santiago')::date as dia
  ),
  base as (
    select l.* from public.leads l where l.estado <> 'perdido'
  ),
  salidas as (
    select a.lead_id, a.created_at, a.tipo::text as canal, a.resultado
    from public.actividades a
    where a.tipo in ('correo', 'llamada')
       or (a.tipo = 'whatsapp' and a.autor is not null)   -- sin autor = mensajes del webhook
    union all
    select w.lead_id, w.created_at, 'whatsapp', null
    from public.whatsapp_conversacion w
    where w.autor in ('agente', 'felipe')
  ),
  respuestas as (
    select a.lead_id, a.created_at, 'respuesta' as via
    from public.actividades a where a.resultado = 'respondio'
    union all
    select w.lead_id, w.created_at, 'respuesta'
    from public.whatsapp_conversacion w where w.autor = 'cliente'
    union all
    select r.lead_id, r.fecha, 'reunion'
    from public.reuniones r
    where r.fecha <= now()
      and (r.estado = 'realizada' or (r.estado = 'agendada' and nullif(trim(r.resultado), '') is not null))
  ),
  datos as (
    select l.id, l.nombre, l.empresa, l.telefono, l.correo, l.estado, l.agente_activo, l.created_at,
           l.proxima_accion, l.fecha_proxima_accion,
           resp.created_at as resp_at, resp.via as resp_via,
           sal.created_at as sal_at, sal.canal, sal.resultado,
           coalesce(n.intentos, 0) as intentos,
           m.id as msj_id, m.texto as msj_texto, m.created_at as msj_at,
           greatest(l.created_at, resp.created_at, sal.created_at, mov.ultimo) as movimiento,
           reu.futura, reu.sin_resultado
    from base l
    left join lateral (
      select r.created_at, r.via from respuestas r
      where r.lead_id = l.id order by r.created_at desc limit 1
    ) resp on true
    left join lateral (
      select s.created_at, s.canal, s.resultado from salidas s
      where s.lead_id = l.id order by s.created_at desc limit 1
    ) sal on true
    -- Intentos desde la última respuesta. Varios envíos del mismo día por el mismo canal son uno.
    left join lateral (
      select count(distinct (s.canal, (s.created_at at time zone 'America/Santiago')::date))::integer as intentos
      from salidas s
      where s.lead_id = l.id and s.created_at > coalesce(resp.created_at, '-infinity')
    ) n on true
    left join lateral (
      select max(a.created_at) as ultimo from public.actividades a
      where a.lead_id = l.id and a.tipo in ('nota', 'cambio_estado')
    ) mov on true
    -- Último mensaje de WhatsApp, si es del cliente y nadie lo ha respondido: la asistente está
    -- pausada en ese lead, o pasaron 30 minutos y no contestó.
    left join lateral (
      select u.id, u.texto, u.created_at
      from (
        select w.* from public.whatsapp_conversacion w
        where w.lead_id = l.id and w.autor <> 'sistema'
        order by w.created_at desc, w.id desc limit 1
      ) u
      where u.autor = 'cliente'
        and (not l.agente_activo or u.created_at < now() - interval '30 minutes')
        and not exists (
          select 1 from public.actividades a
          where a.lead_id = l.id and a.created_at > u.created_at
            and a.tipo in ('nota', 'llamada', 'correo', 'reunion'))
    ) m on true
    cross join lateral (
      select coalesce(bool_or(r.fecha > now()), false) as futura,
             coalesce(bool_or(r.fecha <= now() and r.fecha > now() - interval '30 days'
               and nullif(trim(r.resultado), '') is null), false) as sin_resultado
      from public.reuniones r
      where r.lead_id = l.id and r.estado = 'agendada'
    ) reu
  ),
  clasificado as (
    select d.*, h.dia,
           h.dia - (d.movimiento at time zone 'America/Santiago')::date as dias_quieto,
           d.intentos > 0 as espera,
           case
             when d.msj_id is not null then 'whatsapp'
             when d.estado = 'ganado' then null
             when d.fecha_proxima_accion <= h.dia then 'seguimiento'
             -- Con fecha futura, reunión futura o reunión por registrar, no se insiste.
             when d.fecha_proxima_accion is null and not d.futura and not d.sin_resultado
               and h.dia - (d.movimiento at time zone 'America/Santiago')::date >= public.plazo_etapa(d.estado) then 'retomar'
           end as tipo
    from datos d cross join hoy h
  ),
  -- Canal sugerido: primero llamar; si no resulta, cambiar de canal; al tercer intento, correo de cierre.
  con_canal as (
    select c.*,
           case
             when c.telefono is null then 'correo'
             when c.correo is null then case when c.espera and c.canal = 'llamada' then 'whatsapp' else 'llamar' end
             when c.intentos >= 3 then 'correo'
             when c.espera and c.canal = 'llamada' then 'whatsapp'
             when c.espera and c.canal = 'whatsapp' then 'correo'
             else 'llamar'
           end as via
    from clasificado c
  ),
  final as (
    select c.*,
           case c.tipo
             when 'whatsapp' then 'whatsapp:' || c.msj_id
             when 'seguimiento' then 'seguimiento:' || c.id || ':' || c.fecha_proxima_accion
             when 'retomar' then 'retomar:' || c.id || ':' || (c.movimiento at time zone 'America/Santiago')::date
           end as clave
    from con_canal c
  )
  select f.id, f.nombre, f.empresa, f.telefono, f.estado, f.tipo, f.clave,
         case f.tipo
           when 'whatsapp' then f.msj_at
           when 'seguimiento' then f.fecha_proxima_accion::timestamp at time zone 'America/Santiago'
           when 'retomar' then f.movimiento
         end,
         case
           when f.msj_id is not null then
             'Te escribió por WhatsApp ' || public.hace_dias(f.dia - (f.msj_at at time zone 'America/Santiago')::date) || ' y falta responder'
           when f.espera then
             case
               when f.resultado = 'sin_respuesta' then 'No contestó tu llamada'
               when f.canal = 'llamada' then 'Llamada hecha'
               when f.canal = 'correo' then 'Correo enviado'
               else 'WhatsApp enviado'
             end || case when f.resultado = 'sin_respuesta' then ' de ' else ' ' end
             || public.hace_dias(f.dia - (f.sal_at at time zone 'America/Santiago')::date)
             || case when f.resultado = 'sin_respuesta' then '' else ', sin respuesta registrada' end
             || case when f.intentos > 1 then '. Van ' || f.intentos || ' intentos' else '' end
           when f.resp_at is not null then
             case when f.resp_via = 'reunion' then 'Se reunieron ' else 'Respondió ' end
             || public.hace_dias(f.dia - (f.resp_at at time zone 'America/Santiago')::date)
           else 'Sin contacto registrado. Ingresó ' || public.hace_dias(f.dia - (f.created_at at time zone 'America/Santiago')::date)
         end,
         case when f.msj_id is not null then left(f.msj_texto, 200) else nullif(trim(f.proxima_accion), '') end,
         case
           when f.msj_id is not null then 'Respóndele desde su ficha.'
           when f.estado = 'ganado' then null
           when f.intentos >= 3 then
             case f.via when 'correo' then 'Envía un último correo' when 'whatsapp' then 'Escribe un último WhatsApp' else 'Haz una última llamada' end
             || ' y, si no hay respuesta, pásalo a Perdido.'
           else
             case f.via when 'correo' then 'Envía un correo' when 'whatsapp' then 'Escribe por WhatsApp' else 'Llama' end
             || case f.estado
                  when 'nuevo' then ' para conocer su necesidad y proponer la reunión de diagnóstico.'
                  when 'contactado' then ' para acordar la fecha de la reunión de diagnóstico.'
                  when 'reunion_agendada' then ' para confirmar la fecha de la reunión.'
                  when 'diagnostico' then ' para presentar la cotización.'
                  when 'propuesta' then ' para saber si revisó la propuesta y resolver dudas.'
                  when 'negociacion' then ' para acordar condiciones y fecha de cierre.'
                end
         end,
         case
           when f.msj_id is not null then 'responder'
           when f.estado = 'ganado' then null
           when f.via <> 'correo' then f.via
           when f.intentos >= 3 then 'seguimiento'
           when f.estado in ('nuevo', 'contactado') then 'reunion'
           when f.estado = 'diagnostico' then 'cotizacion'
           else 'seguimiento'
         end,
         case when f.estado <> 'ganado' then public.proximo_habil(public.plazo_etapa(f.estado)) end,
         p.hasta
  from final f
  left join public.alertas_pospuestas p on p.clave = f.clave and p.hasta > now();
$$;

-- 4) Alertas (página Alertas, contador y correo diario) ----------------------------------
drop function public.alertas_activas();
create function public.alertas_activas()
returns table (
  tipo             text,
  clave            text,
  lead_id          uuid,
  nombre           text,
  empresa          text,
  telefono         text,
  reunion_id       uuid,
  detalle          text,
  situacion        text,
  sugerencia       text,
  accion           text,
  proxima_sugerida date,
  fecha            timestamptz,
  pospuesta_hasta  timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.tipo, s.clave, s.lead_id, s.nombre, s.empresa, s.telefono, null::uuid, s.detalle, s.situacion,
         s.sugerencia, s.accion, s.proxima_sugerida, s.fecha, s.pospuesta_hasta
  from public.seguimiento_leads() s
  where s.tipo is not null

  union all
  select r.tipo, r.clave, l.id, l.nombre, l.empresa, l.telefono, r.id, r.detalle, null, null, null, null, r.fecha, p.hasta
  from (
    select 'reunion_proxima' as tipo, 'reunion_proxima:' || r.id as clave, r.id, r.lead_id, r.fecha,
           case when r.tipo = 'online' then 'Online' else 'Presencial' || coalesce(' en ' || r.lugar, '') end
             || case when r.confirmada then ' · confirmada por el cliente' else ' · sin confirmar' end as detalle
    from public.reuniones r
    cross join public.alertas_config c
    where c.id = 1 and r.estado = 'agendada' and r.fecha > now()
      and r.fecha <= now() + make_interval(hours => c.horas_reunion)
    union all
    -- Reunión que ya pasó y quedó sin resultado (últimos 30 días).
    select 'reunion_sin_resultado', 'reunion_sin_resultado:' || r.id, r.id, r.lead_id, r.fecha,
           'Falta registrar cómo resultó'
    from public.reuniones r
    where r.estado = 'agendada' and nullif(trim(r.resultado), '') is null
      and r.fecha + make_interval(mins => r.duracion_min) < now()
      and r.fecha > now() - interval '30 days'
  ) r
  join public.leads l on l.id = r.lead_id
  left join public.alertas_pospuestas p on p.clave = r.clave and p.hasta > now()
  order by 13;
$$;

-- 5) Registrar qué pasó -------------------------------------------------------------------
-- p_que: 'no_contesto' (llamó y no contestó), 'escribi' (le escribió por WhatsApp), 'respondio'.
-- Sin p_fecha, el próximo seguimiento queda según el plazo de la etapa. Devuelve esa fecha.
create or replace function public.registrar_contacto(
  p_lead uuid, p_que text, p_accion text default null, p_fecha date default null
)
returns date
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_estado public.lead_estado;
  v_fecha  date;
begin
  if p_que is null or p_que not in ('no_contesto', 'escribi', 'respondio') then
    raise exception 'Opción no válida';
  end if;
  select estado into v_estado from public.leads where id = p_lead for update;
  if not found then
    raise exception 'Lead no encontrado';
  end if;

  insert into public.actividades (lead_id, tipo, descripcion, resultado, autor)
  values (p_lead,
          case p_que when 'no_contesto' then 'llamada' when 'escribi' then 'whatsapp' else 'nota' end::public.actividad_tipo,
          case p_que when 'no_contesto' then 'Llamada: no contestó' when 'escribi' then 'Mensaje enviado por WhatsApp' else 'El cliente respondió' end
            || coalesce('. Próximo paso: ' || nullif(trim(p_accion), ''), ''),
          case p_que when 'no_contesto' then 'sin_respuesta' when 'respondio' then 'respondio' end,
          auth.uid());

  if v_estado in ('ganado', 'perdido') then
    return null;
  end if;
  v_fecha := coalesce(p_fecha, public.proximo_habil(public.plazo_etapa(v_estado)));
  update public.leads
  set fecha_proxima_accion = v_fecha,
      proxima_accion = coalesce(nullif(trim(p_accion), ''), nullif(trim(proxima_accion), ''), 'Volver a contactar')
  where id = p_lead;
  return v_fecha;
end;
$$;

-- Permisos explícitos ---------------------------------------------------------------------
revoke execute on function public.plazo_etapa(public.lead_estado), public.proximo_habil(integer),
  public.hace_dias(integer), public.seguimiento_leads(), public.alertas_activas(),
  public.registrar_contacto(uuid, text, text, date) from public, anon;
grant execute on function public.plazo_etapa(public.lead_estado), public.proximo_habil(integer),
  public.hace_dias(integer), public.seguimiento_leads(), public.alertas_activas() to authenticated, service_role;
grant execute on function public.registrar_contacto(uuid, text, text, date) to authenticated;
