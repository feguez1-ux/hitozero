-- Hito Zero · Socios u otras personas de la misma empresa en un lead (opcional, hasta 3)
-- y registro de todos los destinatarios de cada documento enviado.
--
-- Compatible con el panel ya publicado: solo agrega columnas con valor por defecto.
-- No modifica los leads guardados (no dispara triggers ni cambia updated_at).
-- El contacto principal sigue siendo leads.nombre / leads.correo.

alter table public.leads
  add column contactos_adicionales jsonb not null default '[]'::jsonb
  constraint leads_contactos_adicionales check (
    jsonb_typeof(contactos_adicionales) = 'array'
    and jsonb_array_length(contactos_adicionales) <= 3
    -- Todos los elementos deben traer nombre y un correo válido.
    and jsonb_array_length(contactos_adicionales) = jsonb_array_length(jsonb_path_query_array(
      contactos_adicionales,
      '$[*] ? (@.nombre like_regex "^.{1,120}$" && @.correo like_regex "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")'
    ))
  );

comment on column public.leads.contactos_adicionales is
  'Otras personas de la empresa que reciben documentos: [{"nombre","correo"}], máximo 3.';

-- Un envío = una fila, aunque vaya a varias personas (una cotización usa un solo número).
-- "para" conserva el primer destinatario; aquí van los demás.
alter table public.documentos_enviados
  add column otros_destinatarios text[] not null default '{}'
  constraint documentos_enviados_otros check (cardinality(otros_destinatarios) <= 3);

comment on column public.documentos_enviados.otros_destinatarios is
  'Destinatarios del mismo correo además de "para".';

-- Permisos: se repiten de forma explícita. RLS sigue limitando el acceso a administradores.
grant select, insert, update, delete on public.leads to authenticated, service_role;
grant select on public.documentos_enviados to authenticated;
grant select, insert on public.documentos_enviados to service_role;
revoke all on public.leads, public.documentos_enviados from anon;
