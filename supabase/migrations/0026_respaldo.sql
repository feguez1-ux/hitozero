-- Hito Zero · Respaldo diario cifrado de los datos
--
-- Cómo funciona:
--   1. En /panel/respaldo.html Felipe crea su clave. El navegador genera un par de llaves PGP:
--      la pública (solo cifra) y la privada, protegida con esa clave. La clave nunca sale del navegador.
--   2. Cada noche un script en su Google Drive llama a respaldo_generar(). La base arma una copia
--      de TODAS las tablas de public, la cifra con la llave pública y la entrega ya cifrada.
--   3. El script guarda el archivo, comprueba que quedó idéntico y avisa con respaldo_confirmar().
--   4. Si pasan más de 30 horas sin una copia confirmada, respaldo_estado() lo marca atrasado
--      (lo muestran Alertas y el correo de pendientes).
--
-- Las tablas nuevas de public entran solas: no hay que editar nada aquí.
-- NO incluye archivos de Supabase Storage (respaldo_estado cuenta los privados), contraseñas de
-- usuarios ni secretos de Vault. Recuperación: ver supabase/RESPALDO.md.

create extension if not exists pgcrypto with schema extensions;

create table public.respaldo_config (
  id            smallint primary key default 1 check (id = 1),
  llave_publica text not null,
  llave_privada text not null,          -- protegida con la clave de Felipe; viaja dentro de cada copia
  token_hash    text not null,          -- sha256 del token del script; el token no se guarda
  creada_en     timestamptz not null default now()
);

create table public.respaldo_copias (
  id            bigint generated always as identity primary key,
  creada_en     timestamptz not null default now(),
  filas         integer not null,
  tamano        integer not null,
  confirmada_en timestamptz,
  archivo       text                    -- identificador del archivo en Google Drive
);

comment on table public.respaldo_config is 'Llaves y token del respaldo cifrado. Una sola fila.';
comment on table public.respaldo_copias is 'Registro de copias generadas; confirmada_en indica que quedó guardada y verificada en Drive.';

-- Tablas que entran en la copia: todas las de public, salvo las del propio respaldo.
create or replace function public.respaldo_tablas()
returns table (tabla text, columnas jsonb)
language sql stable security definer set search_path = '' as $$
  select c.relname::text,
         (select jsonb_agg(a.attname order by a.attnum)
          from pg_catalog.pg_attribute a
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '')
  from pg_catalog.pg_class c
  where c.relnamespace = 'public'::regnamespace
    and c.relkind in ('r', 'p') and not c.relispartition
    and c.relname not in ('respaldo_config', 'respaldo_copias')
    and not exists (select 1 from pg_catalog.pg_depend d
                    where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  order by c.relname;
$$;

-- Arma la copia sin cifrar. Es "stable" para que todas las tablas se lean en el mismo instante.
-- Uso interno: nadie puede llamarla desde la API.
create or replace function public.respaldo_armar()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t         record;
  filas     jsonb;
  tablas    jsonb := '{}'::jsonb;
  migs      jsonb := '[]'::jsonb;
begin
  for t in select * from public.respaldo_tablas() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t.tabla) into filas;
    tablas := tablas || jsonb_build_object(t.tabla, jsonb_build_object('columnas', t.columnas, 'filas', filas));
  end loop;
  -- Las migraciones aplicadas permiten reconstruir la estructura aunque falte el repositorio.
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute 'select coalesce(jsonb_agg(jsonb_build_object(''version'', version, ''nombre'', name, ''sql'', statements) order by version), ''[]''::jsonb)
             from supabase_migrations.schema_migrations' into migs;
  end if;
  return jsonb_build_object(
    'formato', 1,
    'generado_en', now(),
    'tablas', tablas,
    'usuarios', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'email', email)), '[]'::jsonb) from auth.users),
    'migraciones', migs
  );
end;
$$;

create or replace function public.respaldo_token_valido(p_token text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.respaldo_config
    where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
  );
$$;

-- La llama el script de Google Drive. Solo entrega datos ya cifrados.
create or replace function public.respaldo_generar(p_token text)
returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '60s' as $$
declare
  cfg     public.respaldo_config;
  datos   jsonb;
  cifrado text;
  total   integer;
  copia   bigint;
