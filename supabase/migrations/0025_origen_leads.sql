-- Hito Zero · Origen de los leads confiable, para saber qué canal trae clientes.
-- 1) Nuevo origen "instagram", para los que Felipe registra a mano (mensaje directo, comentario).
-- 2) El origen puede quedar vacío ("sin registrar") y deja de suponerse "web" cuando nadie lo indica.
-- No modifica ningún lead guardado.

alter type public.lead_origen add value if not exists 'instagram' before 'meta_lead_ads';

alter table public.leads alter column origen drop not null, alter column origen drop default;

comment on column public.leads.origen is 'Por dónde entró el lead. Vacío = sin registrar.';

-- Con el origen vacío, el texto del ingreso quedaba nulo.
create or replace function public.registrar_ingreso()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.actividades (lead_id, tipo, descripcion, estado_nuevo, autor)
  values (new.id, 'sistema', 'Lead ingresado (origen: ' || coalesce(new.origen::text, 'sin registrar') || ')', new.estado, auth.uid());
  return new;
end;
$$;
