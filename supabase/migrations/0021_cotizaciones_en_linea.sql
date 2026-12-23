-- Hito Zero · Cotizaciones que el cliente revisa y acepta en línea.
-- 1) cotizaciones: copia exacta de lo enviado (contenido + PDF + huella), aperturas y aceptación.
-- 2) cotizaciones_estado: vista con el estado de cada una (vigente, vencida, reemplazada, anulada, aceptada).
-- 3) Funciones que usa la página pública a través de api/cotizacion.js (service_role).
-- 4) seguimiento_leads(): considera la cotización en la situación y la sugerencia.
-- No modifica ningún lead guardado ni gasta números de cotización.

-- 1) Tabla ---------------------------------------------------------------------------------
create table public.cotizaciones (
  id               uuid primary key default gen_random_uuid(),
  lead_id          uuid not null references public.leads (id) on delete cascade,
  created_at       timestamptz not null default now(),
  token            text not null unique check (token ~ '^[A-Za-z0-9_-]{43}$'),   -- 256 bits al azar
  correlativo      bigint not null unique,
  numero           text not null unique check (char_length(numero) <= 40),
  monto            numeric(14, 0) not null check (monto > 0),
  vence            date not null,                        -- se puede aceptar hasta el final de ese día
  contenido        jsonb not null,                       -- lo que muestra la página
  pdf_base64       text not null,                        -- el mismo PDF que se adjuntó
  huella           text not null check (huella ~ '^[0-9a-f]{64}$'),   -- sha256 del PDF: identifica la versión
  autor            uuid references auth.users (id) on delete set null,

  -- Señales del cliente
  aperturas        integer not null default 0,
  primera_apertura timestamptz,
  ultima_apertura  timestamptz,
  consultas        smallint not null default 0,
  ultima_consulta  timestamptz,

  -- Aceptación (una sola vez) o anulación
  aceptada_at      timestamptz,
  aceptada_por     text check (char_length(aceptada_por) between 3 and 120),
  aceptada_texto   text check (char_length(aceptada_texto) <= 1000),   -- lo que declaró al aceptar
  anulada_at       timestamptz,
  constraint cotizaciones_aceptacion check (
    (aceptada_at is null and aceptada_por is null and aceptada_texto is null)
    or (aceptada_at is not null and aceptada_por is not null and aceptada_texto is not null and anulada_at is null))
);

comment on table public.cotizaciones is 'Cotizaciones enviadas, con enlace propio para que el cliente las acepte en línea.';
create index cotizaciones_lead_idx on public.cotizaciones (lead_id, correlativo desc);

-- Lo enviado no cambia nunca, la aceptación se escribe una sola vez y una aceptada no se borra.
create or replace function public.proteger_cotizacion()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_libres text[] := array['aperturas', 'primera_apertura', 'ultima_apertura', 'consultas', 'ultima_consulta'];
begin
  if tg_op = 'DELETE' then
    if old.aceptada_at is not null then
      raise exception 'La cotización N° % fue aceptada por el cliente: no se puede eliminar', old.numero;
    end if;
    return old;
  end if;
  if old.aceptada_at is null and old.anulada_at is null then
    v_libres := v_libres || array['aceptada_at', 'aceptada_por', 'aceptada_texto', 'anulada_at'];
  end if;
  -- "autor" queda vacío si algún día se borra ese usuario.
  if new.autor is null then v_libres := v_libres || array['autor']; end if;
  if to_jsonb(new) - v_libres is distinct from to_jsonb(old) - v_libres then
    raise exception 'La cotización N° % ya no se puede modificar', old.numero;
  end if;
  return new;
end;
$$;
create trigger cotizaciones_proteger
  before update or delete on public.cotizaciones
  for each row execute function public.proteger_cotizacion();

alter table public.cotizaciones enable row level security;
create policy cotizaciones_admin_lee on public.cotizaciones
  for select to authenticated using ((select public.es_admin()));
create policy cotizaciones_admin_anula on public.cotizaciones
  for update to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));

-- 2) Estado ----------------------------------------------------------------------------------
-- Una cotización posterior para el mismo cliente reemplaza a las anteriores que no se aceptaron.
create view public.cotizaciones_estado with (security_invoker = true) as
  select c.id, c.lead_id, c.created_at, c.token, c.correlativo, c.numero, c.monto, c.vence, c.contenido, c.huella,
         c.aperturas, c.primera_apertura, c.ultima_apertura, c.consultas, c.ultima_consulta,
         c.aceptada_at, c.aceptada_por, c.aceptada_texto, c.anulada_at,
         case
           when c.aceptada_at is not null then 'aceptada'
           when c.anulada_at is not null then 'anulada'
           when exists (select 1 from public.cotizaciones n where n.lead_id = c.lead_id and n.correlativo > c.correlativo) then 'reemplazada'
           when c.vence < (now() at time zone 'America/Santiago')::date then 'vencida'
           else 'vigente'
         end as estado
  from public.cotizaciones c;