begin
  if not public.respaldo_token_valido(p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select * into cfg from public.respaldo_config where id = 1;
  datos := public.respaldo_armar();
  select coalesce(sum(jsonb_array_length(value -> 'filas')), 0) into total from jsonb_each(datos -> 'tablas');
  cifrado := extensions.armor(extensions.pgp_pub_encrypt(
    datos::text, extensions.dearmor(cfg.llave_publica), 'cipher-algo=aes256, compress-algo=1, unicode-mode=1'));

  delete from public.respaldo_copias where creada_en < now() - interval '400 days';
  insert into public.respaldo_copias (filas, tamano) values (total, length(cifrado)) returning id into copia;
  return jsonb_build_object(
    'tipo', 'respaldo-hitozero', 'formato', 1, 'id', copia, 'generado_en', datos -> 'generado_en',
    'llave_privada', cfg.llave_privada, 'datos', cifrado);
end;
$$;

-- El script confirma que el archivo quedó guardado y es idéntico al que recibió.
create or replace function public.respaldo_confirmar(p_token text, p_id bigint, p_archivo text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.respaldo_token_valido(p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  update public.respaldo_copias set confirmada_en = now(), archivo = left(p_archivo, 200)
  where id = p_id and confirmada_en is null;
  return found;
end;
$$;

-- Desde el panel: guarda las llaves y el token. Prueba la llave pública antes de aceptarla.
create or replace function public.respaldo_configurar(p_publica text, p_privada text, p_token_hash text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' or p_privada not like '-----BEGIN PGP PRIVATE KEY BLOCK-----%' then
    raise exception 'Configuración de respaldo no válida';
  end if;
  perform extensions.pgp_pub_encrypt('prueba', extensions.dearmor(p_publica));
  insert into public.respaldo_config (id, llave_publica, llave_privada, token_hash)
  values (1, p_publica, p_privada, p_token_hash)
  on conflict (id) do update set llave_publica = excluded.llave_publica, llave_privada = excluded.llave_privada,
    token_hash = excluded.token_hash, creada_en = now();
end;
$$;

-- Estado para el panel y para el correo de pendientes.
create or replace function public.respaldo_estado()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cfg    public.respaldo_config;
  ultima public.respaldo_copias;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.es_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select * into cfg from public.respaldo_config where id = 1;
  select * into ultima from public.respaldo_copias where confirmada_en is not null order by confirmada_en desc limit 1;
  return jsonb_build_object(
    'configurado', cfg.id is not null,
    'ultima', ultima.confirmada_en,
    'filas', ultima.filas,
    'atrasado', cfg.id is not null
      and greatest(cfg.creada_en, ultima.confirmada_en) < now() - interval '30 hours',
    'archivos_fuera', (select count(*) from storage.objects o join storage.buckets b on b.id = o.bucket_id where not b.public)
  );
end;
$$;

-- Filas actuales por tabla, para comparar con una copia antes de recuperar.
create or replace function public.respaldo_conteo()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t record;
  n bigint;
  r jsonb := '{}'::jsonb;
begin
  if not public.es_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  for t in select tabla from public.respaldo_tablas() loop
    execute format('select count(*) from public.%I', t.tabla) into n;
    r := r || jsonb_build_object(t.tabla, n);
  end loop;
  return r;
end;
$$;

-- Seguridad: las tablas no se leen ni escriben desde la API; todo pasa por las funciones.
alter table public.respaldo_config enable row level security;
alter table public.respaldo_copias enable row level security;
revoke all on public.respaldo_config, public.respaldo_copias from public, anon, authenticated, service_role;

revoke execute on function public.respaldo_tablas(), public.respaldo_armar(), public.respaldo_token_valido(text)
  from public, anon, authenticated, service_role;
revoke execute on function public.respaldo_generar(text), public.respaldo_confirmar(text, bigint, text),
  public.respaldo_configurar(text, text, text), public.respaldo_estado(), public.respaldo_conteo()
  from public, anon, authenticated, service_role;

-- anon: el script de Drive no tiene sesión; lo que lo autoriza es el token.
grant execute on function public.respaldo_generar(text), public.respaldo_confirmar(text, bigint, text) to anon;
grant execute on function public.respaldo_configurar(text, text, text), public.respaldo_conteo() to authenticated;
grant execute on function public.respaldo_estado() to authenticated, service_role;
