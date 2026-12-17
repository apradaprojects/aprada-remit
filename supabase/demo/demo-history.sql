-- =============================================================================
-- YUYO · Generador de historial de DEMOSTRACIÓN
-- -----------------------------------------------------------------------------
-- SOLO PARA LA DEMO. Nunca aplicar en producción.
--
-- Crea funciones (solo service_role) que usa la pantalla «Datos de demostración»
-- del Back Office para llenar la demo con clientes ficticios, beneficiarios y
-- operaciones de los últimos dos meses. Cada operación recorre el flujo REAL de
-- la app (cotización, orden, comprobante, confirmación de fondos, reserva de
-- liquidez, pago y contabilidad); después se fechan los registros en el pasado.
--
-- Para quitarlo: select public.system_demo_uninstall();
-- =============================================================================

insert into public.platform_settings (key, value, description)
values ('demo_history_tools', '{}', 'Herramientas de historial de demostración instaladas (solo demo)')
on conflict (key) do nothing;

-- Actúa como un usuario (lo mismo que haría PostgREST con su JWT)
create or replace function app.demo_act_as(p_user uuid, p_aal text default 'aal1')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
  perform set_config('request.jwt.claims',
    case when p_user is null then '' else
      jsonb_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text end, true);
end $$;

-- Lleva al pasado todo lo escrito en una transacción anterior.
-- Las filas tocadas en esa transacción tienen alguna columna de fecha igual a su
-- marca de tiempo exacta (now() de esa transacción); se desplazan todas sus fechas
-- cercanas (de esa marca a +1 día) en p_delta.
create or replace function app.demo_shift(p_from timestamptz, p_delta interval)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t record;
  v_set text;
  v_where text;
begin
  if p_delta = interval '0' then return; end if;
  -- Los controles diferidos (p. ej. asiento cuadrado) se comprueban ya, antes de tocar fechas
  set constraints all immediate;
  for t in
    select c.table_name, array_agg(c.column_name::text order by c.ordinal_position) cols
      from information_schema.columns c
      join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name
     where c.table_schema = 'public' and tb.table_type = 'BASE TABLE'
       and c.data_type = 'timestamp with time zone'
       and c.table_name not like 'radar\_%' and c.table_name not like 'exchange\_%'
       and c.table_name not in ('platform_settings', 'admin_roles', 'daily_fx_reports', 'fees', 'commercial_rates',
                                'public_rate_publications', 'public_rate_publication_views')
     group by c.table_name
  loop
    select string_agg(format('%1$I = case when %1$I between $1 and $1 + interval ''1 day'' then %1$I + $2 else %1$I end', col), ', '),
           string_agg(format('%I = $1', col), ' or ')
      into v_set, v_where
      from unnest(t.cols) col;
    -- Sin disparadores durante el ajuste de fechas (inmutabilidad, auditoría): solo se mueven fechas
    execute format('alter table public.%I disable trigger user', t.table_name);
    execute format('update public.%I set %s where %s', t.table_name, v_set, v_where) using p_from, p_delta;
    execute format('alter table public.%I enable trigger user', t.table_name);
  end loop;
  -- Usuarios de Auth de los clientes de demo
  update auth.users set created_at = created_at + p_delta, updated_at = updated_at + p_delta,
         email_confirmed_at = email_confirmed_at + p_delta
   where created_at = p_from;
  update auth.identities set created_at = created_at + p_delta, updated_at = updated_at + p_delta,
         last_sign_in_at = last_sign_in_at + p_delta
   where created_at = p_from;
end $$;

create or replace function app.demo_triggers(p_enable boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  set constraints all immediate;
  foreach t in array array['remittance_orders', 'order_status_history', 'payment_proofs', 'payout_proofs',
                           'treasury_movements', 'quotes', 'notifications'] loop
    execute format('alter table public.%I %s trigger user', t, case when p_enable then 'enable' else 'disable' end);
  end loop;
end $$;

-- Personal que ejecuta las acciones de back office (dos personas distintas: control de cuatro ojos)
create or replace function app.demo_staff()
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id order by pref, created_at), '{}') from (
    select u.id, u.created_at,
           case when u.email like 'admin.demo@%' then 0 when u.email like 'socio.demo@%' then 1 else 2 end pref
      from public.users u
     where u.account_type = 'staff' and u.status = 'active'
       and exists (select 1 from public.staff_role_assignments s join public.admin_roles r on r.id = s.role_id
                    where s.user_id = u.id and s.revoked_at is null and r.code = 'super_admin')
  ) x;