-- 3) Lo que hace el cliente ---------------------------------------------------------------------
-- Apertura con señales de una persona (ver cotizacion/cotizacion.js). Varias en 30 minutos cuentan como una.
create or replace function public.abrir_cotizacion(p_token text)
returns void language sql security invoker set search_path = '' as $$
  update public.cotizaciones
  set aperturas = aperturas + 1, primera_apertura = coalesce(primera_apertura, now()), ultima_apertura = now()
  where token = p_token and (ultima_apertura is null or ultima_apertura < now() - interval '30 minutes');
$$;

-- Deja una tarea para hoy en el lead y la muestra aunque ese aviso estuviera pospuesto.
-- Devuelve lo que Felipe tenía anotado, para conservarlo en el historial.
create or replace function public.tarea_por_cotizacion(p_lead uuid, p_accion text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_hoy   date := (now() at time zone 'America/Santiago')::date;
  v_antes text;
begin
  select nullif(concat_ws(' · ', nullif(trim(proxima_accion), ''), to_char(fecha_proxima_accion, 'DD-MM-YYYY')), '')
    into v_antes from public.leads where id = p_lead;
  update public.leads set proxima_accion = p_accion, fecha_proxima_accion = v_hoy where id = p_lead;
  delete from public.alertas_pospuestas where clave = 'seguimiento:' || p_lead || ':' || v_hoy;
  return coalesce(E'\nAntes tenías anotado: ' || v_antes, '');
end;
$$;

-- Acepta la cotización. Devuelve 'ok', 'ya_aceptada', 'version' (no es la que se mostró), 'no_existe'
-- o el estado que lo impide (vencida, reemplazada, anulada).
-- Aceptar no es pagar: el lead pasa a Negociación y Felipe lo pasa a Ganado cuando recibe el pago.
create or replace function public.aceptar_cotizacion(p_token text, p_huella text, p_nombre text, p_texto text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  c        record;
  v_lead   uuid;
  l        record;
  v_extra  text := '';
begin
  select lead_id into v_lead from public.cotizaciones where token = p_token;
  if not found then return 'no_existe'; end if;
  -- Bloquear el lead ordena dos aceptaciones a la vez, y una aceptación con el envío de otra cotización.
  select id, estado, motivo_perdida into l from public.leads where id = v_lead for update;
  select * into c from public.cotizaciones_estado where token = p_token;
  if c.estado = 'aceptada' then return 'ya_aceptada'; end if;
  if c.estado <> 'vigente' then return c.estado; end if;
  if c.huella is distinct from p_huella then return 'version'; end if;

  update public.cotizaciones
  set aceptada_at = now(), aceptada_por = trim(p_nombre), aceptada_texto = p_texto
  where token = p_token;

  if l.estado <> 'ganado' then
    if l.estado = 'perdido' then v_extra := E'\nEstaba en Perdido: ' || l.motivo_perdida; end if;
    update public.leads set estado = 'negociacion', motivo_perdida = null where id = v_lead;
  end if;
  v_extra := v_extra || public.tarea_por_cotizacion(v_lead, 'Coordinar el pago inicial de la cotización N° ' || c.numero);

  insert into public.actividades (lead_id, tipo, descripcion, resultado)
  values (v_lead, 'sistema', trim(p_nombre) || ' aceptó en línea la cotización N° ' || c.numero || v_extra, 'respondio');
  return 'ok';
end;
$$;

-- Consulta del cliente. Devuelve 'ok', 'limite' o 'no_existe'.
create or replace function public.consultar_cotizacion(p_token text, p_nombre text, p_mensaje text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  c record;
begin
  select id, lead_id, numero, consultas into c from public.cotizaciones where token = p_token for update;
  if not found then return 'no_existe'; end if;
  if c.consultas >= 10 then return 'limite'; end if;
  update public.cotizaciones set consultas = consultas + 1, ultima_consulta = now() where id = c.id;
  insert into public.actividades (lead_id, tipo, descripcion, resultado)
  values (c.lead_id, 'sistema',
          'Consulta de ' || trim(p_nombre) || ' por la cotización N° ' || c.numero || E':\n' || trim(p_mensaje)
            || public.tarea_por_cotizacion(c.lead_id, 'Responder la consulta por la cotización N° ' || c.numero), 'respondio');
  return 'ok';
end;
$$;

-- 4) Seguimiento por lead (igual a la 0018, más la cotización) ---------------------------------------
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
           reu.futura, reu.sin_resultado,
           cot.numero as cot_numero, cot.estado as cot_estado, cot.vence as cot_vence,
           cot.ultima_apertura as cot_abierta, cot.aceptada_at as cot_aceptada,
           cot.ultima_consulta > coalesce(sal.created_at, '-infinity') as cot_consulta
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
    -- Última cotización que sigue en juego (ni anulada ni reemplazada).
    left join lateral (
      select c.* from public.cotizaciones_estado c
      where c.lead_id = l.id and c.estado in ('vigente', 'vencida', 'aceptada')
      order by c.correlativo desc limit 1
    ) cot on true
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
           when f.cot_estado = 'aceptada' then
             'Aceptó la cotización N° ' || f.cot_numero || ' ' || public.hace_dias(f.dia - (f.cot_aceptada at time zone 'America/Santiago')::date)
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
         end
         || case
              when f.msj_id is not null or f.cot_estado is null or f.cot_estado = 'aceptada' then ''
              else '. Cotización N° ' || f.cot_numero || ': '
                || case when f.cot_abierta is null then 'sin abrir'
                        else 'abierta ' || public.hace_dias(f.dia - (f.cot_abierta at time zone 'America/Santiago')::date) end
                || case when f.cot_estado = 'vencida' then ', venció ' || public.hace_dias(f.dia - f.cot_vence)
                        when f.cot_vence = f.dia then ', vence hoy'
                        when f.cot_vence - f.dia = 1 then ', vence mañana'
                        else ', vence en ' || (f.cot_vence - f.dia) || ' días' end
            end,
         case when f.msj_id is not null then left(f.msj_texto, 200) else nullif(trim(f.proxima_accion), '') end,
         case
           when f.msj_id is not null then 'Respóndele desde su ficha.'
           when f.estado = 'ganado' then null
           when f.cot_estado = 'aceptada' then
             'Coordina el pago inicial y la fecha de inicio. Cuando pague, pásalo a Ganado.'
           when f.cot_consulta then
             case f.via when 'correo' then 'Envía un correo' when 'whatsapp' then 'Escribe por WhatsApp' else 'Llama' end
             || ' para responder su consulta sobre la cotización.'
           when f.intentos >= 3 then
             case f.via when 'correo' then 'Envía un último correo' when 'whatsapp' then 'Escribe un último WhatsApp' else 'Haz una última llamada' end
             || ' y, si no hay respuesta, pásalo a Perdido.'
           else
             case f.via when 'correo' then 'Envía un correo' when 'whatsapp' then 'Escribe por WhatsApp' else 'Llama' end
             || case
                  when f.cot_estado = 'vencida' then ' para saber si sigue interesado y enviarle una cotización actualizada.'
                  when f.cot_estado = 'vigente' and f.cot_abierta is null then ' para confirmar que recibió la cotización.'
                  when f.cot_estado = 'vigente' then ' para resolver dudas: ya abrió la cotización.'
                  else case f.estado
                  when 'nuevo' then ' para conocer su necesidad y proponer la reunión de diagnóstico.'
                  when 'contactado' then ' para acordar la fecha de la reunión de diagnóstico.'
                  when 'reunion_agendada' then ' para confirmar la fecha de la reunión.'
                  when 'diagnostico' then ' para presentar la cotización.'
                  when 'propuesta' then ' para saber si revisó la propuesta y resolver dudas.'
                  when 'negociacion' then ' para acordar condiciones y fecha de cierre.'
                  end
                end
         end,
         case
           when f.msj_id is not null then 'responder'
           when f.estado = 'ganado' then null
           when f.via <> 'correo' then f.via
           when f.cot_estado = 'vencida' and f.intentos < 3 then 'cotizacion'
           when f.intentos >= 3 or f.cot_estado is not null then 'seguimiento'
           when f.estado in ('nuevo', 'contactado') then 'reunion'
           when f.estado = 'diagnostico' then 'cotizacion'
           else 'seguimiento'
         end,
         case when f.estado <> 'ganado' then public.proximo_habil(public.plazo_etapa(f.estado)) end,
         p.hasta
  from final f
  left join public.alertas_pospuestas p on p.clave = f.clave and p.hasta > now();
$$;

-- Permisos explícitos ----------------------------------------------------------------------------
revoke all on public.cotizaciones, public.cotizaciones_estado from public, anon, authenticated;
grant select on public.cotizaciones, public.cotizaciones_estado to authenticated;
grant update (anulada_at) on public.cotizaciones to authenticated;
grant select, insert, update, delete on public.cotizaciones to service_role;
grant select on public.cotizaciones_estado to service_role;
grant select, delete on public.alertas_pospuestas to service_role;
revoke execute on function public.proteger_cotizacion(), public.abrir_cotizacion(text), public.tarea_por_cotizacion(uuid, text),
  public.aceptar_cotizacion(text, text, text, text), public.consultar_cotizacion(text, text, text),
  public.seguimiento_leads() from public, anon, authenticated;
grant execute on function public.abrir_cotizacion(text), public.tarea_por_cotizacion(uuid, text),
  public.aceptar_cotizacion(text, text, text, text), public.consultar_cotizacion(text, text, text) to service_role;
grant execute on function public.seguimiento_leads() to authenticated, service_role;
