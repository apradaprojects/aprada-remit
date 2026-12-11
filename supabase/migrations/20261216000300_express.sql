-- ============================================================================
-- Envío exprés (clientes puntuales, sin registro completo)
--
-- Regla de diseño: un cliente exprés ES un cliente identificado (art. 4 Ley 10/2010
-- y art. 4.1 RD 304/2014): entra con un código de un solo uso enviado a su email
-- (sin contraseña), sube documento y selfie (válidos 12 meses) y todas sus
-- operaciones pasan por la misma revisión humana. Lo que cambia son los límites:
--   · máx. 3 envíos y 1.000 por trimestre natural (EUR; USD se cuenta 1:1,
--     criterio más estricto), sumando las identidades VINCULADAS (mismo
--     documento, teléfono o dispositivo), para que no se esquiven con otro email;
--   · máx. 2 beneficiarios activos;
--   · por encima: registro completo (contraseña) obligatorio.
-- Vinculación y riesgo: teléfono compartido, dispositivo compartido y tarjeta
-- usada por otro cliente generan alertas; la tarjeta compartida es alta (bloquea
-- el pago hasta revisión). La selfie se borra tras la verificación (aviso de
-- privacidad aprobado); el resto se conserva el plazo legal.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Marca de cliente exprés y validez de la verificación
-- ---------------------------------------------------------------------------
alter table public.users
  add column is_express boolean not null default false,
  add column express_started_at timestamptz,
  add column kyc_valid_until timestamptz;

create index users_express_idx on public.users (is_express) where is_express;

grant select (is_express, express_started_at, kyc_valid_until) on public.users to authenticated;

insert into public.platform_settings (key, value, description) values
  ('express_limits', '{"orders_per_quarter": 3, "amount_per_quarter": 1000, "max_beneficiaries": 2, "kyc_validity_months": 12}'::jsonb,
   'Límites del envío exprés (sin registro completo). El importe se cuenta en la moneda de envío; USD 1:1 con EUR (criterio estricto).')
on conflict (key) do nothing;

create or replace function app.express_limit(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select (value ->> p_key)::numeric from public.platform_settings where key = 'express_limits'), p_default)
$$;

-- Alta: el flujo exprés crea el usuario con metadata express=true
create or replace function app.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_express boolean := coalesce((meta ->> 'express')::boolean, false);
begin
  insert into public.users (id, email, account_type, is_express, express_started_at)
  values (new.id, new.email, 'client', v_express, case when v_express then now() end);

  insert into public.user_profiles (
    user_id, first_name, last_name, phone, country_of_residence, preferred_locale,
    terms_version, terms_accepted_at, privacy_accepted_at
  ) values (
    new.id,
    coalesce(nullif(trim(meta ->> 'first_name'), ''), '—'),
    coalesce(nullif(trim(meta ->> 'last_name'), ''), '—'),
    nullif(meta ->> 'phone', ''),
    nullif(upper(meta ->> 'country_of_residence'), ''),
    case when meta ->> 'locale' = 'en' then 'en' else 'es' end,
    nullif(meta ->> 'terms_version', ''),
    case when (meta ->> 'terms_accepted')::boolean then now() end,
    case when (meta ->> 'privacy_accepted')::boolean then now() end
  );
  return new;
end $$;

-- Verificación aprobada de un cliente exprés: válida 12 meses
create or replace function app.express_kyc_validity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kyc_status is distinct from old.kyc_status then
    if new.kyc_status = 'approved' and new.is_express then
      new.kyc_valid_until := now() + make_interval(months => app.express_limit('kyc_validity_months', 12)::int);
    elsif new.kyc_status <> 'approved' then
      new.kyc_valid_until := null;
    end if;
  end if;
  return new;
end $$;
create trigger users_express_kyc_validity before update of kyc_status on public.users
  for each row execute function app.express_kyc_validity();

