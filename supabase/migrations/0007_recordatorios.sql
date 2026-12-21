-- Hito Zero · Agente WhatsApp: recordatorios de reuniones
-- Cada 5 minutos Supabase llama a https://www.hitozero.cl/api/recordatorios
-- (pg_cron programa la tarea; pg_net hace la llamada HTTP).
--
-- La llamada lleva un secreto compartido (CRON_SECRET). Esta migración lo genera al azar
-- y lo guarda en Supabase Vault con el nombre "cron_secret"; nadie lo ve en el código.
-- Felipe lo copia a Vercel (variable CRON_SECRET) desde el SQL Editor con:
--   select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret';

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Secreto compartido (solo si no existe).
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'cron_secret',
      'Secreto que Supabase envía a /api/recordatorios (variable CRON_SECRET en Vercel)'
    );
  end if;
end;
$$;

-- Llama al endpoint de recordatorios. security definer: lee Vault sin dar acceso a nadie más.
create or replace function public.llamar_recordatorios()
returns void language plpgsql security definer set search_path = '' as $$
declare
  secreto text;
begin
  select decrypted_secret into secreto from vault.decrypted_secrets where name = 'cron_secret';
  if secreto is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://www.hitozero.cl/api/recordatorios',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secreto, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;

revoke execute on function public.llamar_recordatorios() from public, anon, authenticated;

-- Tarea programada cada 5 minutos (si ya existe con este nombre, se reemplaza).
select cron.schedule('recordatorios-reuniones', '*/5 * * * *', 'select public.llamar_recordatorios();');
