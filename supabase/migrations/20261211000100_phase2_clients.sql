-- =============================================================================
-- APRADA REMIT · 0011 · Fase 2: perfil, verificación de identidad, beneficiarios,
-- tasas comerciales (gestión) y motor de cotizaciones.
--
-- Principios:
--  · Toda escritura de negocio pasa por funciones RPC SECURITY DEFINER que validan
--    identidad (auth.uid()), permisos de personal + MFA (app.staff_can) y reglas.
--  · Los identificadores sensibles llegan YA cifrados desde el servidor (AES-256-GCM);
--    la base de datos nunca ve el valor en claro.
--  · El cálculo de una cotización se hace aquí, en numeric, con la tasa y comisión
--    activas leídas bajo bloqueo compartido. El cliente nunca envía tasa ni comisión.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0) Utilidades de validación
-- ---------------------------------------------------------------------------
create or replace function app.is_ciphertext(p text)
returns boolean language sql immutable as $$
  select p ~ '^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$';
$$;

create or replace function app.is_hmac(p text)
returns boolean language sql immutable as $$
  select p ~ '^[0-9a-f]{64}$';
$$;

create or replace function app.setting_numeric(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::numeric from public.platform_settings where key = p_key), p_default);
$$;

create or replace function app.require_client()
returns public.users language plpgsql stable security definer set search_path = '' as $$
declare
  v_user public.users;
begin
  if auth.uid() is null then
    raise exception 'Sesión no válida.' using errcode = '42501';
  end if;
  select * into v_user from public.users where id = auth.uid();
  if not found or v_user.account_type <> 'client' then
    raise exception 'Operación reservada a clientes.' using errcode = '42501';
  end if;
  if v_user.status <> 'active' then
    raise exception 'Tu cuenta no está activa. Contacta con soporte.' using errcode = '42501';
  end if;
  return v_user;
end $$;

create or replace function app.require_staff(p_permission text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.staff_can(p_permission) then
    raise exception 'No autorizado (se requiere % con MFA).', p_permission using errcode = '42501';
  end if;
end $$;

insert into public.platform_settings (key, value, description) values
  ('rate_max_deviation_percent', '10', 'Desviación máxima (%) de una tasa frente a la referencia o a la tasa activa sin confirmación expresa'),
  ('quotes_per_minute_limit', '10', 'Cotizaciones máximas por cliente y minuto'),
  ('max_beneficiaries_per_client', '25', 'Beneficiarios activos máximos por cliente'),
  ('min_client_age_years', '18', 'Edad mínima del cliente')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 1) Perfil del cliente
-- ---------------------------------------------------------------------------
-- El perfil deja de editarse con UPDATE directo: pasa por RPC con reglas.
revoke update on public.user_profiles from authenticated;
drop policy if exists user_profiles_self_update on public.user_profiles;

