-- ============================================================================
-- Stripe (pago con tarjeta, modo prueba) y cobro en USDT
--
-- 1. Moneda de cobro (payout_currency: VES o USDT) en comisiones, tasas,
--    cotizaciones y órdenes. receive_amount_ves pasa a receive_amount.
-- 2. Beneficiarios con wallet USDT (red TRON o Ethereum), dirección cifrada.
-- 3. Wallets USDT propias en tesorería y cuentas contables USDT.
-- 4. Pago con tarjeta vía Stripe Checkout: card_payments + payment_events
--    (idempotencia de webhooks). Stripe confirma el cobro; el equipo confirma
--    los fondos como en una transferencia. La comisión de Stripe se contabiliza
--    como gasto bancario de la operación.
-- 5. Por defecto se rechazan los eventos en modo real (livemode) de Stripe.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Moneda de cobro
-- ---------------------------------------------------------------------------
alter table public.fees
  add column payout_currency public.currency_code not null default 'VES'
    constraint fees_payout_currency_check check (payout_currency in ('VES', 'USDT'));
drop index public.fees_one_active_per_currency;
create unique index fees_one_active_per_pair on public.fees (source_currency, payout_currency) where is_active;

alter table public.commercial_rates
  add column payout_currency public.currency_code not null default 'VES'
    constraint commercial_rates_payout_currency_check check (payout_currency in ('VES', 'USDT'));
drop index public.commercial_rates_one_active_per_currency;
create unique index commercial_rates_one_active_per_pair
  on public.commercial_rates (source_currency, payout_currency) where status = 'active';

alter table public.quotes rename column receive_amount_ves to receive_amount;
alter table public.quotes rename constraint quotes_receive_amount_ves_check to quotes_receive_amount_check;
alter table public.quotes
  add column payout_currency public.currency_code not null default 'VES'
    constraint quotes_payout_currency_check check (payout_currency in ('VES', 'USDT'));

alter table public.remittance_orders rename column receive_amount_ves to receive_amount;
alter table public.remittance_orders
  rename constraint remittance_orders_receive_amount_ves_check to remittance_orders_receive_amount_check;
alter table public.remittance_orders
  add column payout_currency public.currency_code not null default 'VES'
    constraint remittance_orders_payout_currency_check check (payout_currency in ('VES', 'USDT')),
  add column payment_method text not null default 'bank_transfer'
    constraint remittance_orders_payment_method_check check (payment_method in ('bank_transfer', 'card'));

alter type public.client_quote rename attribute receive_amount_ves to receive_amount;
alter type public.client_quote add attribute payout_currency public.currency_code;

-- ---------------------------------------------------------------------------
-- 2. Beneficiarios con wallet USDT
-- ---------------------------------------------------------------------------
alter table public.beneficiary_accounts
  alter column bank_code drop not null,
  alter column account_type drop not null,
  add column crypto_network text
    constraint beneficiary_accounts_crypto_network_check check (crypto_network in ('TRON', 'ETHEREUM')),
  add column wallet_address_enc text,
  add column wallet_address_hash text,
  add column wallet_address_hint text
    constraint beneficiary_accounts_wallet_hint_check check (char_length(wallet_address_hint) <= 16);
alter table public.beneficiary_accounts drop constraint beneficiary_accounts_payout_method_check;
alter table public.beneficiary_accounts add constraint beneficiary_accounts_payout_method_check
  check (payout_method in ('bank_transfer', 'pago_movil', 'crypto_wallet'));
alter table public.beneficiary_accounts drop constraint beneficiary_accounts_check;
alter table public.beneficiary_accounts add constraint beneficiary_accounts_check check (
  (payout_method = 'bank_transfer' and bank_code is not null and account_number_enc is not null
     and account_type <> 'pago_movil' and crypto_network is null and wallet_address_enc is null)
  or (payout_method = 'pago_movil' and bank_code is not null and pago_movil_phone is not null
     and account_type = 'pago_movil' and crypto_network is null and wallet_address_enc is null)
  or (payout_method = 'crypto_wallet' and crypto_network is not null and wallet_address_enc is not null
     and wallet_address_hash is not null and bank_code is null and account_type is null
     and account_number_enc is null and pago_movil_phone is null));
create index beneficiary_accounts_wallet_hash_idx on public.beneficiary_accounts (wallet_address_hash)
  where wallet_address_hash is not null;

-- ---------------------------------------------------------------------------
-- 3. Tesorería: wallets USDT y cuenta de cobro con tarjeta (saldo en Stripe)
-- ---------------------------------------------------------------------------
alter table public.bank_accounts
  add column crypto_network text
    constraint bank_accounts_crypto_network_check check (crypto_network in ('TRON', 'ETHEREUM')),
  add column collection_channel text not null default 'bank_transfer'
    constraint bank_accounts_collection_channel_check check (collection_channel in ('bank_transfer', 'card')),
  add constraint bank_accounts_crypto_chk check ((currency = 'USDT') = (crypto_network is not null)),
  add constraint bank_accounts_card_chk check (
    collection_channel = 'bank_transfer'
    or (purpose = 'collection' and currency in ('EUR', 'USD') and not show_in_payment_instructions));

insert into public.ledger_accounts (code, name, type, currency, description) values
  ('1020.USDT', 'Wallets USDT',                'asset',   'USDT', 'Saldo de las wallets USDT para pagos'),
  ('1900.USDT', 'Posición cambiaria',          'asset',   'USDT', 'Contrapartida en USDT de las conversiones'),
  ('3000.USDT', 'Capital / saldos iniciales',  'equity',  'USDT', null),
  ('5000.USDT', 'Costes de red (gas)',         'expense', 'USDT', 'Comisiones de red de las transferencias USDT')
on conflict (code) do nothing;

create or replace function app.bank_ledger_code(p_currency public.currency_code)
returns text language sql immutable
set search_path = pg_catalog, public, app, extensions
as $$
  select case p_currency when 'VES' then '1010.VES' when 'USDT' then '1020.USDT' else '1000.' || p_currency::text end;
$$;

create or replace function app.guard_bank_account_update()
returns trigger language plpgsql
set search_path = pg_catalog, public, app, extensions
as $$
begin
  if (new.currency, new.opening_balance, new.crypto_network, new.collection_channel)
     is distinct from (old.currency, old.opening_balance, old.crypto_network, old.collection_channel) then
    raise exception 'La moneda, la red, el canal y el saldo inicial de una cuenta no se modifican: registre un ajuste.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Pagos con tarjeta (Stripe)
