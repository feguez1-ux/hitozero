-- Permisos mínimos para que /api/publicar (service_role) lea y actualice las piezas.
-- La 0012 solo dio acceso a authenticated: marketing_por_publicar() respondía 42501.
grant select, update on public.marketing_piezas to service_role;
grant select on public.marketing_config to service_role;