create or replace function public.update_my_profile(
  p_first_name text, p_last_name text, p_phone text, p_country_of_residence text,
  p_address_line1 text, p_address_line2 text, p_city text, p_postal_code text, p_region text,
  p_preferred_locale text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_prof public.user_profiles;
begin
  select * into v_prof from public.user_profiles where user_id = v_user.id for update;
  -- Tras enviar la verificación, el nombre legal queda bloqueado (cambio vía soporte).
  if v_user.kyc_status in ('pending', 'in_review', 'approved')
     and (trim(p_first_name), trim(p_last_name)) is distinct from (v_prof.first_name, v_prof.last_name) then
    raise exception 'Tu nombre está verificado y no puede cambiarse desde la app. Contacta con soporte.'
      using errcode = 'P0001';
  end if;
  update public.user_profiles set
    first_name           = trim(p_first_name),
    last_name            = trim(p_last_name),
    phone                = nullif(trim(p_phone), ''),
    country_of_residence = nullif(upper(trim(p_country_of_residence)), ''),
    address_line1        = nullif(trim(p_address_line1), ''),
    address_line2        = nullif(trim(p_address_line2), ''),
    city                 = nullif(trim(p_city), ''),
    postal_code          = nullif(trim(p_postal_code), ''),
    region               = nullif(trim(p_region), ''),
    preferred_locale     = coalesce(nullif(p_preferred_locale, ''), 'es')
  where user_id = v_user.id;
end $$;

create or replace function public.update_my_identity_document(
  p_document_type text, p_document_country text,
  p_document_number_enc text, p_document_number_hash text, p_document_last4 text,
  p_date_of_birth date
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_min_age integer := app.setting_numeric('min_client_age_years', 18)::integer;
begin
  if v_user.kyc_status in ('pending', 'in_review', 'approved') then
    raise exception 'Tus datos de identidad están en revisión o verificados y no pueden modificarse.'
      using errcode = 'P0001';
  end if;
  if not app.is_ciphertext(p_document_number_enc) or not app.is_hmac(p_document_number_hash)
     or p_document_last4 !~ '^[A-Z0-9]{1,4}$' then
    raise exception 'Datos de documento no válidos.' using errcode = '22023';
  end if;
  if p_date_of_birth is null or p_date_of_birth > (current_date - make_interval(years => v_min_age)) then
    raise exception 'Debes ser mayor de % años.', v_min_age using errcode = 'P0001';
  end if;
  -- Un documento solo puede pertenecer a una cuenta (prevención de cuentas duplicadas).
  if exists (select 1 from public.user_profiles
              where document_number_hash = p_document_number_hash and user_id <> v_user.id) then
    perform app.log_event('kyc.duplicate_document', 'user_profiles', v_user.id::text, '{}'::jsonb);
    raise exception 'No se pudo registrar el documento. Contacta con soporte.' using errcode = 'P0001';
  end if;
  update public.user_profiles set
    document_type        = p_document_type,
    document_country     = upper(p_document_country),
    document_number_enc  = p_document_number_enc,
    document_number_hash = p_document_number_hash,
    document_last4       = p_document_last4,
    date_of_birth        = p_date_of_birth
  where user_id = v_user.id;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Verificación de identidad (manual en DEMO; preparada para proveedor KYC)
-- ---------------------------------------------------------------------------
create unique index identity_verifications_one_open
  on public.identity_verifications (user_id) where status in ('pending', 'in_review');

-- Los documentos se suben desde el servidor (service_role) tras validar tipo y tamaño.
-- Esta función solo registra la solicitud y comprueba que los ficheros existen y son del usuario.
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
  if v_prof.document_number_enc is null or v_prof.date_of_birth is null or v_prof.address_line1 is null
     or v_prof.city is null or v_prof.postal_code is null or v_prof.country_of_residence is null
     or v_prof.phone is null then
    raise exception 'Completa tu perfil (documento, fecha de nacimiento, teléfono y dirección) antes de verificarte.'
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

create or replace function public.admin_review_identity(p_verification_id uuid, p_decision text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ver public.identity_verifications;
  v_status public.kyc_status;
begin
  perform app.require_staff('kyc.review');
  if p_decision not in ('approve', 'reject', 'start_review') then
    raise exception 'Decisión no válida.' using errcode = '22023';
  end if;
  select * into v_ver from public.identity_verifications where id = p_verification_id for update;
  if not found then
    raise exception 'Verificación inexistente.' using errcode = 'P0001';
  end if;
  if v_ver.status not in ('pending', 'in_review') then
    raise exception 'Esta verificación ya está resuelta (%).', v_ver.status using errcode = 'P0001';
  end if;
  if v_ver.user_id = auth.uid() then
    raise exception 'No puedes revisar tu propia verificación.' using errcode = '42501';
  end if;
  if p_decision = 'reject' and coalesce(char_length(trim(p_reason)), 0) < 5 then
    raise exception 'Indica el motivo del rechazo.' using errcode = 'P0001';
  end if;

  v_status := case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'in_review' end;
  update public.identity_verifications set
    status           = v_status,
    reviewed_at      = case when p_decision = 'start_review' then null else now() end,
    reviewed_by      = auth.uid(),
    rejection_reason = case when p_decision = 'reject' then trim(p_reason) end
  where id = v_ver.id;
  update public.users set kyc_status = v_status where id = v_ver.user_id;

  if p_decision <> 'start_review' then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_ver.user_id, 'kyc.' || v_status::text,
            case when p_decision = 'approve' then 'Identidad verificada' else 'Verificación rechazada' end,
            case when p_decision = 'approve' then 'Tu identidad ha sido verificada. Ya puedes enviar dinero.'
                 else 'No hemos podido verificar tu identidad: ' || trim(p_reason) end,
            jsonb_build_object('verification_id', v_ver.id));
  end if;
  perform app.log_event('kyc.' || p_decision, 'identity_verifications', v_ver.id::text,
                        jsonb_build_object('user_id', v_ver.user_id));
end $$;

-- ---------------------------------------------------------------------------
-- 3) Beneficiarios y cuentas venezolanas (versionadas)
-- ---------------------------------------------------------------------------
-- Valida y normaliza los datos de una cuenta de cobro (ya cifrados en servidor).
create or replace function app.validate_payout_account(
  p_payout_method text, p_bank_code text, p_account_type public.ve_account_type,
  p_account_number_enc text, p_account_number_hash text, p_account_last4 text,
  p_pago_movil_phone text, p_holder_document_type text, p_holder_document_enc text,
  p_holder_document_last4 text
) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.ve_banks where code = p_bank_code and is_active) then
    raise exception 'Banco no válido.' using errcode = '22023';
  end if;
  if p_holder_document_type not in ('V', 'E', 'J', 'P', 'G') or not app.is_ciphertext(p_holder_document_enc)
     or p_holder_document_last4 !~ '^[0-9A-Z]{1,4}$' then
    raise exception 'Documento del titular no válido.' using errcode = '22023';
  end if;
  if p_payout_method = 'bank_transfer' then
    if p_account_type not in ('corriente', 'ahorro') or not app.is_ciphertext(p_account_number_enc)
       or not app.is_hmac(p_account_number_hash) or p_account_last4 !~ '^[0-9]{4}$'
       or p_pago_movil_phone is not null then
      raise exception 'Datos de cuenta bancaria no válidos.' using errcode = '22023';
    end if;
  elsif p_payout_method = 'pago_movil' then
    if p_account_type <> 'pago_movil' or p_pago_movil_phone !~ '^\+584[0-9]{9}$'
       or p_account_number_enc is not null then
      raise exception 'Datos de Pago Móvil no válidos.' using errcode = '22023';
    end if;
  else
    raise exception 'Método de cobro no válido.' using errcode = '22023';
  end if;
