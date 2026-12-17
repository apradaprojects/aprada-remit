-- Marca YUYO: las referencias de operación pasan de «AR-» (APRADA REMIT) a «YU-».
-- Las operaciones ya creadas conservan su referencia (es la que figura en sus transferencias).
create or replace function app.generate_reference(prefix text)
returns text language sql volatile set search_path = '' as $$
  select (case when prefix = 'AR' then 'YU' else prefix end) || '-' ||
         to_char(now() at time zone 'Europe/Madrid', 'YYMMDD') || '-' ||
         upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6));
$$;