$$;

-- ---------------------------------------------------------------------------
-- 1. Cliente ficticio con identidad verificada
-- ---------------------------------------------------------------------------
create or replace function public.system_demo_client(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_staff uuid[] := app.demo_staff();
  v_at timestamptz := (p ->> 'created_at')::timestamptz;
begin
  select id into v_id from public.users where email = lower(p ->> 'email');
  if found then return v_id; end if;
  v_id := gen_random_uuid();
  -- Campos de texto vacíos (no NULL): así Supabase Auth puede listar y gestionar estos usuarios
  insert into auth.users (id, instance_id, email, aud, role, raw_app_meta_data, raw_user_meta_data,
                          email_confirmed_at, created_at, updated_at, encrypted_password, confirmation_token,
                          recovery_token, email_change_token_new, email_change, email_change_token_current,
                          phone_change, phone_change_token, reauthentication_token)
  values (v_id, '00000000-0000-0000-0000-000000000000', lower(p ->> 'email'), 'authenticated', 'authenticated',
          '{"provider":"email","providers":["email"],"demo":true}',
          jsonb_build_object('first_name', p ->> 'first_name', 'last_name', p ->> 'last_name'),
          now(), now(), now(), '', '', '', '', '', '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', lower(p ->> 'email'), 'email_verified', true),
          'email', now(), now(), now());
  update public.user_profiles set
    first_name = p ->> 'first_name', last_name = p ->> 'last_name', phone = p ->> 'phone',
    country_of_residence = p ->> 'country', address_line1 = p ->> 'address', city = p ->> 'city',
    postal_code = p ->> 'postal_code', region = p ->> 'region', document_type = p ->> 'document_type',
    document_country = p ->> 'document_country', document_number_enc = p ->> 'document_enc',
    document_number_hash = p ->> 'document_hash', document_last4 = p ->> 'document_last4',
    date_of_birth = (p ->> 'date_of_birth')::date, preferred_locale = coalesce(p ->> 'locale', 'es'),
    terms_version = '2026-12', terms_accepted_at = now(), privacy_accepted_at = now()
  where user_id = v_id;
  insert into public.identity_verifications (user_id, provider, level, status, document_type, document_country,
                                              reviewed_at, reviewed_by, metadata)
  values (v_id, 'manual', 'basic', 'approved', p ->> 'document_type', p ->> 'document_country', now(),
          v_staff[1], '{"demo": true, "note": "Cliente ficticio de demostración"}');
  update public.users set kyc_status = 'approved', last_login_at = now() where id = v_id;
  if v_at is not null then
    perform app.demo_shift(now(), v_at - now());
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Beneficiario (con el RPC real del cliente)
-- ---------------------------------------------------------------------------
create or replace function public.system_demo_beneficiary(p_user uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_at timestamptz := (p ->> 'created_at')::timestamptz;
begin
  select id into v_id from public.beneficiaries
   where user_id = p_user and first_name = p ->> 'first_name' and last_name = p ->> 'last_name';
  if found then return v_id; end if;
  perform app.demo_act_as(p_user);
  v_id := public.create_beneficiary(p ->> 'first_name', p ->> 'last_name', p ->> 'alias', p ->> 'document_type',
    p ->> 'document_enc', p ->> 'document_hash', p ->> 'document_last4', p ->> 'payout_method',
    p ->> 'bank_code', (p ->> 'account_type')::public.ve_account_type, p ->> 'account_enc', p ->> 'account_hash',
    p ->> 'account_last4', p ->> 'pago_movil_phone');
  perform app.demo_act_as(null);
  if v_at is not null then
    perform app.demo_shift(now(), v_at - now());
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Tesorería: cuenta VES adicional y compras de liquidez
-- ---------------------------------------------------------------------------
create or replace function public.system_demo_treasury(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid[] := app.demo_staff();
  v_id uuid;
  v_from uuid;
  v_to uuid;
  v_at timestamptz := (p ->> 'at')::timestamptz;
begin
  perform app.demo_act_as(v_staff[1], 'aal2');
  if p ->> 'kind' = 'account' then
    select id into v_id from public.bank_accounts where name = p ->> 'name';
    if not found then
      v_id := public.admin_create_bank_account(p ->> 'name', p ->> 'bank_name', p ->> 'country',
        (p ->> 'currency')::public.currency_code, p ->> 'purpose', p ->> 'holder_name', p ->> 'account_masked',
        (p ->> 'opening_balance')::numeric, false, '{}'::jsonb);
    else
      v_at := null;
    end if;
  elsif p ->> 'kind' = 'purchase' then
    select id into v_from from public.bank_accounts where name = p ->> 'from_name';
    select id into v_to from public.bank_accounts where name = p ->> 'to_name';
    v_id := public.admin_record_liquidity_purchase(v_from, (p ->> 'amount_out')::numeric, v_to,
      (p ->> 'amount_in')::numeric, p ->> 'description', p ->> 'reference', now());
  end if;
  perform app.demo_act_as(null);
  if v_at is not null then
    perform app.demo_shift(now(), v_at - now());
  end if;
  return v_id;
end $$;


-- ---------------------------------------------------------------------------
-- 3b. Tasa de demostración con referencia de mercado (para que se vea el margen)
-- ---------------------------------------------------------------------------
create or replace function public.system_demo_rate(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid[] := app.demo_staff();
  v_fee uuid;
  v_id uuid;
  v_cur public.source_currency := (p ->> 'currency')::public.source_currency;
  v_pay public.currency_code := coalesce(p ->> 'payout_currency', 'VES')::public.currency_code;
begin
  -- Ya hay una tasa activa con esa misma tasa y referencia: no se toca
  if exists (select 1 from public.commercial_rates where source_currency = v_cur and payout_currency = v_pay
               and status = 'active' and rate = (p ->> 'rate')::numeric
               and reference_rate = (p ->> 'reference')::numeric) then
    return null;
  end if;
  select id into v_fee from public.fees where source_currency = v_cur and payout_currency = v_pay and is_active
   order by created_at desc limit 1;
  perform app.demo_act_as(v_staff[1], 'aal2');
  if v_fee is null then
    v_fee := public.admin_create_fee('Comisión estándar ' || v_cur::text || ' → ' || v_pay::text, v_cur, 2, 1.5, 2, 50, 20, 3000, v_pay);
  end if;
  v_id := public.admin_create_rate(v_cur, (p ->> 'rate')::numeric, (p ->> 'reference')::numeric, null, null, v_fee,
                                   'Tasa de demostración alineada con el mercado P2P', v_pay);
  perform public.admin_activate_rate(v_id, true);
  perform app.demo_act_as(null);
  return v_id;
end $$;

create or replace function public.system_demo_progress(p jsonb)
returns void language sql security definer set search_path = '' as $$
  update public.platform_settings set value = p where key = 'demo_history_tools';
$$;

-- ---------------------------------------------------------------------------
-- 4. Operación, paso A: cotización y orden (como el cliente)
-- ---------------------------------------------------------------------------
create or replace function public.system_demo_order_start(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (p ->> 'user_id')::uuid;
  v_q public.client_quote;
  v_order uuid;
begin
  perform app.demo_act_as(v_user);
  v_q := public.create_quote((p ->> 'currency')::public.source_currency, (p ->> 'amount')::numeric,
                             replace(gen_random_uuid()::text, '-', ''),
                             coalesce(p ->> 'payout_currency', 'VES')::public.currency_code);
  v_order := public.create_order_from_quote((v_q).id, (p ->> 'beneficiary_id')::uuid, 'bank_transfer');
  perform app.demo_act_as(null);
  -- La referencia lleva la fecha: se pone la fecha histórica de la operación
  if p ? 'created_at' then
    perform app.demo_triggers(false);
    update public.remittance_orders set reference = regexp_replace(reference, '-\d{6}-',
             '-' || to_char((p ->> 'created_at')::timestamptz at time zone 'Europe/Madrid', 'YYMMDD') || '-')
     where id = v_order;
    update public.quotes set reference = regexp_replace(reference, '-\d{6}-',
             '-' || to_char((p ->> 'created_at')::timestamptz at time zone 'Europe/Madrid', 'YYMMDD') || '-')
     where id = (v_q).id;
    perform app.demo_triggers(true);
  end if;
  return jsonb_build_object('order_id', v_order, 'user_id', v_user, 'started_at', now(),
    'reference', (select reference from public.remittance_orders where id = v_order));
end $$;

-- ---------------------------------------------------------------------------
-- 5. Operación, paso B: comprobante, back office, pago y fechado en el pasado
-- ---------------------------------------------------------------------------
create or replace function public.system_demo_order_finish(p jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid[] := app.demo_staff();
  v_a uuid;
  v_b uuid;
  v_id uuid := (p ->> 'order_id')::uuid;
  v_target text := p ->> 'target';
  v_started timestamptz := (p ->> 'started_at')::timestamptz;
  v_at timestamptz := (p ->> 'created_at')::timestamptz;
  v_o public.remittance_orders;
  v_steps text[];
  v_step text;
  v_incident uuid;
  v_error text;
  -- Minutos desde la creación en que ocurre cada estado
  v_offsets jsonb := '{"quote_accepted":0,"pending_payment":0,"proof_uploaded":14,"payment_under_review":31,
    "funds_confirmed":46,"pending_payout":58,"payout_sent":83,"beneficiary_paid":86,"completed":88,
    "payment_expired":121,"cancelled":140,"payment_rejected":52,"refund_pending":75,"refunded":1500,
    "payment_not_found":49,"under_review":64}';
begin
  v_a := v_staff[1];
  v_b := coalesce(v_staff[2], v_staff[1]);

  v_steps := case v_target
    when 'pending_payment' then '{}'
    when 'proof_uploaded' then '{proof}'
    when 'payment_under_review' then '{proof,payment_under_review}'
    when 'funds_confirmed' then '{proof,payment_under_review,funds_confirmed}'
    when 'pending_payout' then '{proof,payment_under_review,funds_confirmed,pending_payout}'
    when 'payout_sent' then '{proof,payment_under_review,funds_confirmed,pending_payout,payout}'
    when 'completed' then '{proof,payment_under_review,funds_confirmed,pending_payout,payout,beneficiary_paid,completed}'
    when 'cancelled' then '{cancelled}'
    when 'payment_expired' then '{payment_expired}'
    when 'refunded' then '{proof,payment_under_review,payment_rejected,refund_pending,refunded}'
    when 'payment_not_found' then '{proof,payment_under_review,payment_not_found}'
    when 'under_review' then '{proof,payment_under_review,funds_confirmed,under_review}'
    else null end;
  if v_steps is null then
    raise exception 'Estado objetivo no válido: %', v_target;
  end if;

  begin
  foreach v_step in array v_steps loop
    -- Antes de aprobar el pago, el personal revisa las alertas de riesgo abiertas (operaciones históricas)
    if v_step = 'pending_payout' and v_target in ('completed', 'payout_sent') then
      perform app.demo_act_as(v_a, 'aal2');
      perform public.admin_review_risk_alert(ra.id, 'dismissed',
                'Revisado: cliente habitual y origen de fondos acreditado con nómina.')
         from public.risk_alerts ra
        where ra.status = 'open' and (ra.order_id = v_id or (ra.order_id is null and ra.user_id =
              (select user_id from public.remittance_orders where id = v_id)));
    end if;
    select * into v_o from public.remittance_orders where id = v_id;
    if v_step = 'proof' then
      perform app.demo_act_as(v_o.user_id);
      perform public.submit_payment_proof(v_id, p ->> 'proof_path', p ->> 'proof_filename', 'application/pdf',
        (p ->> 'proof_size')::int, p ->> 'proof_sha256');
    elsif v_step = 'payout' then
      perform app.demo_act_as(v_b, 'aal2');
      perform public.admin_register_payout(v_id, v_o.row_version, p ->> 'payout_path', p ->> 'payout_filename',
        'application/pdf', (p ->> 'payout_size')::int, p ->> 'payout_sha256', p ->> 'bank_reference', now());
    else
      perform app.demo_act_as(case when v_step in ('pending_payout', 'beneficiary_paid', 'completed') then v_b else v_a end, 'aal2');
      perform public.admin_transition_order(v_id, v_step::public.order_status,
        case v_step
          when 'cancelled' then 'El cliente pidió cancelar la operación antes de pagar.'
          when 'payment_expired' then 'Plazo de pago vencido sin recibir la transferencia.'
          when 'payment_rejected' then 'La transferencia llegó desde una cuenta a nombre de un tercero.'
          when 'refund_pending' then 'Se devuelve el importe a la cuenta de origen.'
          when 'refunded' then 'Devolución realizada a la cuenta de origen.'
          when 'payment_not_found' then 'No aparece la transferencia en el extracto del banco.'
          when 'under_review' then 'Revisión de cumplimiento: verificar el origen de los fondos.'
          else null end,
        v_o.row_version);
    end if;
  end loop;
  exception when others then
    -- No se pudo completar el flujo (p. ej. límite o alerta): se cancela y se deja constancia
    v_error := sqlerrm;
    perform app.demo_act_as(v_a, 'aal2');
    select * into v_o from public.remittance_orders where id = v_id;
    if v_o.status in ('quote_accepted', 'pending_payment', 'proof_uploaded', 'payment_not_found') then
      perform public.admin_transition_order(v_id, 'cancelled', 'El cliente pidió cancelar la operación antes de pagar.', v_o.row_version);
    end if;
    v_target := 'cancelled';
  end;

  -- Alerta de riesgo de ejemplo (opcional) y, en las históricas, su revisión
  if p ? 'risk' and v_target <> 'cancelled' then
    select * into v_o from public.remittance_orders where id = v_id;
    perform app.raise_risk_alert(p -> 'risk' ->> 'rule', (p -> 'risk' ->> 'severity')::public.risk_severity, v_o.user_id,
      v_id, p -> 'risk' ->> 'summary', coalesce(p -> 'risk' -> 'details', '{}'::jsonb), 'demo:' || v_id::text);
    if p -> 'risk' ->> 'review' is not null then
      perform app.demo_act_as(v_a, 'aal2');
      perform public.admin_review_risk_alert(ra.id, (p -> 'risk' ->> 'review')::public.risk_status, p -> 'risk' ->> 'note')
         from public.risk_alerts ra where ra.order_id = v_id and ra.status = 'open';
      perform app.demo_act_as(null);
    end if;
  end if;

  if v_target = 'under_review' then
    perform app.demo_act_as(v_a, 'aal2');
    v_incident := public.admin_open_incident(v_id, 'medium', 'other',
      'Verificar origen de fondos', 'Importe superior a lo habitual para este cliente. Se solicita justificante de origen de fondos.');
  end if;
  perform app.demo_act_as(null);

  -- Fechado en el pasado: primero lo de esta transacción, luego lo del paso A
  if v_at is not null then
    -- Nunca en el futuro: el último paso de la operación ocurre como tarde hace 3 minutos
    if v_at + make_interval(mins => coalesce((v_offsets ->> v_target)::int, 0)) > now() - interval '3 minutes' then
      v_at := now() - make_interval(mins => coalesce((v_offsets ->> v_target)::int, 0) + 3);
    end if;
    perform app.demo_shift(now(), (v_at + make_interval(mins => coalesce((v_offsets ->> v_target)::int, 0))) - now());
    perform app.demo_shift(v_started, v_at - v_started);
    perform app.demo_triggers(false);
    update public.remittance_orders o set
      created_at          = v_at,
      payment_due_at      = v_at + interval '2 hours',
      funds_confirmed_at  = case when funds_confirmed_at is not null then v_at + interval '46 minutes' end,
      payout_approved_at  = case when payout_approved_at is not null then v_at + interval '58 minutes' end,
      payout_sent_at      = case when payout_sent_at is not null then v_at + interval '83 minutes' end,
      beneficiary_paid_at = case when beneficiary_paid_at is not null then v_at + interval '86 minutes' end,
      completed_at        = case when completed_at is not null then v_at + interval '88 minutes' end,
      cancelled_at        = case when cancelled_at is not null then v_at + interval '140 minutes' end
     where id = v_id;
    update public.order_status_history h set
      created_at = v_at + make_interval(mins => coalesce((v_offsets ->> h.to_status::text)::int, 0))
     where order_id = v_id;
    update public.payment_proofs set created_at = v_at + interval '14 minutes',
           reviewed_at = case when reviewed_at is not null then v_at + interval '46 minutes' end
     where order_id = v_id;
    update public.payout_proofs set created_at = v_at + interval '83 minutes', paid_at = v_at + interval '82 minutes'
     where order_id = v_id;
    update public.treasury_movements set
      occurred_at = v_at + case kind when 'client_funds_in' then interval '46 minutes'
                                     when 'payout_out' then interval '83 minutes'
                                     when 'refund_out' then interval '1500 minutes' else interval '0' end,
      created_at  = v_at + case kind when 'client_funds_in' then interval '46 minutes'
                                     when 'payout_out' then interval '83 minutes'
                                     when 'refund_out' then interval '1500 minutes' else interval '0' end
     where order_id = v_id;
    -- Avisos de operaciones antiguas: ya leídos por el cliente
    if v_target in ('completed', 'cancelled', 'payment_expired', 'refunded') then
      update public.notifications set read_at = created_at + interval '2 hours'
       where order_id = v_id and read_at is null;
    end if;
    perform app.demo_triggers(true);
  end if;
  return (select status::text from public.remittance_orders where id = v_id) || coalesce(' · ' || v_error, '');
end $$;

-- ---------------------------------------------------------------------------
-- 6. Estado y desinstalación
-- ---------------------------------------------------------------------------
create or replace function public.system_demo_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'installed', true,
    'progress', (select value from public.platform_settings where key = 'demo_history_tools'),
    'demo_clients', (select count(*) from auth.users where raw_app_meta_data ->> 'demo' = 'true'),
    'orders', (select count(*) from public.remittance_orders),
    'beneficiaries', (select count(*) from public.beneficiaries),
    'staff', coalesce(array_length(app.demo_staff(), 1), 0));
$$;

create or replace function public.system_demo_uninstall()
returns void language plpgsql security definer set search_path = '' as $$
begin
  drop function if exists public.system_demo_client(jsonb);
  drop function if exists public.system_demo_beneficiary(uuid, jsonb);
  drop function if exists public.system_demo_treasury(jsonb);
  drop function if exists public.system_demo_order_start(jsonb);
  drop function if exists public.system_demo_order_finish(jsonb);
  drop function if exists public.system_demo_status();
  drop function if exists public.system_demo_rate(jsonb);
  drop function if exists public.system_demo_progress(jsonb);
  drop function if exists app.demo_shift(timestamptz, interval);
  drop function if exists app.demo_act_as(uuid, text);
  drop function if exists app.demo_staff();
  drop function if exists app.demo_triggers(boolean);
  delete from public.platform_settings where key = 'demo_history_tools';
  drop function if exists public.system_demo_uninstall();
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.system_demo_client(jsonb)', 'public.system_demo_beneficiary(uuid, jsonb)',
    'public.system_demo_treasury(jsonb)', 'public.system_demo_order_start(jsonb)',
    'public.system_demo_order_finish(jsonb)', 'public.system_demo_status()', 'public.system_demo_rate(jsonb)', 'public.system_demo_progress(jsonb)', 'public.system_demo_uninstall()',
    'app.demo_shift(timestamptz, interval)', 'app.demo_act_as(uuid, text)', 'app.demo_staff()', 'app.demo_triggers(boolean)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.system_demo_client(jsonb)', 'public.system_demo_beneficiary(uuid, jsonb)',
    'public.system_demo_treasury(jsonb)', 'public.system_demo_order_start(jsonb)',
    'public.system_demo_order_finish(jsonb)', 'public.system_demo_status()', 'public.system_demo_rate(jsonb)', 'public.system_demo_progress(jsonb)'] loop
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

select 'Herramientas de demostración instaladas correctamente' as resultado;