end $$;

create or replace function public.create_beneficiary(
  p_first_name text, p_last_name text, p_alias text,
  p_document_type text, p_document_number_enc text, p_document_number_hash text, p_document_last4 text,
  p_payout_method text, p_bank_code text, p_account_type public.ve_account_type,
  p_account_number_enc text, p_account_number_hash text, p_account_last4 text,
  p_pago_movil_phone text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_max integer := app.setting_numeric('max_beneficiaries_per_client', 25)::integer;
  v_id uuid;
begin
  -- Serializa altas del mismo cliente (límite y duplicados coherentes)
  perform pg_advisory_xact_lock(hashtext('beneficiaries:' || v_user.id::text));
  if (select count(*) from public.beneficiaries where user_id = v_user.id and not is_archived) >= v_max then
    raise exception 'Has alcanzado el máximo de % beneficiarios activos.', v_max using errcode = 'P0001';
  end if;
  if p_document_type not in ('V', 'E', 'J', 'P', 'G') or not app.is_ciphertext(p_document_number_enc)
     or not app.is_hmac(p_document_number_hash) then
    raise exception 'Documento del beneficiario no válido.' using errcode = '22023';
  end if;
  perform app.validate_payout_account(p_payout_method, p_bank_code, p_account_type, p_account_number_enc,
    p_account_number_hash, p_account_last4, p_pago_movil_phone, p_document_type, p_document_number_enc,
    p_document_last4);
  if p_payout_method = 'bank_transfer' and exists (
      select 1 from public.beneficiary_accounts a join public.beneficiaries b on b.id = a.beneficiary_id
       where b.user_id = v_user.id and not b.is_archived and a.is_current
         and a.account_number_hash = p_account_number_hash) then
    raise exception 'Ya tienes un beneficiario con esa cuenta.' using errcode = 'P0001';
  end if;

  insert into public.beneficiaries (user_id, first_name, last_name, alias, document_type,
                                    document_number_enc, document_number_hash, document_last4)
  values (v_user.id, trim(p_first_name), trim(p_last_name), nullif(trim(p_alias), ''), p_document_type,
          p_document_number_enc, p_document_number_hash, p_document_last4)
  returning id into v_id;

  insert into public.beneficiary_accounts (beneficiary_id, version, payout_method, bank_code, account_type,
    account_number_enc, account_number_hash, account_last4, pago_movil_phone, holder_document_type,
    holder_document_enc, holder_document_last4, is_current, change_confirmed_at, created_by)
  values (v_id, 1, p_payout_method, p_bank_code, p_account_type, p_account_number_enc, p_account_number_hash,
          p_account_last4, p_pago_movil_phone, p_document_type, p_document_number_enc, p_document_last4,
          true, now(), v_user.id);
  return v_id;
end $$;

-- Cambiar la cuenta de cobro: nunca se edita, se crea una versión nueva confirmada
-- expresamente por el cliente (doble confirmación). Las órdenes existentes conservan
-- la versión con la que se crearon.
create or replace function public.change_beneficiary_account(
  p_beneficiary_id uuid,
  p_payout_method text, p_bank_code text, p_account_type public.ve_account_type,
  p_account_number_enc text, p_account_number_hash text, p_account_last4 text,
  p_pago_movil_phone text, p_confirmed boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_ben public.beneficiaries;
  v_cur public.beneficiary_accounts;
  v_new uuid;
begin
  if p_confirmed is not true then
    raise exception 'Debes confirmar expresamente el cambio de cuenta.' using errcode = 'P0001';
  end if;
  select * into v_ben from public.beneficiaries where id = p_beneficiary_id for update;
  if not found or v_ben.user_id <> v_user.id then
    raise exception 'Beneficiario inexistente.' using errcode = 'P0001';
  end if;
  if v_ben.is_archived then
    raise exception 'El beneficiario está archivado.' using errcode = 'P0001';
  end if;
  perform app.validate_payout_account(p_payout_method, p_bank_code, p_account_type, p_account_number_enc,
    p_account_number_hash, p_account_last4, p_pago_movil_phone, v_ben.document_type,
    v_ben.document_number_enc, v_ben.document_last4);
  select * into v_cur from public.beneficiary_accounts
   where beneficiary_id = v_ben.id and is_current for update;
  if (v_cur.payout_method, v_cur.bank_code, v_cur.account_type, v_cur.account_number_hash, v_cur.pago_movil_phone)
     is not distinct from (p_payout_method, p_bank_code, p_account_type, p_account_number_hash, p_pago_movil_phone) then
    raise exception 'Los datos son iguales a los actuales.' using errcode = 'P0001';
  end if;

  update public.beneficiary_accounts set is_current = false, superseded_at = now() where id = v_cur.id;
  insert into public.beneficiary_accounts (beneficiary_id, version, payout_method, bank_code, account_type,
    account_number_enc, account_number_hash, account_last4, pago_movil_phone, holder_document_type,
    holder_document_enc, holder_document_last4, is_current, change_confirmed_at, created_by)
  values (v_ben.id, v_cur.version + 1, p_payout_method, p_bank_code, p_account_type, p_account_number_enc,
          p_account_number_hash, p_account_last4, p_pago_movil_phone, v_cur.holder_document_type,
          v_cur.holder_document_enc, v_cur.holder_document_last4, true, now(), v_user.id)
  returning id into v_new;
  update public.beneficiary_accounts set superseded_by = v_new where id = v_cur.id;
  perform app.log_event('beneficiary.account_changed', 'beneficiaries', v_ben.id::text,
                        jsonb_build_object('from_version', v_cur.version, 'to_version', v_cur.version + 1));
  return v_new;
end $$;

create or replace function public.update_beneficiary_alias(p_beneficiary_id uuid, p_alias text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
begin
  update public.beneficiaries set alias = nullif(trim(p_alias), '')
   where id = p_beneficiary_id and user_id = v_user.id;
  if not found then
    raise exception 'Beneficiario inexistente.' using errcode = 'P0001';
  end if;
end $$;

create or replace function public.set_beneficiary_archived(p_beneficiary_id uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_max integer := app.setting_numeric('max_beneficiaries_per_client', 25)::integer;
begin
  perform pg_advisory_xact_lock(hashtext('beneficiaries:' || v_user.id::text));
  if p_archived is false
     and (select count(*) from public.beneficiaries where user_id = v_user.id and not is_archived) >= v_max then
    raise exception 'Has alcanzado el máximo de % beneficiarios activos.', v_max using errcode = 'P0001';
  end if;
  update public.beneficiaries set is_archived = coalesce(p_archived, true)
   where id = p_beneficiary_id and user_id = v_user.id;
  if not found then
    raise exception 'Beneficiario inexistente.' using errcode = 'P0001';
  end if;
end $$;

-- Los datos identificativos del beneficiario no se editan (solo alias y archivado).
create or replace function app.guard_beneficiary_update()
returns trigger language plpgsql as $$
begin
  if (new.user_id, new.first_name, new.last_name, new.document_type, new.document_number_enc,
      new.document_number_hash, new.document_last4, new.created_at)
     is distinct from
     (old.user_id, old.first_name, old.last_name, old.document_type, old.document_number_enc,
      old.document_number_hash, old.document_last4, old.created_at) then
    raise exception 'Los datos de identidad de un beneficiario no se modifican: cree uno nuevo.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger beneficiaries_guard before update on public.beneficiaries
  for each row execute function app.guard_beneficiary_update();
create trigger beneficiaries_no_delete before delete on public.beneficiaries
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------------
-- 4) Comisiones y tasas comerciales APRADA (gestión desde el Back Office)
-- ---------------------------------------------------------------------------
alter table public.commercial_rates
  add column scheduled_by        uuid references public.users (id),
  add column deactivation_reason text check (char_length(deactivation_reason) <= 300),
  add column deviation_acknowledged boolean not null default false;
alter table public.commercial_rates
  add constraint commercial_rates_scheduled_by_chk check (status <> 'scheduled' or scheduled_by is not null);

-- Cálculo de comisión idéntico a src/lib/money.ts (ROUND_HALF_UP a 2 decimales)
create or replace function app.compute_fee(p_amount numeric, p_fee public.fees)
returns numeric language sql immutable as $$
  select round(
    case when p_fee.max_fee is null
         then greatest(p_fee.fixed_amount + p_amount * p_fee.percent / 100, p_fee.min_fee)
         else least(greatest(p_fee.fixed_amount + p_amount * p_fee.percent / 100, p_fee.min_fee), p_fee.max_fee)
    end, 2);
$$;

create or replace function public.admin_create_fee(
  p_name text, p_currency public.source_currency, p_fixed_amount numeric, p_percent numeric,
  p_min_fee numeric, p_max_fee numeric, p_min_send_amount numeric, p_max_send_amount numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app.require_staff('rates.manage');
  if coalesce(char_length(trim(p_name)), 0) not between 3 and 80 then
    raise exception 'Nombre no válido.' using errcode = '22023';
  end if;
  -- La comisión mínima debe dejar importe neto positivo en el envío mínimo
  if app.compute_fee(p_min_send_amount, row(null, p_name, p_currency, p_fixed_amount, p_percent, p_min_fee,
       p_max_fee, p_min_send_amount, p_max_send_amount, false, null, now())::public.fees) >= p_min_send_amount then
    raise exception 'La comisión supera el importe mínimo de envío.' using errcode = 'P0001';
  end if;
  insert into public.fees (name, source_currency, fixed_amount, percent, min_fee, max_fee,
                           min_send_amount, max_send_amount, is_active, created_by)
  values (trim(p_name), p_currency, round(p_fixed_amount, 2), p_percent, round(p_min_fee, 2), round(p_max_fee, 2),
          round(p_min_send_amount, 2), round(p_max_send_amount, 2), false, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.admin_create_rate(
  p_currency public.source_currency, p_rate numeric, p_reference_rate numeric,
  p_reference_source_code text, p_margin_percent numeric, p_fee_id uuid, p_notes text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_fee public.fees;
  v_src smallint;
  v_rate numeric(20, 8);
  v_margin numeric(7, 4);
  v_id uuid;
begin
  perform app.require_staff('rates.manage');
  select * into v_fee from public.fees where id = p_fee_id;
  if not found or v_fee.source_currency <> p_currency then
    raise exception 'La comisión no existe o no corresponde a la moneda %.', p_currency using errcode = 'P0001';
  end if;
  if p_reference_source_code is not null then
    select id into v_src from public.exchange_sources where code = p_reference_source_code;
    if v_src is null then
      raise exception 'Fuente de referencia desconocida.' using errcode = 'P0001';
    end if;
  end if;
  if p_reference_rate is not null and p_reference_rate <= 0 then
    raise exception 'Tasa de referencia no válida.' using errcode = '22023';
  end if;

  if p_rate is not null then
    v_rate := round(p_rate, 8);                           -- tasa manual
    v_margin := case when p_reference_rate is null then 0
                     else round((1 - v_rate / p_reference_rate) * 100, 4) end;
  elsif p_reference_rate is not null and p_margin_percent is not null then
    if p_margin_percent <= -50 or p_margin_percent >= 50 then
      raise exception 'Margen fuera de rango.' using errcode = '22023';
    end if;
    v_rate := round(p_reference_rate * (1 - p_margin_percent / 100), 8);   -- referencia − margen
    v_margin := round(p_margin_percent, 4);
  else
    raise exception 'Indica una tasa manual o una referencia con margen.' using errcode = '22023';
  end if;
  if v_rate <= 0 then
    raise exception 'La tasa resultante no es válida.' using errcode = '22023';
  end if;

  insert into public.commercial_rates (source_currency, rate, reference_rate, reference_source_id,
                                       margin_percent, fee_id, status, notes, created_by)
  values (p_currency, v_rate, p_reference_rate, v_src, v_margin, p_fee_id, 'draft',
          nullif(trim(p_notes), ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Comprueba desviaciones grandes (errores de tecleo) frente a la referencia y a la activa
create or replace function app.rate_deviation_check(p_rate public.commercial_rates, p_acknowledged boolean)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_max numeric := app.setting_numeric('rate_max_deviation_percent', 10);
  v_active numeric;
begin
  if p_acknowledged then return; end if;
  if p_rate.reference_rate is not null and abs(p_rate.rate / p_rate.reference_rate - 1) * 100 > v_max then
    raise exception 'DEVIATION: la tasa se desvía más de un % %% de la referencia. Confirma expresamente.', v_max
      using errcode = 'P0001';
  end if;
  select rate into v_active from public.commercial_rates
   where source_currency = p_rate.source_currency and status = 'active' and id <> p_rate.id;
  if v_active is not null and abs(p_rate.rate / v_active - 1) * 100 > v_max then
    raise exception 'DEVIATION: la tasa se desvía más de un % %% de la tasa activa. Confirma expresamente.', v_max
      using errcode = 'P0001';
  end if;
end $$;

-- Activación efectiva (interna). La anterior pasa a 'superseded'. La comisión de la tasa
-- pasa a ser la vigente para su moneda. Serializado por moneda.
create or replace function app.do_activate_rate(p_rate_id uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rate public.commercial_rates;
begin
  select * into v_rate from public.commercial_rates where id = p_rate_id;
  perform pg_advisory_xact_lock(hashtext('commercial_rate:' || v_rate.source_currency::text));
  select * into v_rate from public.commercial_rates where id = p_rate_id for update;
  if v_rate.status not in ('draft', 'scheduled') then
    raise exception 'Solo se activan tasas en borrador o programadas (estado actual: %).', v_rate.status
      using errcode = 'P0001';
  end if;
  update public.commercial_rates
     set status = 'superseded', deactivated_at = now(), deactivated_by = p_actor
   where source_currency = v_rate.source_currency and status = 'active';
  update public.fees set is_active = false
   where source_currency = v_rate.source_currency and is_active and id <> v_rate.fee_id;
  update public.fees set is_active = true where id = v_rate.fee_id and not is_active;
  update public.commercial_rates
     set status = 'active', activated_at = now(), activated_by = p_actor
   where id = v_rate.id;
  perform app.log_event('rate.activated', 'commercial_rates', v_rate.id::text,
    jsonb_build_object('currency', v_rate.source_currency, 'rate', v_rate.rate, 'actor', p_actor));
end $$;

create or replace function public.admin_activate_rate(p_rate_id uuid, p_acknowledge_deviation boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rate public.commercial_rates;
begin
  perform app.require_staff('rates.activate');
  select * into v_rate from public.commercial_rates where id = p_rate_id;
  if not found then
    raise exception 'Tasa inexistente.' using errcode = 'P0001';
  end if;
  perform app.rate_deviation_check(v_rate, coalesce(p_acknowledge_deviation, false));
  if p_acknowledge_deviation then
    update public.commercial_rates set deviation_acknowledged = true where id = p_rate_id;
  end if;
  perform app.do_activate_rate(p_rate_id, auth.uid());
end $$;

-- Programar = autorización anticipada del administrador para una hora concreta.
create or replace function public.admin_schedule_rate(p_rate_id uuid, p_at timestamptz,
                                                     p_acknowledge_deviation boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rate public.commercial_rates;
begin
  perform app.require_staff('rates.activate');
  select * into v_rate from public.commercial_rates where id = p_rate_id for update;
  if not found or v_rate.status <> 'draft' then
    raise exception 'Solo se programan tasas en borrador.' using errcode = 'P0001';
  end if;
  if p_at is null or p_at < now() + interval '1 minute' or p_at > now() + interval '30 days' then
    raise exception 'La hora programada debe estar entre 1 minuto y 30 días desde ahora.' using errcode = 'P0001';
  end if;
  perform app.rate_deviation_check(v_rate, coalesce(p_acknowledge_deviation, false));
  update public.commercial_rates
     set status = 'scheduled', scheduled_for = p_at, scheduled_by = auth.uid(),
         deviation_acknowledged = coalesce(p_acknowledge_deviation, false)
   where id = p_rate_id;
  perform app.log_event('rate.scheduled', 'commercial_rates', p_rate_id::text,
                        jsonb_build_object('scheduled_for', p_at));
end $$;

create or replace function public.admin_deactivate_rate(p_rate_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rate public.commercial_rates;
begin
  perform app.require_staff('rates.activate');
  if coalesce(char_length(trim(p_reason)), 0) < 3 then
    raise exception 'Indica el motivo.' using errcode = 'P0001';
  end if;
  select * into v_rate from public.commercial_rates where id = p_rate_id for update;
  if not found or v_rate.status not in ('draft', 'scheduled', 'active') then
    raise exception 'La tasa no puede desactivarse en su estado actual.' using errcode = 'P0001';
  end if;
  update public.commercial_rates
     set status = 'inactive', deactivated_at = now(), deactivated_by = auth.uid(),
         deactivation_reason = trim(p_reason)
   where id = p_rate_id;
  perform app.log_event('rate.deactivated', 'commercial_rates', p_rate_id::text,
                        jsonb_build_object('previous_status', v_rate.status, 'reason', trim(p_reason)));
end $$;

-- Proceso de sistema: activa las tasas programadas vencidas (con la autorización de
-- quien las programó). Si hay varias vencidas por moneda, gana la más reciente y las
-- demás quedan sustituidas sin llegar a activarse. Idempotente.
create or replace function app.activate_due_rates()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_cur public.source_currency;
  v_rate public.commercial_rates;
  v_count integer := 0;
begin
  foreach v_cur in array enum_range(null::public.source_currency) loop
    select * into v_rate from public.commercial_rates
     where source_currency = v_cur and status = 'scheduled' and scheduled_for <= now()
     order by scheduled_for desc, created_at desc
     limit 1
     for update skip locked;
    if found then
      update public.commercial_rates
         set status = 'superseded', deactivated_at = now(), deactivated_by = scheduled_by,
             deactivation_reason = 'Sustituida por una programación posterior'
       where source_currency = v_cur and status = 'scheduled' and scheduled_for <= now() and id <> v_rate.id;
      perform app.do_activate_rate(v_rate.id, v_rate.scheduled_by);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Motor de cotizaciones (validez controlada por el servidor)
-- ---------------------------------------------------------------------------
create or replace function app.expire_quotes()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.quotes set status = 'expired' where status = 'issued' and expires_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Lo que el cliente puede ver de una cotización (nunca margen ni tasa de referencia).
create type public.client_quote as (
  id                 uuid,
  reference          text,
  source_currency    public.source_currency,
  send_amount        numeric(20, 2),
  fee_amount         numeric(20, 2),
  net_amount         numeric(20, 2),
  rate_applied       numeric(20, 8),
  receive_amount_ves numeric(20, 2),
  status             public.quote_status,
  created_at         timestamptz,
  expires_at         timestamptz
);

create or replace function app.to_client_quote(q public.quotes)
returns public.client_quote language sql immutable as $$
  select (q.id, q.reference, q.source_currency, q.send_amount, q.fee_amount, q.net_amount, q.rate_applied,
          q.receive_amount_ves, q.status, q.created_at, q.expires_at)::public.client_quote;
$$;

create or replace function public.create_quote(
  p_currency public.source_currency, p_send_amount numeric, p_idempotency_key text
) returns public.client_quote language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_q public.quotes;
  v_rate public.commercial_rates;
  v_fee public.fees;
  v_send numeric(20, 2);
  v_fee_amount numeric(20, 2);
  v_net numeric(20, 2);
  v_validity integer := app.setting_numeric('quote_validity_seconds', 600)::integer;
  v_limit integer := app.setting_numeric('quotes_per_minute_limit', 10)::integer;
begin
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'Clave de idempotencia no válida.' using errcode = '22023';
  end if;
  if p_send_amount is null or p_send_amount <= 0 or p_send_amount <> round(p_send_amount, 2) then
    raise exception 'Importe no válido (máximo dos decimales).' using errcode = '22023';
  end if;
  v_send := p_send_amount;

  -- Reintento con la misma clave: devuelve la misma cotización (nunca crea otra)
  select * into v_q from public.quotes where user_id = v_user.id and idempotency_key = p_idempotency_key;
  if found then
    if v_q.source_currency <> p_currency or v_q.send_amount <> v_send then
      raise exception 'La clave de idempotencia ya se usó con otros datos.' using errcode = 'P0001';
    end if;
    return app.to_client_quote(v_q);
  end if;

  if (select count(*) from public.quotes
       where user_id = v_user.id and created_at > now() - interval '1 minute') >= v_limit then
    raise exception 'Demasiadas cotizaciones seguidas. Espera un minuto.' using errcode = 'P0001';
  end if;

  perform app.activate_due_rates();
  -- Bloqueo compartido: la tasa no puede sustituirse mientras se emite la cotización
  select * into v_rate from public.commercial_rates
   where source_currency = p_currency and status = 'active' for share;
  if not found then
    raise exception 'NO_ACTIVE_RATE: no hay una tasa activa para %.', p_currency using errcode = 'P0001';
  end if;
  select * into v_fee from public.fees where id = v_rate.fee_id;
  if v_send < v_fee.min_send_amount or v_send > v_fee.max_send_amount then
    raise exception 'OUT_OF_RANGE: el importe debe estar entre % y % %.',
      v_fee.min_send_amount, v_fee.max_send_amount, p_currency using errcode = 'P0001';
  end if;
  v_fee_amount := app.compute_fee(v_send, v_fee);
  v_net := v_send - v_fee_amount;
  if v_net <= 0 then
    raise exception 'OUT_OF_RANGE: la comisión supera el importe.' using errcode = 'P0001';
  end if;

  begin
    insert into public.quotes (user_id, commercial_rate_id, fee_id, source_currency, send_amount, fee_amount,
                               net_amount, rate_applied, reference_rate, margin_percent, receive_amount_ves,
                               status, idempotency_key, expires_at)
    values (v_user.id, v_rate.id, v_fee.id, p_currency, v_send, v_fee_amount, v_net, v_rate.rate,
            v_rate.reference_rate, v_rate.margin_percent, round(v_net * v_rate.rate, 2), 'issued',
            p_idempotency_key, now() + make_interval(secs => v_validity))
    returning * into v_q;
  exception when unique_violation then
    -- Carrera con la misma clave: devolver la ganadora
    select * into v_q from public.quotes where user_id = v_user.id and idempotency_key = p_idempotency_key;
  end;
  return app.to_client_quote(v_q);
end $$;

-- El cliente puede descartar su cotización vigente
create or replace function public.cancel_my_quote(p_quote_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
begin
  update public.quotes set status = case when expires_at <= now() then 'expired'::public.quote_status
                                         else 'cancelled'::public.quote_status end
   where id = p_quote_id and user_id = v_user.id and status = 'issued';
end $$;

-- Hora del servidor (la cuenta atrás del cliente se sincroniza con ella)
create or replace function public.server_time()
returns timestamptz language sql stable as $$ select now(); $$;

-- ---------------------------------------------------------------------------
-- 6) Privilegios
-- ---------------------------------------------------------------------------
-- El cliente NO debe ver margen ni tasa de referencia de sus cotizaciones.
revoke select on public.quotes from authenticated;
grant select (id, reference, user_id, commercial_rate_id, fee_id, source_currency, send_amount, fee_amount,
              net_amount, rate_applied, receive_amount_ves, status, created_at, expires_at, accepted_at)
  on public.quotes to authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.update_my_profile(text, text, text, text, text, text, text, text, text, text)',
    'public.update_my_identity_document(text, text, text, text, text, date)',
    'public.submit_identity_verification(jsonb)',
    'public.admin_review_identity(uuid, text, text)',
    'public.create_beneficiary(text, text, text, text, text, text, text, text, text, public.ve_account_type, text, text, text, text)',
    'public.change_beneficiary_account(uuid, text, text, public.ve_account_type, text, text, text, text, boolean)',
    'public.update_beneficiary_alias(uuid, text)',
    'public.set_beneficiary_archived(uuid, boolean)',
    'public.admin_create_fee(text, public.source_currency, numeric, numeric, numeric, numeric, numeric, numeric)',
    'public.admin_create_rate(public.source_currency, numeric, numeric, text, numeric, uuid, text)',
    'public.admin_activate_rate(uuid, boolean)',
    'public.admin_schedule_rate(uuid, timestamptz, boolean)',
    'public.admin_deactivate_rate(uuid, text)',
    'public.create_quote(public.source_currency, numeric, text)',
    'public.cancel_my_quote(uuid)',
    'public.server_time()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- Funciones internas: nunca invocables por clientes
revoke all on function app.activate_due_rates(), app.expire_quotes(), app.do_activate_rate(uuid, uuid),
  app.require_client(), app.require_staff(text), app.setting_numeric(text, numeric),
  app.rate_deviation_check(public.commercial_rates, boolean),
  app.validate_payout_account(text, text, public.ve_account_type, text, text, text, text, text, text, text)
  from public;
grant execute on function app.activate_due_rates(), app.expire_quotes() to service_role;

-- Envoltorios para el proceso programado (/api/cron/maintenance). SOLO service_role.
create or replace function public.run_activate_due_rates()
returns integer language sql security definer set search_path = '' as $$ select app.activate_due_rates(); $$;
create or replace function public.run_expire_quotes()
returns integer language sql security definer set search_path = '' as $$ select app.expire_quotes(); $$;
revoke all on function public.run_activate_due_rates(), public.run_expire_quotes() from public, anon, authenticated;
grant execute on function public.run_activate_due_rates(), public.run_expire_quotes() to service_role;