-- ---------------------------------------------------------------------------
create table public.card_payments (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.remittance_orders(id),
  provider            text not null default 'stripe' check (provider = 'stripe'),
  checkout_session_id text not null unique check (checkout_session_id ~ '^cs_(test|live)_[A-Za-z0-9]{10,200}$'),
  payment_intent_id   text unique check (payment_intent_id ~ '^pi_[A-Za-z0-9]{10,200}$'),
  amount              numeric(20, 2) not null check (amount > 0),
  currency            public.source_currency not null,
  status              text not null default 'created'
                        check (status in ('created', 'succeeded', 'expired', 'failed', 'disputed', 'refunded')),
  livemode            boolean not null default false,
  amount_received     numeric(20, 2),
  fee_amount          numeric(20, 2) check (fee_amount >= 0),
  fee_currency        text check (fee_currency ~ '^[A-Z]{3}$'),
  expires_at          timestamptz not null,
  succeeded_at        timestamptz,
  created_by          uuid references public.users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index card_payments_order_idx on public.card_payments (order_id, created_at desc);
create unique index card_payments_one_success on public.card_payments (order_id)
  where status in ('succeeded', 'disputed', 'refunded');

create table public.payment_events (
  id          bigint generated always as identity primary key,
  provider    text not null check (provider = 'stripe'),
  event_id    text not null check (event_id ~ '^evt_[A-Za-z0-9]{10,200}$'),
  event_type  text not null check (char_length(event_type) <= 80),
  order_id    uuid references public.remittance_orders(id),
  result      text check (char_length(result) <= 60),
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);

alter table public.card_payments enable row level security;
alter table public.card_payments force row level security;
alter table public.payment_events enable row level security;
alter table public.payment_events force row level security;
create policy card_payments_read on public.card_payments for select to authenticated
  using (app.staff_can('orders.read')
         or exists (select 1 from public.remittance_orders o where o.id = order_id and o.user_id = auth.uid()));
create policy payment_events_read on public.payment_events for select to authenticated
  using (app.staff_can('orders.read'));
revoke all on public.card_payments, public.payment_events from public, anon, authenticated;
grant select on public.card_payments, public.payment_events to authenticated;
grant all on public.card_payments, public.payment_events to service_role;

create trigger card_payments_audit after insert or update or delete on public.card_payments
  for each row execute function app.log_change();
create trigger card_payments_no_delete before delete on public.card_payments
  for each row execute function app.forbid_mutation();
create trigger card_payments_touch before update on public.card_payments
  for each row execute function app.touch_updated_at();
create trigger payment_events_no_delete before delete on public.payment_events
  for each row execute function app.forbid_mutation();

create or replace function app.guard_card_payment_update()
returns trigger language plpgsql
set search_path = pg_catalog, public, app, extensions
as $$
begin
  if (new.order_id, new.checkout_session_id, new.amount, new.currency, new.livemode, new.created_at)
     is distinct from (old.order_id, old.checkout_session_id, old.amount, old.currency, old.livemode, old.created_at) then
    raise exception 'Los datos de un pago con tarjeta no se modifican.' using errcode = 'P0001';
  end if;
  if old.payment_intent_id is not null and new.payment_intent_id is distinct from old.payment_intent_id then
    raise exception 'El identificador de pago de Stripe no se modifica.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger card_payments_guard before update on public.card_payments
  for each row execute function app.guard_card_payment_update();

insert into public.platform_settings (key, value, description) values
  ('card_payments_live_allowed', 'false'::jsonb,
   'Aceptar pagos con tarjeta en modo real de Stripe. Debe seguir en false hasta validar el marco legal y la aprobación de Stripe.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Guardas de inmutabilidad
-- ---------------------------------------------------------------------------
create or replace function app.guard_order_change()
returns trigger language plpgsql
set search_path = pg_catalog, public, app, extensions
as $$
begin
  -- Condiciones económicas, destino y forma de pago congelados
  if (new.user_id, new.quote_id, new.beneficiary_id, new.beneficiary_account_id,
      new.beneficiary_snapshot, new.source_currency, new.send_amount, new.fee_amount,
      new.net_amount, new.rate_applied, new.receive_amount, new.payout_currency, new.payment_method,
      new.payment_instructions, new.created_at)
     is distinct from
     (old.user_id, old.quote_id, old.beneficiary_id, old.beneficiary_account_id,
      old.beneficiary_snapshot, old.source_currency, old.send_amount, old.fee_amount,
      old.net_amount, old.rate_applied, old.receive_amount, old.payout_currency, old.payment_method,
      old.payment_instructions, old.created_at) then
    raise exception 'Las condiciones de la orden % están congeladas.', old.reference
      using errcode = 'P0001';
  end if;

  if new.status is distinct from old.status
     and not app.order_transition_allowed(old.status, new.status) then
    raise exception 'Transición de estado no permitida en %: % → %.',
      old.reference, old.status, new.status using errcode = 'P0001';
  end if;

  new.row_version := old.row_version + 1;
  new.updated_at := now();
  return new;
end $$;

create or replace function app.guard_quote_update()
returns trigger language plpgsql
set search_path = pg_catalog, public, app, extensions
as $$
begin
  if (new.user_id, new.commercial_rate_id, new.fee_id, new.source_currency, new.send_amount,
      new.fee_amount, new.net_amount, new.rate_applied, new.reference_rate, new.margin_percent,
      new.receive_amount, new.payout_currency, new.created_at, new.expires_at)
     is distinct from
     (old.user_id, old.commercial_rate_id, old.fee_id, old.source_currency, old.send_amount,
      old.fee_amount, old.net_amount, old.rate_applied, old.reference_rate, old.margin_percent,
      old.receive_amount, old.payout_currency, old.created_at, old.expires_at) then
    raise exception 'Las condiciones de una cotización son inmutables.' using errcode = 'P0001';
  end if;
  if old.status <> 'issued' and new.status <> old.status then
    raise exception 'La cotización % ya está en estado % y no puede pasar a %.',
      old.reference, old.status, new.status using errcode = 'P0001';
  end if;
  if new.status = 'accepted' and old.status = 'issued' and now() > old.expires_at then
    raise exception 'La cotización % ha vencido. Solicite una nueva.', old.reference
      using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function app.guard_commercial_rate_update()
returns trigger language plpgsql
set search_path = pg_catalog, public, app, extensions
as $$
begin
  if old.status <> 'draft' and (new.rate, new.margin_percent, new.fee_id, new.source_currency, new.payout_currency)
       is distinct from (old.rate, old.margin_percent, old.fee_id, old.source_currency, old.payout_currency) then
    raise exception 'Una tasa comercial publicada no puede modificarse: cree una nueva.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function app.guard_fee_update()
returns trigger language plpgsql
set search_path = pg_catalog, public, app, extensions
as $$
begin
  if (new.source_currency, new.payout_currency, new.fixed_amount, new.percent, new.min_fee, new.max_fee,
      new.min_send_amount, new.max_send_amount)
     is distinct from
     (old.source_currency, old.payout_currency, old.fixed_amount, old.percent, old.min_fee, old.max_fee,
      old.min_send_amount, old.max_send_amount) then
    raise exception 'Un esquema de comisión no se modifica: cree uno nuevo.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function app.guard_beneficiary_account_update()
returns trigger language plpgsql
set search_path = pg_catalog, public, app, extensions
as $$
begin
  if (new.beneficiary_id, new.version, new.payout_method, new.bank_code, new.account_type,
      new.account_number_enc, new.account_number_hash, new.account_last4, new.pago_movil_phone,
      new.holder_document_type, new.holder_document_enc, new.holder_document_last4,
      new.crypto_network, new.wallet_address_enc, new.wallet_address_hash, new.wallet_address_hint,
      new.created_by, new.created_at)
     is distinct from
     (old.beneficiary_id, old.version, old.payout_method, old.bank_code, old.account_type,
      old.account_number_enc, old.account_number_hash, old.account_last4, old.pago_movil_phone,
      old.holder_document_type, old.holder_document_enc, old.holder_document_last4,
      old.crypto_network, old.wallet_address_enc, old.wallet_address_hash, old.wallet_address_hint,
      old.created_by, old.created_at) then
    raise exception 'Los datos de cobro de un beneficiario no se editan: cree una nueva versión.'
      using errcode = 'P0001';
  end if;
  if old.is_current = false and new.is_current = true then
    raise exception 'Una versión sustituida no puede reactivarse.' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Comisiones y tasas por par (moneda de envío → moneda de cobro)
-- ---------------------------------------------------------------------------
drop function public.admin_create_fee(text, public.source_currency, numeric, numeric, numeric, numeric, numeric, numeric);
create function public.admin_create_fee(p_name text, p_currency public.source_currency, p_fixed_amount numeric,
  p_percent numeric, p_min_fee numeric, p_max_fee numeric, p_min_send_amount numeric, p_max_send_amount numeric,
  p_payout_currency public.currency_code default 'VES')
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_staff('rates.manage');
  if coalesce(char_length(trim(p_name)), 0) not between 3 and 80 then
    raise exception 'Nombre no válido.' using errcode = '22023';
  end if;
  if p_payout_currency is null or p_payout_currency not in ('VES', 'USDT') then
    raise exception 'Moneda de cobro no válida.' using errcode = '22023';
  end if;
  -- La comisión mínima debe dejar importe neto positivo en el envío mínimo
  if app.compute_fee(p_min_send_amount, row(null, p_name, p_currency, p_fixed_amount, p_percent, p_min_fee,
       p_max_fee, p_min_send_amount, p_max_send_amount, false, null, now(), p_payout_currency)::public.fees) >= p_min_send_amount then
    raise exception 'La comisión supera el importe mínimo de envío.' using errcode = 'P0001';
  end if;
  insert into public.fees (name, source_currency, payout_currency, fixed_amount, percent, min_fee, max_fee,
                           min_send_amount, max_send_amount, is_active, created_by)
  values (trim(p_name), p_currency, p_payout_currency, round(p_fixed_amount, 2), p_percent, round(p_min_fee, 2),
          round(p_max_fee, 2), round(p_min_send_amount, 2), round(p_max_send_amount, 2), false, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

drop function public.admin_create_rate(public.source_currency, numeric, numeric, text, numeric, uuid, text);
create function public.admin_create_rate(p_currency public.source_currency, p_rate numeric, p_reference_rate numeric,
  p_reference_source_code text, p_margin_percent numeric, p_fee_id uuid, p_notes text,
  p_payout_currency public.currency_code default 'VES')
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_fee public.fees;
  v_src smallint;
  v_rate numeric(20, 8);
  v_margin numeric(7, 4);
  v_id uuid;
begin
  perform app.require_staff('rates.manage');
  if p_payout_currency is null or p_payout_currency not in ('VES', 'USDT') then
    raise exception 'Moneda de cobro no válida.' using errcode = '22023';
  end if;
  select * into v_fee from public.fees where id = p_fee_id;
  if not found or v_fee.source_currency <> p_currency or v_fee.payout_currency <> p_payout_currency then
    raise exception 'La comisión no existe o no corresponde al par % → %.', p_currency, p_payout_currency
      using errcode = 'P0001';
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

  insert into public.commercial_rates (source_currency, payout_currency, rate, reference_rate, reference_source_id,
                                       margin_percent, fee_id, status, notes, created_by)
  values (p_currency, p_payout_currency, v_rate, p_reference_rate, v_src, v_margin, p_fee_id, 'draft',
          nullif(trim(p_notes), ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.do_activate_rate(p_rate_id uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_rate public.commercial_rates;
begin
  select * into v_rate from public.commercial_rates where id = p_rate_id;
  perform pg_advisory_xact_lock(hashtext('commercial_rate:' || v_rate.source_currency::text || ':' || v_rate.payout_currency::text));
  select * into v_rate from public.commercial_rates where id = p_rate_id for update;
  if v_rate.status not in ('draft', 'scheduled') then
    raise exception 'Solo se activan tasas en borrador o programadas (estado actual: %).', v_rate.status
      using errcode = 'P0001';
  end if;
  update public.commercial_rates
     set status = 'superseded', deactivated_at = now(), deactivated_by = p_actor
   where source_currency = v_rate.source_currency and payout_currency = v_rate.payout_currency and status = 'active';
  update public.fees set is_active = false
   where source_currency = v_rate.source_currency and payout_currency = v_rate.payout_currency
     and is_active and id <> v_rate.fee_id;
  update public.fees set is_active = true where id = v_rate.fee_id and not is_active;
  update public.commercial_rates
     set status = 'active', activated_at = now(), activated_by = p_actor
   where id = v_rate.id;
  perform app.log_event('rate.activated', 'commercial_rates', v_rate.id::text,
    jsonb_build_object('currency', v_rate.source_currency, 'payout_currency', v_rate.payout_currency,
                       'rate', v_rate.rate, 'actor', p_actor));
end $$;

create or replace function app.rate_deviation_check(p_rate public.commercial_rates, p_acknowledged boolean)
returns void language plpgsql stable security definer set search_path = ''
as $$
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
   where source_currency = p_rate.source_currency and payout_currency = p_rate.payout_currency
     and status = 'active' and id <> p_rate.id;
  if v_active is not null and abs(p_rate.rate / v_active - 1) * 100 > v_max then
    raise exception 'DEVIATION: la tasa se desvía más de un % %% de la tasa activa. Confirma expresamente.', v_max
      using errcode = 'P0001';
  end if;
end $$;

create or replace function app.activate_due_rates()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_pair record;
  v_rate public.commercial_rates;
  v_count integer := 0;
begin
  for v_pair in select distinct source_currency, payout_currency from public.commercial_rates
                 where status = 'scheduled' and scheduled_for <= now() loop
    select * into v_rate from public.commercial_rates
     where source_currency = v_pair.source_currency and payout_currency = v_pair.payout_currency
       and status = 'scheduled' and scheduled_for <= now()
     order by scheduled_for desc, created_at desc
     limit 1
     for update skip locked;
    if found then
      update public.commercial_rates
         set status = 'superseded', deactivated_at = now(), deactivated_by = scheduled_by,
             deactivation_reason = 'Sustituida por una programación posterior'
       where source_currency = v_pair.source_currency and payout_currency = v_pair.payout_currency
         and status = 'scheduled' and scheduled_for <= now() and id <> v_rate.id;
      perform app.do_activate_rate(v_rate.id, v_rate.scheduled_by);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Cotizaciones
-- ---------------------------------------------------------------------------
create or replace function app.to_client_quote(q public.quotes)
returns public.client_quote language sql immutable
set search_path = pg_catalog, public, app, extensions
as $$
  select (q.id, q.reference, q.source_currency, q.send_amount, q.fee_amount, q.net_amount, q.rate_applied,
          q.receive_amount, q.status, q.created_at, q.expires_at, q.payout_currency)::public.client_quote;
$$;

drop function public.create_quote(public.source_currency, numeric, text);
create function public.create_quote(p_currency public.source_currency, p_send_amount numeric, p_idempotency_key text,
  p_payout_currency public.currency_code default 'VES')
returns public.client_quote language plpgsql security definer set search_path = ''
as $$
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
  if p_payout_currency is null or p_payout_currency not in ('VES', 'USDT') then
    raise exception 'Moneda de cobro no válida.' using errcode = '22023';
  end if;
  if p_send_amount is null or p_send_amount <= 0 or p_send_amount <> round(p_send_amount, 2) then
    raise exception 'Importe no válido (máximo dos decimales).' using errcode = '22023';
  end if;
  v_send := p_send_amount;

  -- Reintento con la misma clave: devuelve la misma cotización (nunca crea otra)
  select * into v_q from public.quotes where user_id = v_user.id and idempotency_key = p_idempotency_key;
  if found then
    if v_q.source_currency <> p_currency or v_q.send_amount <> v_send or v_q.payout_currency <> p_payout_currency then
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
   where source_currency = p_currency and payout_currency = p_payout_currency and status = 'active' for share;
  if not found then
    raise exception 'NO_ACTIVE_RATE: no hay una tasa activa para % → %.', p_currency, p_payout_currency
      using errcode = 'P0001';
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
    insert into public.quotes (user_id, commercial_rate_id, fee_id, source_currency, payout_currency, send_amount,
                               fee_amount, net_amount, rate_applied, reference_rate, margin_percent, receive_amount,
                               status, idempotency_key, expires_at)
    values (v_user.id, v_rate.id, v_fee.id, p_currency, p_payout_currency, v_send, v_fee_amount, v_net, v_rate.rate,
            v_rate.reference_rate, v_rate.margin_percent, round(v_net * v_rate.rate, 2), 'issued',
            p_idempotency_key, now() + make_interval(secs => v_validity))
    returning * into v_q;
  exception when unique_violation then
    -- Carrera con la misma clave: devolver la ganadora
    select * into v_q from public.quotes where user_id = v_user.id and idempotency_key = p_idempotency_key;
  end;
  return app.to_client_quote(v_q);
end $$;

-- ---------------------------------------------------------------------------
-- 8. Beneficiarios
-- ---------------------------------------------------------------------------
drop function app.validate_payout_account(text, text, public.ve_account_type, text, text, text, text, text, text, text);
create function app.validate_payout_account(p_payout_method text, p_bank_code text, p_account_type public.ve_account_type,
  p_account_number_enc text, p_account_number_hash text, p_account_last4 text, p_pago_movil_phone text,
  p_holder_document_type text, p_holder_document_enc text, p_holder_document_last4 text,
  p_crypto_network text, p_wallet_address_enc text, p_wallet_address_hash text, p_wallet_address_hint text)
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_holder_document_type not in ('V', 'E', 'J', 'P', 'G') or not app.is_ciphertext(p_holder_document_enc)
     or p_holder_document_last4 !~ '^[0-9A-Z]{1,4}$' then
    raise exception 'Documento del titular no válido.' using errcode = '22023';
  end if;
  if p_payout_method = 'crypto_wallet' then
    if p_crypto_network not in ('TRON', 'ETHEREUM') or not app.is_ciphertext(p_wallet_address_enc)
       or not app.is_hmac(p_wallet_address_hash)
       or (p_crypto_network = 'TRON' and p_wallet_address_hint !~ '^T[1-9A-HJ-NP-Za-km-z]{5}…[1-9A-HJ-NP-Za-km-z]{4}$')
       or (p_crypto_network = 'ETHEREUM' and p_wallet_address_hint !~ '^0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}$')
       or p_bank_code is not null or p_account_type is not null or p_account_number_enc is not null
       or p_pago_movil_phone is not null then
      raise exception 'Datos de la wallet USDT no válidos.' using errcode = '22023';
    end if;
    return;
  end if;
  if p_crypto_network is not null or p_wallet_address_enc is not null or p_wallet_address_hash is not null then
    raise exception 'Datos de cobro no válidos.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ve_banks where code = p_bank_code and is_active) then
    raise exception 'Banco no válido.' using errcode = '22023';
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
revoke all on function app.validate_payout_account(text, text, public.ve_account_type, text, text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;

drop function public.create_beneficiary(text, text, text, text, text, text, text, text, text, public.ve_account_type, text, text, text, text);
create function public.create_beneficiary(p_first_name text, p_last_name text, p_alias text, p_document_type text,
  p_document_number_enc text, p_document_number_hash text, p_document_last4 text, p_payout_method text,
  p_bank_code text, p_account_type public.ve_account_type, p_account_number_enc text, p_account_number_hash text,
  p_account_last4 text, p_pago_movil_phone text,
  p_crypto_network text default null, p_wallet_address_enc text default null,
  p_wallet_address_hash text default null, p_wallet_address_hint text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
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
    p_document_last4, p_crypto_network, p_wallet_address_enc, p_wallet_address_hash, p_wallet_address_hint);
  if exists (
      select 1 from public.beneficiary_accounts a join public.beneficiaries b on b.id = a.beneficiary_id
       where b.user_id = v_user.id and not b.is_archived and a.is_current
         and ((p_payout_method = 'bank_transfer' and a.account_number_hash = p_account_number_hash)
           or (p_payout_method = 'crypto_wallet' and a.wallet_address_hash = p_wallet_address_hash))) then
    raise exception 'Ya tienes un beneficiario con esa cuenta.' using errcode = 'P0001';
  end if;

  insert into public.beneficiaries (user_id, first_name, last_name, alias, document_type,
                                    document_number_enc, document_number_hash, document_last4)
  values (v_user.id, trim(p_first_name), trim(p_last_name), nullif(trim(p_alias), ''), p_document_type,
          p_document_number_enc, p_document_number_hash, p_document_last4)
  returning id into v_id;

  insert into public.beneficiary_accounts (beneficiary_id, version, payout_method, bank_code, account_type,
    account_number_enc, account_number_hash, account_last4, pago_movil_phone, holder_document_type,
    holder_document_enc, holder_document_last4, crypto_network, wallet_address_enc, wallet_address_hash,
    wallet_address_hint, is_current, change_confirmed_at, created_by)
  values (v_id, 1, p_payout_method, p_bank_code, p_account_type, p_account_number_enc, p_account_number_hash,
          p_account_last4, p_pago_movil_phone, p_document_type, p_document_number_enc, p_document_last4,
          p_crypto_network, p_wallet_address_enc, p_wallet_address_hash, p_wallet_address_hint,
          true, now(), v_user.id);
  return v_id;
end $$;

drop function public.change_beneficiary_account(uuid, text, text, public.ve_account_type, text, text, text, text, boolean);
create function public.change_beneficiary_account(p_beneficiary_id uuid, p_payout_method text, p_bank_code text,
  p_account_type public.ve_account_type, p_account_number_enc text, p_account_number_hash text, p_account_last4 text,
  p_pago_movil_phone text, p_confirmed boolean,
  p_crypto_network text default null, p_wallet_address_enc text default null,
  p_wallet_address_hash text default null, p_wallet_address_hint text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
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
    v_ben.document_number_enc, v_ben.document_last4,
    p_crypto_network, p_wallet_address_enc, p_wallet_address_hash, p_wallet_address_hint);
  select * into v_cur from public.beneficiary_accounts
   where beneficiary_id = v_ben.id and is_current for update;
  if (v_cur.payout_method, v_cur.bank_code, v_cur.account_type, v_cur.account_number_hash, v_cur.pago_movil_phone,
      v_cur.crypto_network, v_cur.wallet_address_hash)
     is not distinct from (p_payout_method, p_bank_code, p_account_type, p_account_number_hash, p_pago_movil_phone,
      p_crypto_network, p_wallet_address_hash) then
    raise exception 'Los datos son iguales a los actuales.' using errcode = 'P0001';
  end if;

  update public.beneficiary_accounts set is_current = false, superseded_at = now() where id = v_cur.id;
  insert into public.beneficiary_accounts (beneficiary_id, version, payout_method, bank_code, account_type,
    account_number_enc, account_number_hash, account_last4, pago_movil_phone, holder_document_type,
    holder_document_enc, holder_document_last4, crypto_network, wallet_address_enc, wallet_address_hash,
    wallet_address_hint, is_current, change_confirmed_at, created_by)
  values (v_ben.id, v_cur.version + 1, p_payout_method, p_bank_code, p_account_type, p_account_number_enc,
          p_account_number_hash, p_account_last4, p_pago_movil_phone, v_cur.holder_document_type,
          v_cur.holder_document_enc, v_cur.holder_document_last4, p_crypto_network, p_wallet_address_enc,
          p_wallet_address_hash, p_wallet_address_hint, true, now(), v_user.id)
  returning id into v_new;
  update public.beneficiary_accounts set superseded_by = v_new where id = v_cur.id;
  perform app.log_event('beneficiary.account_changed', 'beneficiaries', v_ben.id::text,
                        jsonb_build_object('from_version', v_cur.version, 'to_version', v_cur.version + 1,
                                           'payout_method', p_payout_method));
  return v_new;
end $$;

-- ---------------------------------------------------------------------------
-- 9. Órdenes
-- ---------------------------------------------------------------------------
drop function public.create_order_from_quote(uuid, uuid);
create function public.create_order_from_quote(p_quote_id uuid, p_beneficiary_id uuid,
  p_payment_method text default 'bank_transfer')
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user public.users := app.require_client();
  v_q public.quotes;
  v_ben public.beneficiaries;
  v_acc public.beneficiary_accounts;
  v_bank public.bank_accounts;
  v_existing public.remittance_orders;
  v_ref text;
  v_id uuid;
  v_open integer;
  v_daily numeric;
  v_limit numeric;
  v_window integer := app.setting_numeric('payment_window_minutes', 120)::integer;
begin
  if v_user.kyc_status <> 'approved' then
    raise exception 'KYC_REQUIRED: verifica tu identidad antes de enviar dinero.' using errcode = 'P0001';
  end if;
  if p_payment_method is null or p_payment_method not in ('bank_transfer', 'card') then
    raise exception 'Forma de pago no válida.' using errcode = '22023';
  end if;

  -- Bloqueo de la cotización: dos aceptaciones simultáneas se serializan aquí
  select * into v_q from public.quotes where id = p_quote_id for update;
  if not found or v_q.user_id <> v_user.id then
    raise exception 'Cotización inexistente.' using errcode = 'P0001';
  end if;

  -- Reintento de la misma aceptación: devolver la orden ya creada (idempotente)
  select * into v_existing from public.remittance_orders where quote_id = v_q.id;
  if found then
    if v_existing.beneficiary_id <> p_beneficiary_id or v_existing.payment_method <> p_payment_method then
      raise exception 'Esta cotización ya se usó para otra operación.' using errcode = 'P0001';
    end if;
    return v_existing.id;
  end if;

  if v_q.status <> 'issued' then
    raise exception 'La cotización % no está vigente (%). Solicita una nueva.', v_q.reference, v_q.status
      using errcode = 'P0001';
  end if;
  if now() > v_q.expires_at then
    update public.quotes set status = 'expired' where id = v_q.id;
    raise exception 'QUOTE_EXPIRED: la cotización % ha vencido. Solicita una nueva.', v_q.reference
      using errcode = 'P0001';
  end if;

  select * into v_ben from public.beneficiaries where id = p_beneficiary_id;
  if not found or v_ben.user_id <> v_user.id or v_ben.is_archived then
    raise exception 'Beneficiario no válido.' using errcode = 'P0001';
  end if;
  select * into v_acc from public.beneficiary_accounts where beneficiary_id = v_ben.id and is_current;
  if not found then
    raise exception 'El beneficiario no tiene cuenta de cobro.' using errcode = 'P0001';
  end if;
  if (v_q.payout_currency = 'USDT') <> (v_acc.payout_method = 'crypto_wallet') then
    raise exception 'PAYOUT_MISMATCH: %', case when v_q.payout_currency = 'USDT'
      then 'para recibir USDT el beneficiario necesita una wallet USDT.'
      else 'este beneficiario cobra en USDT: solicita una cotización en USDT.' end
      using errcode = 'P0001';
  end if;

  -- Controles de riesgo: órdenes abiertas y límite diario
  perform pg_advisory_xact_lock(hashtext('orders:' || v_user.id::text));
  select count(*) into v_open from public.remittance_orders
   where user_id = v_user.id and status in ('quote_accepted', 'pending_payment');
  if v_open >= app.setting_numeric('max_open_orders_per_client', 3) then
    raise exception 'Tienes demasiadas operaciones pendientes de pago. Págalas o cancélalas antes de crear otra.'
      using errcode = 'P0001';
  end if;
  v_limit := coalesce((select (value ->> v_q.source_currency::text)::numeric
                         from public.platform_settings where key = 'client_daily_limit'), 3000);
  select coalesce(sum(send_amount), 0) into v_daily from public.remittance_orders
   where user_id = v_user.id and source_currency = v_q.source_currency
     and created_at > now() - interval '24 hours'
     and status not in ('cancelled', 'payment_expired', 'refunded');
  if v_daily + v_q.send_amount > v_limit then
    raise exception 'LIMIT: superarías el límite de % % en 24 horas (llevas %).', v_limit, v_q.source_currency, v_daily
      using errcode = 'P0001';
  end if;

  select * into v_bank from public.bank_accounts
   where purpose = 'collection' and is_active
     and currency::text = v_q.source_currency::text
     and collection_channel = case when p_payment_method = 'card' then 'card' else 'bank_transfer' end
     and (p_payment_method = 'card' or show_in_payment_instructions)
   order by created_at limit 1;
  if not found then
    raise exception '%', case when p_payment_method = 'card'
      then 'El pago con tarjeta no está disponible para ' || v_q.source_currency::text || '. Elige transferencia.'
      else 'No hay una cuenta de cobro configurada para ' || v_q.source_currency::text || '. Contacta con soporte.' end
      using errcode = 'P0001';
  end if;

  v_ref := app.generate_reference('AR');
  update public.quotes set status = 'accepted', accepted_at = now() where id = v_q.id;
  perform set_config('app.transition_reason', 'Cotización aceptada por el cliente', true);
  insert into public.remittance_orders (
    reference, user_id, quote_id, beneficiary_id, beneficiary_account_id, beneficiary_snapshot,
    source_currency, send_amount, fee_amount, net_amount, rate_applied, receive_amount, payout_currency,
    payment_method, status, payment_instructions, payment_due_at)
  values (
    v_ref, v_user.id, v_q.id, v_ben.id, v_acc.id,
    jsonb_build_object(
      'first_name', v_ben.first_name, 'last_name', v_ben.last_name,
      'document_type', v_ben.document_type, 'document_last4', v_ben.document_last4,
      'payout_method', v_acc.payout_method, 'bank_code', v_acc.bank_code,
      'bank_name', (select name from public.ve_banks where code = v_acc.bank_code),
      'account_type', v_acc.account_type, 'account_last4', v_acc.account_last4,
      'pago_movil_phone_masked', case when v_acc.pago_movil_phone is null then null
        else left(v_acc.pago_movil_phone, 6) || '•••' || right(v_acc.pago_movil_phone, 2) end,
      'crypto_network', v_acc.crypto_network, 'wallet_address_hint', v_acc.wallet_address_hint,
      'account_version', v_acc.version),
    v_q.source_currency, v_q.send_amount, v_q.fee_amount, v_q.net_amount, v_q.rate_applied, v_q.receive_amount,
    v_q.payout_currency, p_payment_method,
    'quote_accepted',
    case when p_payment_method = 'card' then
      jsonb_build_object('method', 'card', 'bank_account_id', v_bank.id, 'amount', v_q.send_amount,
                         'currency', v_q.source_currency, 'concept', v_ref)
    else
      jsonb_build_object('method', 'bank_transfer',
        'bank_account_id', v_bank.id, 'bank', v_bank.bank_name, 'holder', v_bank.holder_name,
        'details', v_bank.public_payment_details, 'amount', v_q.send_amount, 'currency', v_q.source_currency,
        'concept', v_ref)
    end,
    now() + make_interval(mins => v_window))
  returning id into v_id;
  perform set_config('app.transition_reason', '', true);
  update public.remittance_orders set status = 'pending_payment' where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 10. Pago con tarjeta: preparación (cliente) y eventos de Stripe (solo servidor)
-- ---------------------------------------------------------------------------
create or replace function public.prepare_card_payment(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user public.users := app.require_client();
  v_o public.remittance_orders;
  v_cp public.card_payments;
begin
  select * into v_o from public.remittance_orders where id = p_order_id for update;
  if not found or v_o.user_id <> v_user.id then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if v_o.payment_method <> 'card' then
    raise exception 'Esta operación se paga por transferencia.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.card_payments where order_id = v_o.id
              and status in ('succeeded', 'disputed', 'refunded')) then
    raise exception 'Ya consta un pago con tarjeta para la operación %.', v_o.reference using errcode = 'P0001';
  end if;
  if v_o.status <> 'pending_payment' then
    raise exception 'La operación % no admite pagos en su estado actual.', v_o.reference using errcode = 'P0001';
  end if;
  -- Stripe exige al menos 30 minutos de valididad en la sesión de pago
  if now() > v_o.payment_due_at - interval '31 minutes' then
    raise exception 'Queda muy poco tiempo del plazo de pago. Cancela la operación y crea una nueva.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.card_payments where order_id = v_o.id)
       >= app.setting_numeric('max_card_attempts_per_order', 5) then
    raise exception 'Demasiados intentos de pago con tarjeta para esta operación.' using errcode = 'P0001';
  end if;
  select * into v_cp from public.card_payments
   where order_id = v_o.id and status = 'created' and expires_at > now() + interval '5 minutes'
   order by created_at desc limit 1;
  return jsonb_build_object(
    'order_id', v_o.id, 'reference', v_o.reference, 'amount', v_o.send_amount, 'currency', v_o.source_currency,
    'expires_at', least(v_o.payment_due_at, now() + interval '23 hours'),
    'open_session_id', v_cp.checkout_session_id);
end $$;

create or replace function public.system_register_card_session(p_order_id uuid, p_session_id text, p_amount numeric,
  p_currency text, p_expires_at timestamptz, p_livemode boolean, p_user_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_o public.remittance_orders;
  v_id uuid;
begin
  select * into v_o from public.remittance_orders where id = p_order_id for update;
  if not found or v_o.user_id <> p_user_id then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if v_o.payment_method <> 'card' or v_o.status <> 'pending_payment' then
    raise exception 'La operación no admite pago con tarjeta.' using errcode = 'P0001';
  end if;
  if p_amount is distinct from v_o.send_amount or upper(p_currency) <> v_o.source_currency::text then
    raise exception 'El importe de la sesión de pago no coincide con la operación.' using errcode = 'P0001';
  end if;
  if p_livemode and not coalesce((select (value #>> '{}')::boolean from public.platform_settings
                                   where key = 'card_payments_live_allowed'), false) then
    raise exception 'Los pagos reales con tarjeta no están habilitados.' using errcode = 'P0001';
  end if;
  if p_expires_at is null or p_expires_at > v_o.payment_due_at + interval '1 minute' then
    raise exception 'Caducidad de la sesión de pago no válida.' using errcode = '22023';
  end if;
  insert into public.card_payments (order_id, checkout_session_id, amount, currency, livemode, expires_at, created_by)
  values (v_o.id, p_session_id, p_amount, v_o.source_currency, coalesce(p_livemode, false), p_expires_at, p_user_id)
  on conflict (checkout_session_id) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.card_payments where checkout_session_id = p_session_id and order_id = v_o.id;
  end if;
  perform app.log_event('card.session_created', 'remittance_orders', v_o.id::text,
    jsonb_build_object('session', p_session_id, 'amount', p_amount, 'currency', upper(p_currency)));
  return v_id;
end $$;

-- Registra el evento (idempotencia). Devuelve false si ya se había procesado.
create or replace function app.claim_payment_event(p_event_id text, p_type text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.payment_events (provider, event_id, event_type)
  values ('stripe', p_event_id, left(p_type, 80))
  on conflict (provider, event_id) do nothing;
  return found;
end $$;

create or replace function app.finish_payment_event(p_event_id text, p_result text, p_order uuid)
returns text language plpgsql security definer set search_path = ''
as $$
begin
  update public.payment_events set result = left(p_result, 60), order_id = coalesce(p_order, order_id)
   where provider = 'stripe' and event_id = p_event_id;
  return p_result;
end $$;

create or replace function app.card_live_rejected(p_livemode boolean)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(p_livemode, false)
     and not coalesce((select (value #>> '{}')::boolean from public.platform_settings
                        where key = 'card_payments_live_allowed'), false);
$$;

create or replace function public.system_card_checkout_completed(p_event_id text, p_session_id text,
  p_payment_intent text, p_amount numeric, p_currency text, p_payment_status text, p_livemode boolean,
  p_fee numeric, p_fee_currency text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_cp public.card_payments;
  v_o public.remittance_orders;
  v_mismatch boolean;
begin
  if not app.claim_payment_event(p_event_id, 'checkout.session.completed') then
    return 'duplicate';
  end if;
  if app.card_live_rejected(p_livemode) then
    return app.finish_payment_event(p_event_id, 'live_rejected', null);
  end if;
  select * into v_cp from public.card_payments where checkout_session_id = p_session_id for update;
  if not found then
    return app.finish_payment_event(p_event_id, 'unknown_session', null);
  end if;
  if p_payment_status is distinct from 'paid' then
    return app.finish_payment_event(p_event_id, 'not_paid', v_cp.order_id);
  end if;
  if v_cp.status in ('succeeded', 'disputed', 'refunded') then
    return app.finish_payment_event(p_event_id, 'already_succeeded', v_cp.order_id);
  end if;
  select * into v_o from public.remittance_orders where id = v_cp.order_id for update;

  update public.card_payments
     set status = 'succeeded', payment_intent_id = p_payment_intent, amount_received = p_amount,
         fee_amount = case when p_fee is not null and p_fee >= 0 then round(p_fee, 2) end,
         fee_currency = upper(p_fee_currency), succeeded_at = now()
   where id = v_cp.id;

  v_mismatch := p_amount is distinct from v_cp.amount or upper(p_currency) is distinct from v_cp.currency::text;
  if v_mismatch then
    perform app.raise_risk_alert('card_amount_mismatch', 'high', v_o.user_id, v_o.id,
      format('Stripe cobró %s %s y la operación esperaba %s %s.', p_amount, upper(p_currency), v_cp.amount, v_cp.currency),
      jsonb_build_object('session', p_session_id, 'payment_intent', p_payment_intent), 'card_mismatch:' || v_cp.id);
  end if;

  if v_o.status in ('pending_payment', 'payment_expired') then
    perform set_config('app.transition_reason', 'Pago con tarjeta confirmado por Stripe · ' || p_payment_intent, true);
    update public.remittance_orders set status = 'payment_under_review' where id = v_o.id;
    perform set_config('app.transition_reason', '', true);
  else
    -- Cobro con la operación ya cancelada o pagada: hay que revisarlo y devolverlo
    perform app.raise_risk_alert('card_payment_unexpected', 'high', v_o.user_id, v_o.id,
      format('Pago con tarjeta recibido con la operación %s en estado %s: revisar y reembolsar en Stripe.',
             v_o.reference, v_o.status),
      jsonb_build_object('payment_intent', p_payment_intent), 'card_unexpected:' || v_cp.id);
    insert into public.incidents (order_id, user_id, severity, category, title, description)
    values (v_o.id, v_o.user_id, 'high', 'payment', 'Pago con tarjeta inesperado · ' || v_o.reference,
            format('Stripe confirmó un cobro de %s %s (%s) con la operación en estado %s. Revisar y reembolsar desde el panel de Stripe.',
                   p_amount, upper(p_currency), p_payment_intent, v_o.status));
  end if;
  perform app.log_event('card.payment_succeeded', 'remittance_orders', v_o.id::text,
    jsonb_build_object('payment_intent', p_payment_intent, 'amount', p_amount, 'currency', upper(p_currency),
                       'fee', p_fee, 'mismatch', v_mismatch));
  return app.finish_payment_event(p_event_id, case when v_mismatch then 'ok_mismatch' else 'ok' end, v_o.id);
end $$;

create or replace function public.system_card_session_closed(p_event_id text, p_event_type text, p_session_id text,
  p_livemode boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_cp public.card_payments;
begin
  if p_event_type not in ('checkout.session.expired', 'checkout.session.async_payment_failed') then
    raise exception 'Tipo de evento no válido.' using errcode = '22023';
  end if;
  if not app.claim_payment_event(p_event_id, p_event_type) then
    return 'duplicate';
  end if;
  if app.card_live_rejected(p_livemode) then
    return app.finish_payment_event(p_event_id, 'live_rejected', null);
  end if;
  select * into v_cp from public.card_payments where checkout_session_id = p_session_id for update;
  if not found then
    return app.finish_payment_event(p_event_id, 'unknown_session', null);
  end if;
  if v_cp.status = 'created' then
    update public.card_payments
       set status = case when p_event_type = 'checkout.session.expired' then 'expired' else 'failed' end
     where id = v_cp.id;
  end if;
  return app.finish_payment_event(p_event_id, 'ok', v_cp.order_id);
end $$;

create or replace function public.system_card_dispute(p_event_id text, p_payment_intent text, p_amount numeric,
  p_currency text, p_reason text, p_livemode boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_cp public.card_payments;
  v_o public.remittance_orders;
begin
  if not app.claim_payment_event(p_event_id, 'charge.dispute.created') then
    return 'duplicate';
  end if;
  if app.card_live_rejected(p_livemode) then
    return app.finish_payment_event(p_event_id, 'live_rejected', null);
  end if;
  select * into v_cp from public.card_payments where payment_intent_id = p_payment_intent for update;
  if not found then
    return app.finish_payment_event(p_event_id, 'unknown_payment', null);
  end if;
  select * into v_o from public.remittance_orders where id = v_cp.order_id;
  update public.card_payments set status = 'disputed' where id = v_cp.id;
  -- Alerta alta: bloquea el pago al beneficiario si aún no se ha enviado
  perform app.raise_risk_alert('card_dispute', 'high', v_o.user_id, v_o.id,
    format('Contracargo abierto en Stripe por %s %s (motivo: %s).', p_amount, upper(p_currency), coalesce(left(p_reason, 60), '—')),
    jsonb_build_object('payment_intent', p_payment_intent, 'reason', left(p_reason, 60)), 'card_dispute:' || v_cp.id);
  insert into public.incidents (order_id, user_id, severity, category, title, description)
  values (v_o.id, v_o.user_id, 'high', 'fraud', 'Contracargo con tarjeta · ' || v_o.reference,
          format('El titular de la tarjeta disputó %s %s (%s). Responder en el panel de Stripe y revisar la operación en estado %s.',
                 p_amount, upper(p_currency), p_payment_intent, v_o.status));
  perform app.log_event('card.dispute_created', 'remittance_orders', v_o.id::text,
    jsonb_build_object('payment_intent', p_payment_intent, 'amount', p_amount));
  return app.finish_payment_event(p_event_id, 'ok', v_o.id);
end $$;

create or replace function public.system_card_refunded(p_event_id text, p_payment_intent text, p_amount_refunded numeric,
  p_fully_refunded boolean, p_livemode boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_cp public.card_payments;
begin
  if not app.claim_payment_event(p_event_id, 'charge.refunded') then
    return 'duplicate';
  end if;
  if app.card_live_rejected(p_livemode) then
    return app.finish_payment_event(p_event_id, 'live_rejected', null);
  end if;
  select * into v_cp from public.card_payments where payment_intent_id = p_payment_intent for update;
  if not found then
    return app.finish_payment_event(p_event_id, 'unknown_payment', null);
  end if;
  if p_fully_refunded then
    update public.card_payments set status = 'refunded' where id = v_cp.id;
  end if;
  perform app.log_event('card.refunded', 'remittance_orders', v_cp.order_id::text,
    jsonb_build_object('payment_intent', p_payment_intent, 'amount_refunded', p_amount_refunded,
                       'full', p_fully_refunded));
  return app.finish_payment_event(p_event_id, case when p_fully_refunded then 'ok' else 'partial' end, v_cp.order_id);
end $$;

-- El cliente no sube comprobante en pagos con tarjeta
create or replace function public.submit_payment_proof(p_order_id uuid, p_path text, p_filename text, p_mime text,
  p_size integer, p_sha256 text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user public.users := app.require_client();
  v_o public.remittance_orders;
  v_id uuid;
begin
  select * into v_o from public.remittance_orders where id = p_order_id for update;
  if not found or v_o.user_id <> v_user.id then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if v_o.payment_method = 'card' then
    raise exception 'Esta operación se paga con tarjeta: no necesita comprobante.' using errcode = 'P0001';
  end if;
  if v_o.status not in ('pending_payment', 'proof_uploaded', 'payment_not_found') then
    raise exception 'La operación % no admite comprobantes en su estado actual.', v_o.reference using errcode = 'P0001';
  end if;
  if v_o.status = 'pending_payment' and now() > v_o.payment_due_at then
    raise exception 'El plazo de pago ha vencido. Si ya pagaste, contacta con soporte.' using errcode = 'P0001';
  end if;
  if p_path !~ ('^' || v_user.id::text || '/orders/' || v_o.id::text || '/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$')
     or not exists (select 1 from storage.objects where bucket_id = 'payment-proofs' and name = p_path) then
    raise exception 'Fichero no válido.' using errcode = '22023';
  end if;
  if (select count(*) from public.payment_proofs where order_id = v_o.id)
       >= app.setting_numeric('max_proofs_per_order', 5) then
    raise exception 'Has alcanzado el máximo de comprobantes para esta operación.' using errcode = 'P0001';
  end if;
  -- El mismo justificante no puede servir para dos operaciones (fraude habitual).
  -- No se lanza excepción: así el evento de auditoría queda grabado (un raise lo revertiría).
  -- Devuelve NULL y el servidor muestra el aviso y elimina el fichero.
  if exists (select 1 from public.payment_proofs where sha256 = p_sha256 and order_id <> v_o.id) then
    perform app.log_event('proof.duplicate_hash', 'remittance_orders', v_o.id::text, jsonb_build_object('sha256', p_sha256));
    return null;
  end if;
  if exists (select 1 from public.payment_proofs where sha256 = p_sha256 and order_id = v_o.id) then
    raise exception 'Ya subiste este mismo comprobante.' using errcode = 'P0001';
  end if;

  insert into public.payment_proofs (order_id, uploaded_by, storage_path, original_filename, mime_type, size_bytes, sha256)
  values (v_o.id, v_user.id, p_path, left(p_filename, 255), p_mime, p_size, p_sha256)
  returning id into v_id;

  perform set_config('app.transition_reason', 'Comprobante subido por el cliente', true);
  if v_o.status = 'pending_payment' then
    update public.remittance_orders set status = 'proof_uploaded' where id = v_o.id;
  elsif v_o.status = 'payment_not_found' then
    update public.remittance_orders set status = 'payment_under_review' where id = v_o.id;
  end if;
  perform set_config('app.transition_reason', '', true);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 11. Liquidez, contabilidad y pago al beneficiario (VES o USDT)
-- ---------------------------------------------------------------------------
create or replace function app.guard_liquidity_reservation()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_account public.bank_accounts%rowtype;
  v_order public.remittance_orders%rowtype;
  v_available numeric;
begin
  if tg_op = 'INSERT' then
    select * into v_account from public.bank_accounts where id = new.bank_account_id for update;
    select * into v_order from public.remittance_orders where id = new.order_id;
    if v_account.currency not in ('VES', 'USDT') or v_account.purpose <> 'payout' then
      raise exception 'Las reservas de liquidez se hacen sobre cuentas de pago en VES o USDT.' using errcode = 'P0001';
    end if;
    if v_account.currency <> v_order.payout_currency then
      raise exception 'La moneda de la cuenta no coincide con la del pago al beneficiario.' using errcode = 'P0001';
    end if;
    if v_account.currency = 'USDT'
       and v_account.crypto_network is distinct from (v_order.beneficiary_snapshot ->> 'crypto_network') then
      raise exception 'La wallet de pago debe ser de la misma red que la del beneficiario.' using errcode = 'P0001';
    end if;
    select available into v_available from app.bank_account_balance(new.bank_account_id);
    if v_available < new.amount then
      raise exception 'Liquidez insuficiente en %: disponible %, necesario %.',
        v_account.name, v_available, new.amount using errcode = 'P0001';
    end if;
    return new;
  end if;

  if (new.bank_account_id, new.order_id, new.amount, new.created_at)
     is distinct from (old.bank_account_id, old.order_id, old.amount, old.created_at) then
    raise exception 'Una reserva no puede modificarse.' using errcode = 'P0001';
  end if;
  if old.status <> 'active' and new.status <> old.status then
    raise exception 'La reserva ya está %.', old.status using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function app.order_financials()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_in   public.treasury_movements;
  v_res  public.liquidity_reservations;
  v_cp   public.card_payments;
  v_acc  record;
  v_mov  uuid;
  v_q    public.quotes;
  v_margin numeric;
  v_cost   numeric;
  v_cur  public.currency_code := new.source_currency::text::public.currency_code;
  v_pay  public.currency_code := new.payout_currency;
  v_net  text := new.beneficiary_snapshot ->> 'crypto_network';
  v_bank uuid := (new.payment_instructions ->> 'bank_account_id')::uuid;
begin
  if new.status = old.status then
    return null;
  end if;
  select * into v_in from public.treasury_movements
   where order_id = new.id and kind = 'client_funds_in' order by created_at limit 1;
  select * into v_res from public.liquidity_reservations
   where order_id = new.id and status = 'active';

  -- 1) Fondos confirmados (o reembolso de fondos que sí llegaron): entrada en la cuenta de cobro
  if new.status in ('funds_confirmed', 'refund_pending') and v_in.id is null then
    insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, order_id,
                                           description, recorded_by)
    values (v_bank, 'in', 'client_funds_in', new.send_amount, v_cur, new.id,
            'Fondos del cliente · ' || new.reference, auth.uid())
    returning id into v_mov;
    perform app.post_ledger('Fondos recibidos · ' || new.reference, new.id, v_mov, jsonb_build_array(
      app.je(app.bank_ledger_code(v_cur), 'debit', new.send_amount, v_cur),
      app.je('2000.' || v_cur::text, 'credit', new.send_amount, v_cur)));
    select * into v_in from public.treasury_movements where id = v_mov;

    -- Comisión de la pasarela de tarjeta: gasto bancario de la operación
    if new.payment_method = 'card' then
      select * into v_cp from public.card_payments
       where order_id = new.id and status in ('succeeded', 'disputed', 'refunded')
       order by succeeded_at desc limit 1;
      if v_cp.fee_amount > 0 and v_cp.fee_currency = v_cur::text
         and not exists (select 1 from public.treasury_movements
                          where order_id = new.id and kind = 'bank_fee' and external_reference = v_cp.payment_intent_id) then
        insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, order_id,
                                               description, external_reference, recorded_by)
        values (v_bank, 'out', 'bank_fee', v_cp.fee_amount, v_cur, new.id,
                'Comisión pasarela de pago (Stripe) · ' || new.reference, v_cp.payment_intent_id, auth.uid())
        returning id into v_mov;
        perform app.post_ledger('Comisión pasarela de pago · ' || new.reference, new.id, v_mov, jsonb_build_array(
          app.je('5000.' || v_cur::text, 'debit', v_cp.fee_amount, v_cur),
          app.je(app.bank_ledger_code(v_cur), 'credit', v_cp.fee_amount, v_cur)));
      end if;
    end if;
  end if;

  -- 2) Pago aprobado: reservar la liquidez comprometida (VES o USDT) en la cuenta de pagos con más disponible
  if new.status = 'pending_payout' and v_res.id is null then
    select b.id, x.available into v_acc
      from public.bank_accounts b
      cross join lateral app.bank_account_balance(b.id) x
     where b.currency = v_pay and b.purpose = 'payout' and b.is_active
       and (v_pay <> 'USDT' or b.crypto_network = v_net)
     order by x.available desc
     limit 1;
    if v_acc.id is null or v_acc.available < new.receive_amount then
      raise exception 'Liquidez % insuficiente para aprobar el pago: necesario % %, disponible % %. Registra una compra de liquidez.',
        v_pay::text || case when v_pay = 'USDT' then ' (' || coalesce(v_net, '?') || ')' else '' end,
        new.receive_amount, v_pay, coalesce(v_acc.available, 0), v_pay using errcode = 'P0001';
    end if;
    -- El trigger de reservas vuelve a comprobar el disponible con la cuenta bloqueada
    insert into public.liquidity_reservations (bank_account_id, order_id, amount, created_by)
    values (v_acc.id, new.id, new.receive_amount, auth.uid());
  end if;

  -- 3) Pago al beneficiario realizado: salida (consume la reserva) y reconocimiento de ingresos
  if new.status = 'payout_sent' then
    if exists (select 1 from public.treasury_movements where order_id = new.id and kind = 'payout_out') then
      return null;
    end if;
    insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, order_id,
                                           reservation_id, description, occurred_at, recorded_by)
    values (coalesce(v_res.bank_account_id,
                     (select b.id from public.bank_accounts b where b.currency = v_pay and b.purpose = 'payout'
                       and b.is_active and (v_pay <> 'USDT' or b.crypto_network = v_net)
                       order by b.created_at limit 1)),
            'out', 'payout_out', new.receive_amount, v_pay, new.id, v_res.id,
            'Pago al beneficiario · ' || new.reference, coalesce(new.payout_sent_at, now()), auth.uid())
    returning id into v_mov;
    if v_res.id is not null then
      update public.liquidity_reservations set status = 'consumed', consumed_at = now(), consumed_movement_id = v_mov
       where id = v_res.id;
    end if;

    select * into v_q from public.quotes where id = new.quote_id;
    v_margin := case when coalesce(v_q.reference_rate, 0) > 0
                     then round(new.net_amount - new.receive_amount / v_q.reference_rate, 2) else 0 end;
    v_cost := new.net_amount - v_margin;
    perform app.post_ledger(
      case when v_pay = 'USDT' then 'Pago en USDT · ' else 'Pago en Venezuela · ' end || new.reference,
      new.id, v_mov, jsonb_build_array(
      app.je('2000.' || v_cur::text, 'debit', new.send_amount, v_cur),
      app.je('4000.' || v_cur::text, 'credit', new.fee_amount, v_cur),
      app.je('4010.' || v_cur::text, case when v_margin >= 0 then 'credit' else 'debit' end, abs(v_margin), v_cur),
      app.je('1900.' || v_cur::text, 'credit', v_cost, v_cur),
      app.je('1900.' || v_pay::text, 'debit', new.receive_amount, v_pay),
      app.je(app.bank_ledger_code(v_pay), 'credit', new.receive_amount, v_pay)));
    insert into public.commissions (order_id, currency, fee_amount, fx_margin_amount)
    values (new.id, new.source_currency, new.fee_amount, v_margin)
    on conflict (order_id) do nothing;
  end if;

  -- 4) Sin pago al beneficiario: se libera la liquidez reservada
  if new.status in ('refund_pending', 'cancelled', 'payment_under_review', 'funds_confirmed') and v_res.id is not null then
    update public.liquidity_reservations
       set status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'Orden ' || new.reference || ' → ' || new.status::text
     where id = v_res.id;
  end if;

  -- 5) No se cancela una orden con fondos recibidos y no devueltos: debe reembolsarse
  if new.status = 'cancelled' and v_in.id is not null
     and not exists (select 1 from public.treasury_movements where order_id = new.id and kind = 'refund_out') then
    raise exception 'La operación % tiene fondos recibidos: inicia un reembolso en lugar de cancelarla.', new.reference
      using errcode = 'P0001';
  end if;

  -- 6) Reembolso realizado: salida desde la cuenta donde entraron los fondos
  if new.status = 'refunded' then
    if v_in.id is null then
      raise exception 'No constan fondos recibidos para reembolsar en %.', new.reference using errcode = 'P0001';
    end if;
    if new.payment_method = 'card' and not exists (
         select 1 from public.card_payments where order_id = new.id and status = 'refunded') then
      raise exception 'Reembolsa primero el cargo en el panel de Stripe. Cuando Stripe lo confirme podrás marcar % como reembolsada.',
        new.reference using errcode = 'P0001';
    end if;
    insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, order_id,
                                           description, recorded_by)
    values (v_in.bank_account_id, 'out', 'refund_out', v_in.amount, v_in.currency, new.id,
            'Reembolso al cliente · ' || new.reference, auth.uid())
    returning id into v_mov;
    perform app.post_ledger('Reembolso · ' || new.reference, new.id, v_mov, jsonb_build_array(
      app.je('2000.' || v_in.currency::text, 'debit', v_in.amount, v_in.currency),
      app.je(app.bank_ledger_code(v_in.currency), 'credit', v_in.amount, v_in.currency)));
  end if;
  return null;
end $$;

create or replace function public.admin_record_liquidity_purchase(p_from_account uuid, p_amount_out numeric,
  p_to_account uuid, p_amount_in numeric, p_description text, p_external_reference text default null,
  p_occurred_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_from public.bank_accounts;
  v_to public.bank_accounts;
  v_out uuid;
  v_in uuid;
  v_when timestamptz := coalesce(p_occurred_at, now());
  v_desc text := trim(coalesce(p_description, ''));
begin
  perform app.require_staff('treasury.manage');
  select * into v_from from public.bank_accounts where id = p_from_account;
  select * into v_to from public.bank_accounts where id = p_to_account;
  if v_from.id is null or v_to.id is null then
    raise exception 'Cuenta inexistente.' using errcode = 'P0001';
  end if;
  if v_from.currency in ('VES', 'USDT') or v_to.currency not in ('VES', 'USDT') then
    raise exception 'La compra de liquidez va de una cuenta EUR/USD a una cuenta VES o a una wallet USDT.' using errcode = 'P0001';
  end if;
  if p_amount_out is null or p_amount_out <= 0 or scale(p_amount_out) > 2
     or p_amount_in is null or p_amount_in <= 0 or scale(p_amount_in) > 2 then
    raise exception 'Importes no válidos.' using errcode = '22023';
  end if;
  if v_when > now() + interval '5 minutes' then
    raise exception 'La fecha no puede ser futura.' using errcode = 'P0001';
  end if;
  if char_length(v_desc) < 5 then
    v_desc := 'Compra de liquidez';
  end if;
  insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, description,
                                         external_reference, occurred_at, recorded_by)
  values (v_from.id, 'out', 'liquidity_purchase', p_amount_out, v_from.currency, v_desc,
          nullif(trim(p_external_reference), ''), v_when, auth.uid())
  returning id into v_out;
  insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, description,
                                         external_reference, occurred_at, recorded_by)
  values (v_to.id, 'in', 'liquidity_purchase', p_amount_in, v_to.currency, v_desc,
          nullif(trim(p_external_reference), ''), v_when, auth.uid())
  returning id into v_in;
  perform app.post_ledger('Compra de liquidez · ' || v_desc || ' · tasa ' || round(p_amount_in / p_amount_out, 4),
    null, v_out, jsonb_build_array(
      app.je('1900.' || v_from.currency::text, 'debit', p_amount_out, v_from.currency),
      app.je(app.bank_ledger_code(v_from.currency), 'credit', p_amount_out, v_from.currency),
      app.je(app.bank_ledger_code(v_to.currency), 'debit', p_amount_in, v_to.currency),
      app.je('1900.' || v_to.currency::text, 'credit', p_amount_in, v_to.currency)));
  return v_in;
end $$;

create or replace function public.admin_create_bank_account(p_name text, p_bank_name text, p_country text,
  p_currency public.currency_code, p_purpose text, p_holder_name text, p_account_masked text, p_opening_balance numeric,
  p_show_in_instructions boolean default false, p_public_details jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_staff('treasury.manage');
  if coalesce(char_length(trim(p_name)), 0) < 3 or coalesce(char_length(trim(p_bank_name)), 0) < 2 then
    raise exception 'Indica nombre de la cuenta y banco.' using errcode = 'P0001';
  end if;
  if p_currency = 'USDT' then
    raise exception 'Las wallets USDT se dan de alta con su propio formulario.' using errcode = 'P0001';
  end if;
  if p_opening_balance is null or p_opening_balance < 0 or scale(p_opening_balance) > 2 then
    raise exception 'Saldo inicial no válido.' using errcode = '22023';
  end if;
  if p_show_in_instructions and p_purpose <> 'collection' then
    raise exception 'Solo una cuenta de cobro puede mostrarse en las instrucciones de pago.' using errcode = 'P0001';
  end if;
  if p_purpose = 'payout' and p_currency <> 'VES' then
    raise exception 'Las cuentas bancarias de pago a beneficiarios son en VES (para USDT, usa una wallet).' using errcode = 'P0001';
  end if;
  insert into public.bank_accounts (name, bank_name, country, currency, purpose, holder_name, account_masked,
                                    opening_balance, show_in_payment_instructions, public_payment_details, created_by)
  values (trim(p_name), trim(p_bank_name), upper(p_country), p_currency, p_purpose, nullif(trim(p_holder_name), ''),
          nullif(trim(p_account_masked), ''), p_opening_balance, coalesce(p_show_in_instructions, false),
          coalesce(p_public_details, '{}'::jsonb), auth.uid())
  returning id into v_id;
  perform app.post_opening_balance(v_id);
  return v_id;
end $$;

create or replace function public.admin_create_crypto_wallet(p_name text, p_network text, p_address_masked text,
  p_opening_balance numeric)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_staff('treasury.manage');
  if coalesce(char_length(trim(p_name)), 0) < 3 then
    raise exception 'Indica el nombre de la wallet.' using errcode = 'P0001';
  end if;
  if p_network not in ('TRON', 'ETHEREUM') then
    raise exception 'Red no válida (TRON o ETHEREUM).' using errcode = '22023';
  end if;
  if coalesce(char_length(trim(p_address_masked)), 0) not between 6 and 20 then
    raise exception 'Indica la dirección abreviada (por ejemplo TQ7x…9aB2).' using errcode = '22023';
  end if;
  if p_opening_balance is null or p_opening_balance < 0 or scale(p_opening_balance) > 2 then
    raise exception 'Saldo inicial no válido.' using errcode = '22023';
  end if;
  insert into public.bank_accounts (name, bank_name, country, currency, purpose, account_masked, crypto_network,
                                    opening_balance, created_by)
  values (trim(p_name), 'Wallet USDT · ' || case p_network when 'TRON' then 'TRON (TRC-20)' else 'Ethereum (ERC-20)' end,
          'ZZ', 'USDT', 'payout', trim(p_address_masked), p_network, p_opening_balance, auth.uid())
  returning id into v_id;
  perform app.post_opening_balance(v_id);
  return v_id;
end $$;

create or replace function public.admin_create_card_account(p_name text, p_currency public.source_currency,
  p_opening_balance numeric)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_staff('treasury.manage');
  if coalesce(char_length(trim(p_name)), 0) < 3 then
    raise exception 'Indica el nombre de la cuenta.' using errcode = 'P0001';
  end if;
  if p_opening_balance is null or p_opening_balance < 0 or scale(p_opening_balance) > 2 then
    raise exception 'Saldo inicial no válido.' using errcode = '22023';
  end if;
  -- El saldo de Stripe puede quedar en negativo (p. ej. al reembolsar un cargo cuya comisión no se devuelve):
  -- Stripe lo compensa con cobros futuros o con la cuenta bancaria vinculada.
  insert into public.bank_accounts (name, bank_name, country, currency, purpose, collection_channel,
                                    opening_balance, allow_negative, created_by)
  values (trim(p_name), 'Stripe (saldo de tarjetas)', 'IE', p_currency::text::public.currency_code, 'collection', 'card',
          p_opening_balance, true, auth.uid())
  returning id into v_id;
  perform app.post_opening_balance(v_id);
  return v_id;
end $$;

create or replace function public.admin_ledger_check()
returns table(currency public.currency_code, treasury_balance numeric, ledger_balance numeric, difference numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform app.require_staff('ledger.read');
  return query
  with t as (
    select a.currency, sum(b.current_balance) as bal
      from public.bank_accounts a cross join lateral app.bank_account_balance(a.id) b
     group by a.currency
  ), l as (
    select e.currency, sum(case when e.side = 'debit' then e.amount else -e.amount end) as bal
      from public.ledger_entries e
     where e.account_code in ('1000.EUR', '1000.USD', '1010.VES', '1020.USDT')
     group by e.currency
  ), c as (select unnest(array['EUR', 'USD', 'VES', 'USDT']::public.currency_code[]) as currency)
  select c.currency, coalesce(t.bal, 0), coalesce(l.bal, 0), coalesce(t.bal, 0) - coalesce(l.bal, 0)
    from c left join t on t.currency = c.currency left join l on l.currency = c.currency
   order by c.currency;
end $$;

create or replace function public.admin_payout_details(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_o public.remittance_orders;
  v_a public.beneficiary_accounts;
begin
  perform app.require_staff('orders.approve_payout');
  select * into v_o from public.remittance_orders where id = p_order_id;
  if not found then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if v_o.status not in ('pending_payout', 'under_review', 'payout_sent') then
    raise exception 'Los datos de pago solo se muestran con el pago aprobado.' using errcode = 'P0001';
  end if;
  select * into v_a from public.beneficiary_accounts where id = v_o.beneficiary_account_id;
  perform app.log_event('order.payout_details_viewed', 'remittance_orders', v_o.id::text, '{}'::jsonb);
  return jsonb_build_object(
    'payout_method', v_a.payout_method, 'bank_code', v_a.bank_code, 'account_type', v_a.account_type,
    'account_number_enc', v_a.account_number_enc, 'pago_movil_phone', v_a.pago_movil_phone,
    'holder_document_type', v_a.holder_document_type, 'holder_document_enc', v_a.holder_document_enc,
    'crypto_network', v_a.crypto_network, 'wallet_address_enc', v_a.wallet_address_enc,
    'amount', v_o.receive_amount, 'currency', v_o.payout_currency, 'reference', v_o.reference);
end $$;

create or replace function public.admin_register_payout(p_order_id uuid, p_expected_version integer, p_path text,
  p_filename text, p_mime text, p_size integer, p_sha256 text, p_bank_reference text, p_paid_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_o public.remittance_orders;
  v_a public.beneficiary_accounts;
  v_ref text := trim(coalesce(p_bank_reference, ''));
begin
  perform app.require_staff('orders.approve_payout');
  select * into v_o from public.remittance_orders where id = p_order_id for update;
  if not found then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if p_expected_version is distinct from v_o.row_version then
    raise exception 'STALE: la operación % ha cambiado. Recarga antes de continuar.', v_o.reference using errcode = 'P0001';
  end if;
  if v_o.status not in ('pending_payout', 'under_review') or v_o.payout_approved_at is null then
    raise exception 'El pago no está aprobado para esta operación.' using errcode = 'P0001';
  end if;
  select * into v_a from public.beneficiary_accounts where id = v_o.beneficiary_account_id;
  if v_a.payout_method = 'crypto_wallet' then
    -- La referencia es el hash de la transacción en la red de la wallet
    if (v_a.crypto_network = 'TRON' and v_ref !~ '^[0-9a-fA-F]{64}$')
       or (v_a.crypto_network = 'ETHEREUM' and v_ref !~ '^0x[0-9a-fA-F]{64}$') then
      raise exception 'Hash de transacción no válido para la red %.', v_a.crypto_network using errcode = '22023';
    end if;
    v_ref := lower(v_ref);
    if exists (select 1 from public.payout_proofs where lower(bank_reference) = v_ref) then
      raise exception 'Ese hash de transacción ya está registrado en otra operación.' using errcode = 'P0001';
    end if;
  elsif char_length(v_ref) < 4 then
    raise exception 'Indica la referencia bancaria de la transferencia.' using errcode = 'P0001';
  end if;
  if p_paid_at is null or p_paid_at > now() + interval '5 minutes' or p_paid_at < v_o.payout_approved_at - interval '1 day' then
    raise exception 'Fecha de pago no válida.' using errcode = 'P0001';
  end if;
  if p_path !~ ('^' || v_o.user_id::text || '/orders/' || v_o.id::text || '/payout-[0-9a-f-]{36}\.(jpg|png|webp|pdf)$')
     or not exists (select 1 from storage.objects where bucket_id = 'payout-proofs' and name = p_path) then
    raise exception 'Justificante no válido.' using errcode = '22023';
  end if;
  insert into public.payout_proofs (order_id, uploaded_by, storage_path, original_filename, mime_type, size_bytes,
                                    sha256, bank_reference, paid_at)
  values (v_o.id, auth.uid(), p_path, left(p_filename, 255), p_mime, p_size, p_sha256, v_ref, p_paid_at);

  perform set_config('app.transition_reason',
    case when v_a.payout_method = 'crypto_wallet' then 'Pago en USDT registrado · tx ' else 'Pago en Venezuela registrado · ref. ' end
    || v_ref, true);
  update public.remittance_orders set status = 'payout_sent', payout_sent_at = p_paid_at, payout_sent_by = auth.uid()
   where id = v_o.id;
  perform set_config('app.transition_reason', '', true);
  perform app.log_event('order.payout_sent', 'remittance_orders', v_o.id::text,
    jsonb_build_object('bank_reference', v_ref, 'currency', v_o.payout_currency));
end $$;

-- ---------------------------------------------------------------------------
-- 12. Riesgo: wallet compartida entre clientes distintos
-- ---------------------------------------------------------------------------
create or replace function app.evaluate_order_risk()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  c jsonb := coalesce((select value from public.platform_settings where key = 'risk_rules'), '{}'::jsonb);
  v_limit numeric := coalesce((select (value ->> new.source_currency::text)::numeric
                                 from public.platform_settings where key = 'client_daily_limit'), 3000);
  v_n1h integer;
  v_n24 integer;
  v_sum24 numeric;
  v_user public.users;
  v_acc public.beneficiary_accounts;
  v_ben_created timestamptz;
  v_shared integer;
  v_cancel integer;
begin
  -- Velocidad: varias órdenes en una hora
  select count(*) into v_n1h from public.remittance_orders
   where user_id = new.user_id and created_at > now() - interval '1 hour';
  if v_n1h >= coalesce((c ->> 'velocity_orders_1h')::int, 3) then
    perform app.raise_risk_alert('velocity', 'medium', new.user_id, new.id,
      format('%s órdenes creadas en la última hora.', v_n1h), jsonb_build_object('orders_1h', v_n1h),
      'velocity:' || new.id);
  end if;

  -- Fraccionamiento: varias órdenes en 24 h que rozan el límite diario
  select count(*), coalesce(sum(send_amount), 0) into v_n24, v_sum24 from public.remittance_orders
   where user_id = new.user_id and source_currency = new.source_currency
     and created_at > now() - interval '24 hours' and status not in ('cancelled', 'payment_expired');
  if v_n24 >= 3 and v_sum24 >= v_limit * coalesce((c ->> 'structuring_share_24h')::numeric, 0.8) then
    perform app.raise_risk_alert('structuring', 'high', new.user_id, new.id,
      format('%s órdenes en 24 h por %s %s (límite %s): posible fraccionamiento.', v_n24, v_sum24, new.source_currency, v_limit),
      jsonb_build_object('orders_24h', v_n24, 'sum_24h', v_sum24, 'limit', v_limit), 'structuring:' || new.id);
  end if;

  -- Cuenta nueva con importe alto
  select * into v_user from public.users where id = new.user_id;
  if v_user.created_at > now() - make_interval(hours => coalesce((c ->> 'new_account_hours')::int, 24))
     and new.send_amount >= coalesce((c ->> 'new_account_amount')::numeric, 1000) then
    perform app.raise_risk_alert('new_account_high_amount', 'medium', new.user_id, new.id,
      format('Cuenta creada hace menos de %s h envía %s %s.', coalesce((c ->> 'new_account_hours')::int, 24), new.send_amount, new.source_currency),
      jsonb_build_object('account_created_at', v_user.created_at, 'amount', new.send_amount), 'new_account:' || new.id);
  end if;

  -- Beneficiario recién creado con importe alto
  select b.created_at into v_ben_created from public.beneficiaries b where b.id = new.beneficiary_id;
  if v_ben_created > now() - make_interval(mins => coalesce((c ->> 'new_beneficiary_minutes')::int, 60))
     and new.send_amount >= coalesce((c ->> 'new_beneficiary_amount')::numeric, 1500) then
    perform app.raise_risk_alert('new_beneficiary_high_amount', 'low', new.user_id, new.id,
      format('Beneficiario dado de alta hace menos de %s min recibe %s %s.', coalesce((c ->> 'new_beneficiary_minutes')::int, 60), new.send_amount, new.source_currency),
      jsonb_build_object('beneficiary_created_at', v_ben_created), 'new_beneficiary:' || new.id);
  end if;

  -- Cuenta o wallet de destino compartida por clientes distintos (posible cuenta mula)
  select * into v_acc from public.beneficiary_accounts where id = new.beneficiary_account_id;
  select count(distinct b.user_id) into v_shared
    from public.beneficiary_accounts a join public.beneficiaries b on b.id = a.beneficiary_id
   where b.user_id <> new.user_id
     and ((v_acc.account_number_hash is not null and a.account_number_hash = v_acc.account_number_hash)
          or (v_acc.pago_movil_phone is not null and a.pago_movil_phone = v_acc.pago_movil_phone and a.bank_code = v_acc.bank_code)
          or (v_acc.wallet_address_hash is not null and a.wallet_address_hash = v_acc.wallet_address_hash));
  if v_shared > 0 then
    perform app.raise_risk_alert('shared_payout_account', 'high', new.user_id, new.id,
      format('La cuenta de destino figura también en beneficiarios de %s cliente(s) distinto(s).', v_shared),
      jsonb_build_object('other_clients', v_shared,
                         'last4', coalesce(v_acc.account_last4, right(v_acc.pago_movil_phone, 4), v_acc.wallet_address_hint)),
      'shared_account:' || new.id);
  end if;

  -- Cancelaciones o vencimientos repetidos
  select count(*) into v_cancel from public.remittance_orders
   where user_id = new.user_id and status in ('cancelled', 'payment_expired') and updated_at > now() - interval '7 days';
  if v_cancel >= coalesce((c ->> 'cancellations_7d')::int, 3) then
    perform app.raise_risk_alert('repeated_cancellations', 'low', new.user_id, new.id,
      format('%s órdenes canceladas o vencidas en 7 días.', v_cancel), jsonb_build_object('cancelled_7d', v_cancel),
      'cancellations:' || new.user_id || ':' || to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD'));
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 13. Panel y rentabilidad
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard_series(p_bucket text, p_periods integer)
returns table(bucket date, orders integer, completed integer, volume_eur numeric, volume_usd numeric,
              volume_ves numeric, fee_eur numeric, fee_usd numeric, margin_eur numeric, margin_usd numeric)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_unit text := case p_bucket when 'week' then 'week' when 'month' then 'month' else 'day' end;
  v_n integer := least(greatest(coalesce(p_periods, 30), 1), 400);
  v_step interval := case p_bucket when 'week' then interval '1 week' when 'month' then interval '1 month' else interval '1 day' end;
  v_end date := date_trunc(v_unit, now() at time zone 'Europe/Madrid')::date;
  v_start date := (v_end - v_step * (v_n - 1))::date;
begin
  perform app.require_staff('dashboard.read');
  return query
  with buckets as (
    select generate_series(v_start::timestamp, v_end::timestamp, v_step)::date as b
  ), o as (
    select date_trunc(v_unit, r.created_at at time zone 'Europe/Madrid')::date as b, r.*
      from public.remittance_orders r
     where r.created_at >= (v_start::timestamp at time zone 'Europe/Madrid')
       and r.status not in ('cancelled', 'payment_expired', 'refunded')
  ), c as (
    select date_trunc(v_unit, k.recognized_at at time zone 'Europe/Madrid')::date as b, k.*
      from public.commissions k
     where k.recognized_at >= (v_start::timestamp at time zone 'Europe/Madrid')
  )
  select bk.b,
         (select count(*)::integer from o where o.b = bk.b),
         (select count(*)::integer from o where o.b = bk.b and o.status = 'completed'),
         (select coalesce(sum(send_amount), 0) from o where o.b = bk.b and o.source_currency = 'EUR'),
         (select coalesce(sum(send_amount), 0) from o where o.b = bk.b and o.source_currency = 'USD'),
         (select coalesce(sum(receive_amount), 0) from o where o.b = bk.b and o.payout_currency = 'VES'),
         (select coalesce(sum(fee_amount), 0) from c where c.b = bk.b and c.currency = 'EUR'),
         (select coalesce(sum(fee_amount), 0) from c where c.b = bk.b and c.currency = 'USD'),
         (select coalesce(sum(fx_margin_amount), 0) from c where c.b = bk.b and c.currency = 'EUR'),
         (select coalesce(sum(fx_margin_amount), 0) from c where c.b = bk.b and c.currency = 'USD')
    from buckets bk order by bk.b;
end $$;

drop view public.order_profitability;
create view public.order_profitability with (security_invoker = true) as
select o.id as order_id, o.reference, o.source_currency, o.send_amount, o.receive_amount, o.payout_currency,
       o.payment_method, o.status, o.created_at, c.recognized_at,
       coalesce(c.fee_amount, 0) as fee_amount,
       coalesce(c.fx_margin_amount, 0) as fx_margin_amount,
       coalesce(bc.cost, 0) as bank_costs,
       coalesce(c.fee_amount, 0) + coalesce(c.fx_margin_amount, 0) - coalesce(bc.cost, 0) as net_profit
  from public.remittance_orders o
  join public.commissions c on c.order_id = o.id
  left join lateral (
    select sum(case when m.direction = 'out' then m.amount else -m.amount end) as cost
      from public.treasury_movements m
     where m.order_id = o.id and m.currency::text = o.source_currency::text
       and (m.kind = 'bank_fee'
            or (m.kind = 'reversal' and m.reversal_of_id in (select x.id from public.treasury_movements x where x.kind = 'bank_fee')))
  ) bc on true;
revoke all on public.order_profitability from public, anon, authenticated;
grant select on public.order_profitability to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 15. Informe diario: VES y USDT por separado; propuestas solo para VES
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.build_daily_fx_report(p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cutoff timestamptz := least(now(), ((p_date + 1)::timestamp at time zone 'Europe/Madrid'));
  v_day_start timestamptz := ((p_date - 1)::timestamp at time zone 'Europe/Madrid');
  v_day_end timestamptz := (p_date::timestamp at time zone 'Europe/Madrid');
  v_cfg jsonb := coalesce((select value from public.platform_settings where key = 'rate_proposal'), '{}'::jsonb);
  v_sources jsonb;
  v_commercial jsonb;
  v_proposals jsonb := '{}'::jsonb;
  v_activity jsonb;
  v_liquidity jsonb;
  v_alerts jsonb := '[]'::jsonb;
  v_gap jsonb;
  v_no_data text[] := '{}';
  v_cur text;
  v_ref record;
  v_src public.exchange_sources;
  v_margin numeric;
  v_active numeric;
  v_proposed numeric;
  v_scen jsonb;
  r record;
begin
  -- Fuentes: último dato hasta el corte, antigüedad, variación 24 h y rango 7 días
  select coalesce(jsonb_agg(x order by x.ord), '[]'::jsonb) into v_sources from (
    select s.display_order as ord, s.code, s.name, s.kind, s.base_currency as base, s.quote_currency as quote,
           s.fetch_method as method, s.is_enabled as enabled, s.stale_after_minutes,
           l.value, l.observed_at,
           case when l.observed_at is not null then round(extract(epoch from (v_cutoff - l.observed_at)) / 60) end as age_minutes,
           case when l.observed_at is null then 'no_data'
                when l.observed_at < v_cutoff - make_interval(mins => s.stale_after_minutes) then 'stale'
                else 'fresh' end as freshness,
           d.value as value_24h_ago,
           case when d.value is not null and l.value is not null then round((l.value / d.value - 1) * 100, 2) end as change_24h_percent,
           h.min7, h.max7,
           s.last_error
      from public.exchange_sources s
      left join lateral app.fx_latest(s.id, v_cutoff) l on true
      left join lateral app.fx_latest(s.id, v_cutoff - interval '1 day') d on true
      left join lateral (
        select min(hh.min_value) as min7, max(hh.max_value) as max7 from public.exchange_rate_history hh
         where hh.source_id = s.id and hh.rate_date between p_date - 6 and p_date
      ) h on true
     where s.is_enabled
  ) x;

  -- Alertas de fuentes
  for r in select e from jsonb_array_elements(v_sources) e loop
    if r.e ->> 'freshness' = 'stale' then
      v_alerts := v_alerts || jsonb_build_array(format('%s: dato antiguo (%s h).', r.e ->> 'name',
                    round((r.e ->> 'age_minutes')::numeric / 60)));
    elsif r.e ->> 'freshness' = 'no_data' then
      v_no_data := v_no_data || (r.e ->> 'name');
    end if;
  end loop;
  if cardinality(v_no_data) > 0 then
    v_alerts := v_alerts || jsonb_build_array(format('Sin datos: %s.', array_to_string(v_no_data, ', ')));
  end if;

  -- Brecha entre referencias en dólares (USD y USDT frente a VES) con dato fresco
  select jsonb_build_object('min_source', mn.name, 'min_value', mn.value, 'max_source', mx.name, 'max_value', mx.value,
                            'gap_percent', round((mx.value / mn.value - 1) * 100, 2))
    into v_gap
    from (select e ->> 'name' as name, (e ->> 'value')::numeric as value from jsonb_array_elements(v_sources) e
           where e ->> 'quote' = 'VES' and e ->> 'base' in ('USD', 'USDT') and e ->> 'freshness' = 'fresh'
           order by 2 asc limit 1) mn,
         (select e ->> 'name' as name, (e ->> 'value')::numeric as value from jsonb_array_elements(v_sources) e
           where e ->> 'quote' = 'VES' and e ->> 'base' in ('USD', 'USDT') and e ->> 'freshness' = 'fresh'
           order by 2 desc limit 1) mx
   where mn.name <> mx.name;

  -- Tasas comerciales activas
  select coalesce(jsonb_agg(jsonb_build_object(
           'currency', c.source_currency, 'payout_currency', c.payout_currency, 'rate', c.rate, 'reference_rate', c.reference_rate,
           'reference_source', s.name, 'margin_percent', c.margin_percent, 'activated_at', c.activated_at)
         order by c.source_currency, c.payout_currency), '[]'::jsonb)
    into v_commercial
    from public.commercial_rates c
    left join public.exchange_sources s on s.id = c.reference_source_id
   where c.status = 'active';

  -- Tasas propuestas (solo propuesta: requieren creación y activación manual)
  foreach v_cur in array array['EUR', 'USD'] loop
    select * into v_src from public.exchange_sources where code = v_cfg -> v_cur ->> 'source';
    v_margin := coalesce((v_cfg -> v_cur ->> 'margin_percent')::numeric, 3);
    select rate into v_active from public.commercial_rates
     where source_currency = v_cur::public.source_currency and payout_currency = 'VES' and status = 'active';
    if v_src.id is null then
      v_proposals := v_proposals || jsonb_build_object(v_cur, jsonb_build_object(
        'status', 'unavailable', 'reason', 'Fuente de referencia no configurada.'));
      continue;
    end if;
    select * into v_ref from app.fx_latest(v_src.id, v_cutoff);
    if v_ref.value is null or v_ref.observed_at < v_cutoff - make_interval(mins => v_src.stale_after_minutes) then
      v_proposals := v_proposals || jsonb_build_object(v_cur, jsonb_build_object(
        'status', 'unavailable', 'source', v_src.name,
        'reason', case when v_ref.value is null then 'La referencia no tiene datos.'
                       else 'La referencia está desactualizada: no se propone tasa.' end));
      v_alerts := v_alerts || jsonb_build_array(format('Sin tasa propuesta %s: referencia %s no disponible o antigua.', v_cur, v_src.name));
      continue;
    end if;
    v_proposed := round(v_ref.value * (1 - v_margin / 100), 4);
    select coalesce(jsonb_agg(jsonb_build_object('margin_percent', m::numeric,
             'rate', round(v_ref.value * (1 - m::numeric / 100), 4))), '[]'::jsonb)
      into v_scen
      from jsonb_array_elements_text(coalesce(v_cfg -> 'scenarios', '[2,3,5]'::jsonb)) m;
    v_proposals := v_proposals || jsonb_build_object(v_cur, jsonb_build_object(
      'status', 'proposed', 'source', v_src.name, 'reference_value', v_ref.value,
      'reference_observed_at', v_ref.observed_at, 'margin_percent', v_margin, 'rate', v_proposed,
      'active_rate', v_active,
      'vs_active_percent', case when v_active is not null then round((v_proposed / v_active - 1) * 100, 2) end,
      'scenarios', v_scen));
  end loop;

  -- Actividad del día anterior (fecha local)
  select jsonb_build_object(
    'date', p_date - 1,
    'orders_created', (select count(*) from public.remittance_orders o
                        where o.created_at >= v_day_start and o.created_at < v_day_end),
    'payouts_sent', (select count(*) from public.remittance_orders o
                      where o.payout_sent_at >= v_day_start and o.payout_sent_at < v_day_end),
    'by_currency', coalesce((
      select jsonb_agg(jsonb_build_object('currency', t.cur, 'send_volume', t.vol, 'ves_paid', coalesce(t.ves, 0), 'usdt_paid', t.usdt,
                                          'fees', t.fees, 'fx_margin', t.margin) order by t.cur)
        from (select o.source_currency as cur, sum(o.send_amount) as vol, sum(o.receive_amount) filter (where o.payout_currency = 'VES') as ves,
                     coalesce(sum(o.receive_amount) filter (where o.payout_currency = 'USDT'), 0) as usdt,
                     coalesce(sum(c.fee_amount), 0) as fees, coalesce(sum(c.fx_margin_amount), 0) as margin
                from public.remittance_orders o
                left join public.commissions c on c.order_id = o.id
               where o.payout_sent_at >= v_day_start and o.payout_sent_at < v_day_end
               group by o.source_currency) t), '[]'::jsonb),
    'open_orders', (select count(*) from public.remittance_orders o
                     where o.status not in ('completed', 'cancelled', 'refunded', 'payment_expired')))
    into v_activity;

  -- Liquidez VES para pagos
  select jsonb_build_object('available', coalesce(sum(b.available), 0), 'reserved', coalesce(sum(b.reserved), 0),
                            'accounts', count(*))
    into v_liquidity
    from public.bank_account_balances b
   where b.currency = 'VES' and b.is_active;

  return jsonb_build_object(
    'report_date', p_date, 'timezone', 'Europe/Madrid', 'cutoff', v_cutoff, 'generated_at', now(),
    'environment', coalesce((select value #>> '{}' from public.platform_settings where key = 'environment'), 'demo'),
    'sources', v_sources, 'usd_gap', v_gap, 'commercial_rates', v_commercial, 'proposals', v_proposals,
    'activity', v_activity, 'liquidity_ves', v_liquidity, 'alerts', v_alerts);
end $function$;

-- ---------------------------------------------------------------------------
-- 14. Permisos de ejecución
-- ---------------------------------------------------------------------------
revoke all on function public.create_quote(public.source_currency, numeric, text, public.currency_code) from public, anon;
grant execute on function public.create_quote(public.source_currency, numeric, text, public.currency_code) to authenticated, service_role;
revoke all on function public.create_order_from_quote(uuid, uuid, text) from public, anon;
grant execute on function public.create_order_from_quote(uuid, uuid, text) to authenticated, service_role;
revoke all on function public.create_beneficiary(text, text, text, text, text, text, text, text, text, public.ve_account_type, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.create_beneficiary(text, text, text, text, text, text, text, text, text, public.ve_account_type, text, text, text, text, text, text, text, text) to authenticated, service_role;
revoke all on function public.change_beneficiary_account(uuid, text, text, public.ve_account_type, text, text, text, text, boolean, text, text, text, text) from public, anon;
grant execute on function public.change_beneficiary_account(uuid, text, text, public.ve_account_type, text, text, text, text, boolean, text, text, text, text) to authenticated, service_role;
revoke all on function public.admin_create_fee(text, public.source_currency, numeric, numeric, numeric, numeric, numeric, numeric, public.currency_code) from public, anon;
grant execute on function public.admin_create_fee(text, public.source_currency, numeric, numeric, numeric, numeric, numeric, numeric, public.currency_code) to authenticated, service_role;
revoke all on function public.admin_create_rate(public.source_currency, numeric, numeric, text, numeric, uuid, text, public.currency_code) from public, anon;
grant execute on function public.admin_create_rate(public.source_currency, numeric, numeric, text, numeric, uuid, text, public.currency_code) to authenticated, service_role;
revoke all on function public.prepare_card_payment(uuid) from public, anon;
grant execute on function public.prepare_card_payment(uuid) to authenticated, service_role;
revoke all on function public.admin_create_crypto_wallet(text, text, text, numeric) from public, anon;
grant execute on function public.admin_create_crypto_wallet(text, text, text, numeric) to authenticated, service_role;
revoke all on function public.admin_create_card_account(text, public.source_currency, numeric) from public, anon;
grant execute on function public.admin_create_card_account(text, public.source_currency, numeric) to authenticated, service_role;

-- Solo el servidor (clave secreta) puede registrar eventos de Stripe
revoke all on function public.system_register_card_session(uuid, text, numeric, text, timestamptz, boolean, uuid) from public, anon, authenticated;
grant execute on function public.system_register_card_session(uuid, text, numeric, text, timestamptz, boolean, uuid) to service_role;
revoke all on function public.system_card_checkout_completed(text, text, text, numeric, text, text, boolean, numeric, text) from public, anon, authenticated;
grant execute on function public.system_card_checkout_completed(text, text, text, numeric, text, text, boolean, numeric, text) to service_role;
revoke all on function public.system_card_session_closed(text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.system_card_session_closed(text, text, text, boolean) to service_role;
revoke all on function public.system_card_dispute(text, text, numeric, text, text, boolean) from public, anon, authenticated;
grant execute on function public.system_card_dispute(text, text, numeric, text, text, boolean) to service_role;
revoke all on function public.system_card_refunded(text, text, numeric, boolean, boolean) from public, anon, authenticated;
grant execute on function public.system_card_refunded(text, text, numeric, boolean, boolean) to service_role;

revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.staff_can(text), app.is_staff(uuid), app.bank_account_balance(uuid) to authenticated, service_role;

-- 16. Publicaciones públicas: cada tasa indica su moneda de cobro (VES o USDT)
create or replace function public.admin_create_publication(
  p_title text, p_indicator_codes text[], p_include_commercial boolean, p_note text, p_valid_hours integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_indicators jsonb := '[]'::jsonb;
  v_commercial jsonb := '[]'::jsonb;
  v_stale text[] := '{}';
  v_note text := nullif(trim(p_note), '');
  v_title text := trim(coalesce(p_title, ''));
  v_id uuid;
  r record;
begin
  perform app.require_staff('publications.manage');
  if char_length(v_title) < 5 or char_length(v_title) > 120 then
    raise exception 'El título debe tener entre 5 y 120 caracteres.' using errcode = '22023';
  end if;
  if p_valid_hours is null or p_valid_hours not between 1 and 72 then
    raise exception 'La vigencia debe estar entre 1 y 72 horas.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 280 then
    raise exception 'La nota no puede superar 280 caracteres.' using errcode = '22023';
  end if;
  if cardinality(coalesce(p_indicator_codes, '{}')) = 0 and not coalesce(p_include_commercial, false) then
    raise exception 'Selecciona al menos un indicador o las tasas APRADA.' using errcode = 'P0001';
  end if;

  for r in
    select s.code, s.name, s.base_currency, s.quote_currency, s.stale_after_minutes, l.value, l.observed_at
      from public.exchange_sources s
      left join lateral app.fx_latest(s.id, now()) l on true
     where s.code = any (coalesce(p_indicator_codes, '{}')) and s.is_enabled
     order by s.display_order
  loop
    if r.value is null or r.observed_at < now() - make_interval(mins => r.stale_after_minutes) then
      v_stale := v_stale || r.name;
    else
      v_indicators := v_indicators || jsonb_build_array(jsonb_build_object(
        'code', r.code, 'name', r.name, 'base', r.base_currency, 'quote', r.quote_currency,
        'value', r.value, 'observed_at', r.observed_at));
    end if;
  end loop;
  if cardinality(v_stale) > 0 then
    raise exception 'No se publican datos antiguos o inexistentes: %.', array_to_string(v_stale, ', ') using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_indicators) <> cardinality(coalesce(p_indicator_codes, '{}')) then
    raise exception 'Alguna fuente seleccionada no existe o está deshabilitada.' using errcode = 'P0001';
  end if;

  if coalesce(p_include_commercial, false) then
    select coalesce(jsonb_agg(jsonb_build_object('currency', c.source_currency, 'payout', c.payout_currency,
                                                 'rate', c.rate, 'since', c.activated_at)
                                 order by (c.payout_currency <> 'VES'), c.source_currency), '[]'::jsonb)
      into v_commercial
      from public.commercial_rates c where c.status = 'active';
    if jsonb_array_length(v_commercial) = 0 then
      raise exception 'No hay tasas APRADA activas para publicar.' using errcode = 'P0001';
    end if;
  end if;

  insert into public.public_rate_publications (title, content, status, expires_at, created_by)
  values (v_title,
          jsonb_strip_nulls(jsonb_build_object(
            'generated_at', now(),
            'indicators', case when jsonb_array_length(v_indicators) > 0 then v_indicators end,
            'commercial_rates', case when jsonb_array_length(v_commercial) > 0 then v_commercial end,
            'note', v_note,
            'valid_until', now() + make_interval(hours => p_valid_hours))),
          'draft', now() + make_interval(hours => p_valid_hours), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- 17. Las cotizaciones usan permisos por columna (el margen nunca se expone): la moneda de cobro sí es visible
grant select (payout_currency) on public.quotes to authenticated;