-- ---------------------------------------------------------------------------
-- 2. Identidades vinculadas (mismo documento, teléfono o dispositivo)
-- ---------------------------------------------------------------------------
create table public.client_devices (
  user_id      uuid not null references public.users (id),
  device_hash  text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  primary key (user_id, device_hash)
);
create index client_devices_hash_idx on public.client_devices (device_hash);
alter table public.client_devices enable row level security;
alter table public.client_devices force row level security;
create policy client_devices_staff_read on public.client_devices for select to authenticated
  using (app.staff_can('risk.read'));
grant select on public.client_devices to authenticated;

create or replace function app.normalized_phone(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '')
$$;
create index user_profiles_phone_norm_idx on public.user_profiles (app.normalized_phone(phone));

/** Usuarios vinculados a p_user (incluido él mismo) */
create or replace function app.linked_users(p_user uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  with me as (
    select p.document_number_hash dh, app.normalized_phone(p.phone) ph
      from public.user_profiles p where p.user_id = p_user
  )
  select p_user
  union
  select p.user_id from public.user_profiles p, me
   where me.dh is not null and p.document_number_hash = me.dh
  union
  select p.user_id from public.user_profiles p, me
   where me.ph is not null and length(me.ph) >= 8 and app.normalized_phone(p.phone) = me.ph
  union
  select d2.user_id from public.client_devices d1
    join public.client_devices d2 on d2.device_hash = d1.device_hash
   where d1.user_id = p_user
$$;

-- Teléfono compartido entre clientes distintos
create or replace function app.risk_shared_phone()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_others uuid[];
begin
  if app.normalized_phone(new.phone) is null or length(app.normalized_phone(new.phone)) < 8 then
    return new;
  end if;
  if tg_op = 'UPDATE' and app.normalized_phone(new.phone) is not distinct from app.normalized_phone(old.phone) then
    return new;
  end if;
  select array_agg(p.user_id) into v_others from public.user_profiles p
   where app.normalized_phone(p.phone) = app.normalized_phone(new.phone) and p.user_id <> new.user_id;
  if v_others is not null then
    perform app.raise_risk_alert('shared_phone', 'medium', new.user_id, null,
      format('El teléfono coincide con el de %s cliente(s) más.', cardinality(v_others)),
      jsonb_build_object('other_users', to_jsonb(v_others)),
      'shared_phone:' || new.user_id || ':' || app.normalized_phone(new.phone));
  end if;
  return new;
end $$;
create trigger user_profiles_shared_phone after insert or update of phone on public.user_profiles
  for each row execute function app.risk_shared_phone();

/** El servidor registra el dispositivo (cookie aleatoria, guardada como HMAC) al entrar y al confirmar */
create or replace function public.system_register_device(p_user_id uuid, p_device_hash text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_others uuid[];
begin
  if p_device_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Huella de dispositivo no válida.' using errcode = '22023';
  end if;
  insert into public.client_devices (user_id, device_hash) values (p_user_id, p_device_hash)
  on conflict (user_id, device_hash) do update set last_seen = now();
  select array_agg(distinct d.user_id) into v_others from public.client_devices d
   where d.device_hash = p_device_hash and d.user_id <> p_user_id;
  if v_others is not null then
    perform app.raise_risk_alert('shared_device',
      case when cardinality(v_others) >= 2 then 'high' else 'medium' end::public.risk_severity,
      p_user_id, null,
      format('El mismo dispositivo lo usan %s cliente(s) más.', cardinality(v_others)),
      jsonb_build_object('other_users', to_jsonb(v_others)),
      'shared_device:' || p_user_id || ':' || cardinality(v_others));
  end if;
end $$;

-- Tarjeta (huella de Stripe) usada por otro cliente: el pago debe ser de una tarjeta propia
alter table public.card_payments
  add column card_fingerprint text check (card_fingerprint ~ '^[A-Za-z0-9]{8,32}$'),
  add column card_last4 text check (card_last4 ~ '^\d{4}$'),
  add column card_brand text check (char_length(card_brand) <= 20);
create index card_payments_fingerprint_idx on public.card_payments (card_fingerprint);

create or replace function public.system_card_fingerprint(p_session_id text, p_fingerprint text, p_last4 text, p_brand text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_cp public.card_payments;
  v_user uuid;
  v_others uuid[];
begin
  select * into v_cp from public.card_payments where checkout_session_id = p_session_id for update;
  if not found then
    return 'unknown_session';
  end if;
  if v_cp.card_fingerprint is not null then
    return 'already';
  end if;
  update public.card_payments
     set card_fingerprint = p_fingerprint, card_last4 = p_last4, card_brand = left(p_brand, 20)
   where id = v_cp.id;
  select user_id into v_user from public.remittance_orders where id = v_cp.order_id;
  select array_agg(distinct o.user_id) into v_others
    from public.card_payments c join public.remittance_orders o on o.id = c.order_id
   where c.card_fingerprint = p_fingerprint and o.user_id <> v_user;
  if v_others is not null then
    perform app.raise_risk_alert('shared_card', 'high', v_user, v_cp.order_id,
      format('La tarjeta ya se usó en operaciones de %s cliente(s) más: el pago debe hacerse con una tarjeta propia.', cardinality(v_others)),
      jsonb_build_object('other_users', to_jsonb(v_others), 'last4', p_last4),
      'shared_card:' || v_cp.order_id);
  end if;
  return 'ok';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Límites del envío exprés (en la base de datos: no se pueden saltar desde la app)
-- ---------------------------------------------------------------------------
create or replace function app.express_usage(p_user uuid)
returns table (orders integer, amount numeric, linked integer, quarter_start date)
language sql stable security definer set search_path = '' as $$
  with l as (select app.linked_users(p_user) id),
       q as (select date_trunc('quarter', now() at time zone 'Europe/Madrid')::date d)
  select count(o.*)::int, coalesce(sum(o.send_amount), 0), (select count(*)::int from l), (select d from q)
    from public.remittance_orders o
   where o.user_id in (select id from l)
     and (o.created_at at time zone 'Europe/Madrid')::date >= (select d from q)
     and o.status not in ('cancelled', 'payment_expired', 'refunded', 'payment_rejected', 'payment_not_found')
$$;

create or replace function app.enforce_express_order()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users;
  v_u record;
  v_max_n integer := app.express_limit('orders_per_quarter', 3)::int;
  v_max_amt numeric := app.express_limit('amount_per_quarter', 1000);
begin
  select * into v_user from public.users where id = new.user_id;
  if not v_user.is_express then
    return new;
  end if;
  if v_user.kyc_valid_until is null or v_user.kyc_valid_until < now() then
    raise exception 'EXPRESS_KYC: tu verificación de identidad ha caducado (válida 12 meses). Vuelve a verificarte para enviar.'
      using errcode = 'P0001';
  end if;
  select * into v_u from app.express_usage(new.user_id);
  if v_u.orders >= v_max_n then
    raise exception 'EXPRESS_LIMIT: el envío exprés permite % envíos por trimestre. Completa tu registro para seguir enviando.', v_max_n
      using errcode = 'P0001';
  end if;
  if v_u.amount + new.send_amount > v_max_amt then
    raise exception 'EXPRESS_LIMIT: el envío exprés permite hasta % por trimestre (te quedan %). Completa tu registro para enviar más.',
      v_max_amt, greatest(v_max_amt - v_u.amount, 0)
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger remittance_orders_express_limits before insert on public.remittance_orders
  for each row execute function app.enforce_express_order();

-- Fraccionamiento en exprés: dos o más envíos en 7 días cerca del límite trimestral
create or replace function app.risk_express_structuring()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
  v_sum numeric;
begin
  if not (select is_express from public.users where id = new.user_id) then
    return new;
  end if;
  select count(*), coalesce(sum(send_amount), 0) into v_n, v_sum from public.remittance_orders
   where user_id in (select app.linked_users(new.user_id))
     and created_at > now() - interval '7 days'
     and status not in ('cancelled', 'payment_expired', 'refunded', 'payment_rejected', 'payment_not_found');
  if v_n >= 2 and v_sum >= 0.8 * app.express_limit('amount_per_quarter', 1000) then
    perform app.raise_risk_alert('express_structuring', 'medium', new.user_id, new.id,
      format('Envío exprés: %s envíos en 7 días por %s (cerca del límite trimestral).', v_n, v_sum),
      jsonb_build_object('orders_7d', v_n, 'amount_7d', v_sum), 'express_structuring:' || new.id);
  end if;
  return new;
end $$;
create trigger remittance_orders_express_structuring after insert on public.remittance_orders
  for each row execute function app.risk_express_structuring();

create or replace function app.enforce_express_beneficiaries()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_max integer := app.express_limit('max_beneficiaries', 2)::int;
begin
  if (select is_express from public.users where id = new.user_id)
     and (select count(*) from public.beneficiaries where user_id = new.user_id and not is_archived) >= v_max then
    raise exception 'EXPRESS_LIMIT: el envío exprés permite % beneficiarios. Completa tu registro para añadir más.', v_max
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger beneficiaries_express_limit before insert on public.beneficiaries
  for each row execute function app.enforce_express_beneficiaries();

/** Estado del envío exprés del cliente conectado (para la app) */
create or replace function public.my_express_status()
returns table (is_express boolean, orders_used integer, orders_max integer, amount_used numeric, amount_max numeric,
               beneficiaries_used integer, beneficiaries_max integer, kyc_valid_until timestamptz, quarter_start date)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_u record;
begin
  select * into v_u from app.express_usage(v_user.id);
  return query select v_user.is_express, v_u.orders, app.express_limit('orders_per_quarter', 3)::int,
    v_u.amount, app.express_limit('amount_per_quarter', 1000),
    (select count(*)::int from public.beneficiaries b where b.user_id = v_user.id and not b.is_archived),
    app.express_limit('max_beneficiaries', 2)::int, v_user.kyc_valid_until, v_u.quarter_start;
end $$;

/**
 * Paso a cliente con registro completo. Solo lo llama el servidor (clave de sistema) después de
 * guardar la contraseña en Auth: Supabase guarda una contraseña aleatoria a los usuarios que entran
 * con código, así que la BD no puede distinguir por sí sola si el cliente ya eligió una.
 * Exige la dirección postal, que el registro completo pide y el exprés no.
 */
create or replace function public.system_complete_express_registration(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users;
begin
  select * into v_user from public.users where id = p_user_id for update;
  if not found or v_user.account_type <> 'client' or v_user.status <> 'active' then
    raise exception 'Cuenta no válida.' using errcode = 'P0001';
  end if;
  if not v_user.is_express then
    raise exception 'Tu cuenta ya tiene el registro completo.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.user_profiles p where p.user_id = p_user_id
                  and p.address_line1 is not null and p.city is not null and p.postal_code is not null) then
    raise exception 'Añade tu dirección para completar el registro.' using errcode = 'P0001';
  end if;
  update public.users set is_express = false where id = p_user_id;
  perform app.log_event('client.express_upgraded', 'users', p_user_id::text, jsonb_build_object('user_id', p_user_id));
end $$;

-- ---------------------------------------------------------------------------
-- 4. Selfie: se borra tras la verificación (aviso de privacidad del envío exprés)
-- ---------------------------------------------------------------------------
/** El servidor borra el fichero en Storage y lo deja anotado (sin perder la traza de que existió) */
create or replace function public.system_mark_kyc_file_deleted(p_verification_id uuid, p_path text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_ver public.identity_verifications;
  v_files jsonb;
begin
  select * into v_ver from public.identity_verifications where id = p_verification_id for update;
  if not found or v_ver.status not in ('approved', 'rejected') then
    return false;
  end if;
  select coalesce(jsonb_agg(case when f ->> 'path' = p_path
                                 then f - 'path' || jsonb_build_object('deleted_at', now())
                                 else f end), '[]'::jsonb)
    into v_files from jsonb_array_elements(coalesce(v_ver.metadata -> 'files', '[]'::jsonb)) f;
  update public.identity_verifications set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{files}', v_files)
   where id = p_verification_id;
  perform app.log_event('kyc.file_deleted', 'identity_verifications', p_verification_id::text,
    jsonb_build_object('kind', 'selfie'));
  return true;
end $$;

-- Verificación de identidad: el cliente exprés no necesita dirección postal (minimización)
create or replace function public.submit_identity_verification(p_files jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_prof public.user_profiles;
  v_file jsonb;
  v_kinds text[] := '{}';
  v_id uuid;
begin
  if v_user.kyc_status not in ('not_started', 'rejected', 'expired') then
    raise exception 'Ya tienes una verificación en curso o aprobada.' using errcode = 'P0001';
  end if;
  select * into v_prof from public.user_profiles where user_id = v_user.id;
  -- Envío exprés: solo lo imprescindible (documento, fecha de nacimiento, teléfono y país); sin dirección
  if v_prof.document_number_enc is null or v_prof.date_of_birth is null or v_prof.country_of_residence is null
     or v_prof.phone is null
     or (not v_user.is_express and (v_prof.address_line1 is null or v_prof.city is null or v_prof.postal_code is null)) then
    raise exception '%', case when v_user.is_express
      then 'Completa tus datos (documento, fecha de nacimiento, teléfono y país) antes de verificarte.'
      else 'Completa tu perfil (documento, fecha de nacimiento, teléfono y dirección) antes de verificarte.' end
      using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) not between 2 and 4 then
    raise exception 'Adjunta los documentos requeridos.' using errcode = '22023';
  end if;
  for v_file in select * from jsonb_array_elements(p_files) loop
    if (v_file ->> 'kind') not in ('document_front', 'document_back', 'selfie')
       or (v_file ->> 'path') !~ ('^' || v_user.id::text || '/kyc/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$') then
      raise exception 'Fichero no válido.' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects
                    where bucket_id = 'kyc-documents' and name = v_file ->> 'path') then
      raise exception 'Uno de los ficheros no se ha subido correctamente.' using errcode = 'P0001';
    end if;
    v_kinds := v_kinds || (v_file ->> 'kind');
  end loop;
  if not ('document_front' = any (v_kinds) and 'selfie' = any (v_kinds)) then
    raise exception 'Se requieren al menos el anverso del documento y un selfie.' using errcode = 'P0001';
  end if;

  insert into public.identity_verifications (user_id, provider, level, status, document_type,
                                             document_country, metadata)
  values (v_user.id, 'manual', 'basic', 'pending', v_prof.document_type, v_prof.document_country,
          jsonb_build_object('files', p_files))
  returning id into v_id;
  update public.users set kyc_status = 'pending' where id = v_user.id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Permisos
-- ---------------------------------------------------------------------------
revoke all on function public.system_register_device(uuid, text) from public, anon, authenticated;
grant execute on function public.system_register_device(uuid, text) to service_role;
revoke all on function public.system_card_fingerprint(text, text, text, text) from public, anon, authenticated;
grant execute on function public.system_card_fingerprint(text, text, text, text) to service_role;
revoke all on function public.system_mark_kyc_file_deleted(uuid, text) from public, anon, authenticated;
grant execute on function public.system_mark_kyc_file_deleted(uuid, text) to service_role;
revoke all on function public.my_express_status() from public, anon;
grant execute on function public.my_express_status() to authenticated, service_role;
revoke all on function public.system_complete_express_registration(uuid) from public, anon, authenticated;
grant execute on function public.system_complete_express_registration(uuid) to service_role;

revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.staff_can(text), app.is_staff(uuid), app.bank_account_balance(uuid) to authenticated, service_role;
