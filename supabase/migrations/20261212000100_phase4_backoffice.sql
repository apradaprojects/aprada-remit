-- =============================================================================
-- APRADA REMIT · Fase 4 · Back Office financiero
-- Reservas de liquidez y asientos contables automáticos por orden, tesorería manual
-- (cuentas, movimientos, compra de liquidez, traspasos, retrocesiones), conciliación,
-- incidencias y métricas. ENTORNO DEMO: los movimientos son registros, no dinero real.
--
-- Modelo contable (partida doble, cuadrada por moneda; sin conversión entre monedas):
--   Fondos del cliente recibidos  : D 1000.cur (banco)        / H 2000.cur (fondos de clientes)
--   Pago en Venezuela realizado   : D 2000.cur send           / H 4000.cur comisión
--                                                              / H 4010.cur margen cambiario
--                                                              / H 1900.cur coste de los VES
--                                   D 1900.VES recibido        / H 1010.VES (banco VES)
--   Compra de liquidez (EUR→VES)  : D 1900.EUR / H 1000.EUR  ·  D 1010.VES / H 1900.VES
--   Reembolso                     : D 2000.cur / H 1000.cur
-- 1900 «Posición cambiaria» enlaza las dos monedas de cada conversión.
-- =============================================================================

insert into public.ledger_accounts (code, name, type, currency, description) values
  ('1900.EUR', 'Posición cambiaria', 'asset', 'EUR', 'Contrapartida en EUR de las conversiones a VES'),
  ('1900.USD', 'Posición cambiaria', 'asset', 'USD', 'Contrapartida en USD de las conversiones a VES'),
  ('1900.VES', 'Posición cambiaria', 'asset', 'VES', 'Contrapartida en VES de las conversiones')
on conflict (code) do nothing;

insert into public.platform_settings (key, value, description) values
  ('reconciliation_tolerance', '{"EUR": 0, "USD": 0, "VES": 0}'::jsonb, 'Diferencia admitida al conciliar un extracto (por moneda)')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Utilidades contables
-- ---------------------------------------------------------------------------
create or replace function app.bank_ledger_code(p_currency public.currency_code)
returns text language sql immutable as $$
  select case p_currency when 'VES' then '1010.VES' else '1000.' || p_currency::text end;
$$;

-- Publica un asiento. p_entries = [{account, side, amount, currency}], importes > 0.
-- Las líneas con importe 0 se omiten. El cuadre lo garantiza la restricción diferida.
create or replace function app.post_ledger(
  p_description text, p_order_id uuid, p_movement_id uuid, p_entries jsonb, p_reversal_of uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_tx uuid;
  e jsonb;
begin
  insert into public.ledger_transactions (description, order_id, movement_id, reversal_of_id, posted_by)
  values (p_description, p_order_id, p_movement_id, p_reversal_of, auth.uid())
  returning id into v_tx;
  for e in select * from jsonb_array_elements(p_entries) loop
    if (e ->> 'amount')::numeric > 0 then
      insert into public.ledger_entries (transaction_id, account_code, side, amount, currency, order_id)
      values (v_tx, e ->> 'account', (e ->> 'side')::public.ledger_side, (e ->> 'amount')::numeric,
              (e ->> 'currency')::public.currency_code, p_order_id);
    elsif (e ->> 'amount')::numeric < 0 then
      raise exception 'Importe contable negativo.' using errcode = 'P0001';
    end if;
  end loop;
  return v_tx;
end $$;

create or replace function app.je(p_account text, p_side text, p_amount numeric, p_currency public.currency_code)
returns jsonb language sql immutable as $$
  select jsonb_build_object('account', p_account, 'side', p_side, 'amount', round(p_amount, 2), 'currency', p_currency);
$$;

-- Asiento de saldo inicial de una cuenta de tesorería
create or replace function app.post_opening_balance(p_account_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_a public.bank_accounts;
begin
  select * into v_a from public.bank_accounts where id = p_account_id;
  if v_a.opening_balance > 0 and not exists (
       select 1 from public.ledger_transactions t
        where t.movement_id is null and t.order_id is null
          and t.description = 'Saldo inicial · ' || v_a.name || ' [' || left(v_a.id::text, 8) || ']') then
    perform app.post_ledger('Saldo inicial · ' || v_a.name || ' [' || left(v_a.id::text, 8) || ']', null, null, jsonb_build_array(
      app.je(app.bank_ledger_code(v_a.currency), 'debit', v_a.opening_balance, v_a.currency),
      app.je('3000.' || v_a.currency::text, 'credit', v_a.opening_balance, v_a.currency)));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Efectos financieros automáticos de cada cambio de estado de una orden
-- (un solo punto, se apliquen desde la RPC que sea: admin, pago, sistema)
-- ---------------------------------------------------------------------------
create or replace function app.order_financials()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_in   public.treasury_movements;
  v_res  public.liquidity_reservations;
  v_acc  record;
  v_mov  uuid;
  v_q    public.quotes;
  v_margin numeric;
  v_cost   numeric;
  v_cur  public.currency_code := new.source_currency::text::public.currency_code;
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
  end if;

  -- 2) Pago aprobado: reservar los VES comprometidos en la cuenta de pagos con más disponible
  if new.status = 'pending_payout' and v_res.id is null then
    select b.id, x.available into v_acc
      from public.bank_accounts b
      cross join lateral app.bank_account_balance(b.id) x
     where b.currency = 'VES' and b.purpose = 'payout' and b.is_active
     order by x.available desc
     limit 1;
    if v_acc.id is null or v_acc.available < new.receive_amount_ves then
      raise exception 'Liquidez VES insuficiente para aprobar el pago: necesario % VES, disponible % VES. Registra una compra de liquidez.',
        new.receive_amount_ves, coalesce(v_acc.available, 0) using errcode = 'P0001';
    end if;
    -- El trigger de reservas vuelve a comprobar el disponible con la cuenta bloqueada
    insert into public.liquidity_reservations (bank_account_id, order_id, amount, created_by)
    values (v_acc.id, new.id, new.receive_amount_ves, auth.uid());
  end if;

  -- 3) Pago en Venezuela realizado: salida de VES (consume la reserva) y reconocimiento de ingresos
  if new.status = 'payout_sent' then
    if exists (select 1 from public.treasury_movements where order_id = new.id and kind = 'payout_out') then
      return null;
    end if;
    insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, order_id,
                                           reservation_id, description, occurred_at, recorded_by)
    values (coalesce(v_res.bank_account_id,
                     (select b.id from public.bank_accounts b where b.currency = 'VES' and b.purpose = 'payout'
                       and b.is_active order by b.created_at limit 1)),
            'out', 'payout_out', new.receive_amount_ves, 'VES', new.id, v_res.id,
            'Pago al beneficiario · ' || new.reference, coalesce(new.payout_sent_at, now()), auth.uid())
    returning id into v_mov;
    if v_res.id is not null then
      update public.liquidity_reservations set status = 'consumed', consumed_at = now(), consumed_movement_id = v_mov
       where id = v_res.id;
    end if;

    select * into v_q from public.quotes where id = new.quote_id;
    v_margin := case when coalesce(v_q.reference_rate, 0) > 0
                     then round(new.net_amount - new.receive_amount_ves / v_q.reference_rate, 2) else 0 end;
    v_cost := new.net_amount - v_margin;
    perform app.post_ledger('Pago en Venezuela · ' || new.reference, new.id, v_mov, jsonb_build_array(
      app.je('2000.' || v_cur::text, 'debit', new.send_amount, v_cur),
      app.je('4000.' || v_cur::text, 'credit', new.fee_amount, v_cur),
      app.je('4010.' || v_cur::text, case when v_margin >= 0 then 'credit' else 'debit' end, abs(v_margin), v_cur),
      app.je('1900.' || v_cur::text, 'credit', v_cost, v_cur),
      app.je('1900.VES', 'debit', new.receive_amount_ves, 'VES'),
      app.je('1010.VES', 'credit', new.receive_amount_ves, 'VES')));
    insert into public.commissions (order_id, currency, fee_amount, fx_margin_amount)
    values (new.id, new.source_currency, new.fee_amount, v_margin)
    on conflict (order_id) do nothing;
  end if;

  -- 4) Sin pago en Venezuela: se liberan los VES reservados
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

create trigger remittance_orders_zz_financials
  after update of status on public.remittance_orders
  for each row execute function app.order_financials();

-- ---------------------------------------------------------------------------
-- Tesorería manual (treasury.manage + MFA)
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_bank_account(
  p_name text, p_bank_name text, p_country text, p_currency public.currency_code, p_purpose text,
  p_holder_name text, p_account_masked text, p_opening_balance numeric,
  p_show_in_instructions boolean default false, p_public_details jsonb default '{}'::jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app.require_staff('treasury.manage');
  if coalesce(char_length(trim(p_name)), 0) < 3 or coalesce(char_length(trim(p_bank_name)), 0) < 2 then
    raise exception 'Indica nombre de la cuenta y banco.' using errcode = 'P0001';
  end if;
  if p_opening_balance is null or p_opening_balance < 0 or scale(p_opening_balance) > 2 then
    raise exception 'Saldo inicial no válido.' using errcode = '22023';
  end if;
  if p_show_in_instructions and p_purpose <> 'collection' then
    raise exception 'Solo una cuenta de cobro puede mostrarse en las instrucciones de pago.' using errcode = 'P0001';
  end if;
  if p_purpose = 'payout' and p_currency <> 'VES' then
    raise exception 'Las cuentas de pago a beneficiarios son en VES.' using errcode = 'P0001';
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

create or replace function public.admin_set_bank_account_active(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('treasury.manage');
  if not p_active and exists (select 1 from public.liquidity_reservations where bank_account_id = p_id and status = 'active') then
    raise exception 'La cuenta tiene VES reservados para pagos pendientes.' using errcode = 'P0001';
  end if;
  update public.bank_accounts set is_active = p_active where id = p_id;
  if not found then
    raise exception 'Cuenta inexistente.' using errcode = 'P0001';
  end if;
end $$;

-- Gastos bancarios y ajustes (una sola cuenta)
create or replace function public.admin_record_movement(
  p_account_id uuid, p_direction public.movement_direction, p_kind public.movement_kind, p_amount numeric,
  p_description text, p_external_reference text default null, p_occurred_at timestamptz default null,
  p_order_id uuid default null, p_override_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_a public.bank_accounts;
  v_id uuid;
  v_bank text;
  v_cur public.currency_code;
begin
  perform app.require_staff('treasury.manage');
  if p_kind not in ('bank_fee', 'adjustment') then
    raise exception 'Este tipo de movimiento se registra desde su propio formulario.' using errcode = 'P0001';
  end if;
  if p_kind = 'adjustment' then
    perform app.require_staff('ledger.adjust');
  end if;
  if p_kind = 'bank_fee' and p_direction <> 'out' then
    raise exception 'Un gasto bancario es una salida.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or scale(p_amount) > 2 then
    raise exception 'Importe no válido.' using errcode = '22023';
  end if;
  if coalesce(char_length(trim(p_description)), 0) < 5 then
    raise exception 'Describe el movimiento (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  if p_occurred_at is not null and p_occurred_at > now() + interval '5 minutes' then
    raise exception 'La fecha no puede ser futura.' using errcode = 'P0001';
  end if;
  select * into v_a from public.bank_accounts where id = p_account_id;
  if not found then
    raise exception 'Cuenta inexistente.' using errcode = 'P0001';
  end if;
  v_cur := v_a.currency;
  v_bank := app.bank_ledger_code(v_cur);
  if p_order_id is not null and not exists (select 1 from public.remittance_orders where id = p_order_id) then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;

  insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, order_id, description,
                                         external_reference, occurred_at, negative_override_by, negative_override_note,
                                         recorded_by)
  values (v_a.id, p_direction, p_kind, p_amount, v_cur, p_order_id, trim(p_description),
          nullif(trim(p_external_reference), ''), coalesce(p_occurred_at, now()),
          case when nullif(trim(p_override_note), '') is not null then auth.uid() end,
          nullif(trim(p_override_note), ''), auth.uid())
  returning id into v_id;

  perform app.post_ledger(
    case p_kind when 'bank_fee' then 'Gasto bancario' else 'Ajuste de tesorería' end || ' · ' || trim(p_description),
    p_order_id, v_id,
    case
      when p_kind = 'bank_fee' then jsonb_build_array(
        app.je('5000.' || v_cur::text, 'debit', p_amount, v_cur), app.je(v_bank, 'credit', p_amount, v_cur))
      when p_direction = 'in' then jsonb_build_array(
        app.je(v_bank, 'debit', p_amount, v_cur), app.je('3000.' || v_cur::text, 'credit', p_amount, v_cur))
      else jsonb_build_array(
        app.je('3000.' || v_cur::text, 'debit', p_amount, v_cur), app.je(v_bank, 'credit', p_amount, v_cur))
    end);
  return v_id;
end $$;

-- Compra de liquidez VES con EUR/USD: dos movimientos enlazados y asiento en ambas monedas
create or replace function public.admin_record_liquidity_purchase(
  p_from_account uuid, p_amount_out numeric, p_to_account uuid, p_amount_in numeric,
  p_description text, p_external_reference text default null, p_occurred_at timestamptz default null
) returns uuid language plpgsql security definer set search_path = '' as $$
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
  if v_from.currency = 'VES' or v_to.currency <> 'VES' then
    raise exception 'La compra de liquidez va de una cuenta EUR/USD a una cuenta VES.' using errcode = 'P0001';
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
  values (v_to.id, 'in', 'liquidity_purchase', p_amount_in, 'VES', v_desc,
          nullif(trim(p_external_reference), ''), v_when, auth.uid())
  returning id into v_in;
  perform app.post_ledger('Compra de liquidez · ' || v_desc || ' · tasa ' || round(p_amount_in / p_amount_out, 4),
    null, v_out, jsonb_build_array(
      app.je('1900.' || v_from.currency::text, 'debit', p_amount_out, v_from.currency),
      app.je(app.bank_ledger_code(v_from.currency), 'credit', p_amount_out, v_from.currency),
      app.je('1010.VES', 'debit', p_amount_in, 'VES'),
      app.je('1900.VES', 'credit', p_amount_in, 'VES')));
  return v_in;
end $$;

-- Traspaso entre cuentas propias de la misma moneda
create or replace function public.admin_record_transfer(
  p_from_account uuid, p_to_account uuid, p_amount numeric, p_description text,
  p_external_reference text default null, p_occurred_at timestamptz default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_from public.bank_accounts;
  v_to public.bank_accounts;
  v_out uuid;
  v_when timestamptz := coalesce(p_occurred_at, now());
begin
  perform app.require_staff('treasury.manage');
  select * into v_from from public.bank_accounts where id = p_from_account;
  select * into v_to from public.bank_accounts where id = p_to_account;
  if v_from.id is null or v_to.id is null or v_from.id = v_to.id then
    raise exception 'Elige dos cuentas distintas.' using errcode = 'P0001';
  end if;
  if v_from.currency <> v_to.currency then
    raise exception 'Un traspaso es entre cuentas de la misma moneda. Para cambiar de moneda registra una compra de liquidez.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or scale(p_amount) > 2 then
    raise exception 'Importe no válido.' using errcode = '22023';
  end if;
  if v_when > now() + interval '5 minutes' then
    raise exception 'La fecha no puede ser futura.' using errcode = 'P0001';
  end if;
  insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, description,
                                         external_reference, occurred_at, recorded_by)
  values (v_from.id, 'out', 'internal_transfer', p_amount, v_from.currency,
          coalesce(nullif(trim(p_description), ''), 'Traspaso') || ' → ' || v_to.name,
          nullif(trim(p_external_reference), ''), v_when, auth.uid())
  returning id into v_out;
  insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, description,
                                         external_reference, occurred_at, recorded_by)
  values (v_to.id, 'in', 'internal_transfer', p_amount, v_to.currency,
          coalesce(nullif(trim(p_description), ''), 'Traspaso') || ' ← ' || v_from.name,
          nullif(trim(p_external_reference), ''), v_when, auth.uid());
  -- Mismo código contable de bancos: el asiento documenta el traspaso (debe = haber)
  perform app.post_ledger('Traspaso ' || v_from.name || ' → ' || v_to.name, null, v_out, jsonb_build_array(
    app.je(app.bank_ledger_code(v_to.currency), 'debit', p_amount, v_to.currency),
    app.je(app.bank_ledger_code(v_from.currency), 'credit', p_amount, v_from.currency)));
  return v_out;
end $$;

-- Retrocesión de un gasto o ajuste manual erróneo (nunca se borra nada)
create or replace function public.admin_reverse_movement(p_movement_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_m public.treasury_movements;
  v_tx public.ledger_transactions;
  v_id uuid;
  v_entries jsonb;
begin
  perform app.require_staff('treasury.manage');
  perform app.require_staff('ledger.adjust');
  if coalesce(char_length(trim(p_reason)), 0) < 5 then
    raise exception 'Indica el motivo (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  select * into v_m from public.treasury_movements where id = p_movement_id;
  if not found then
    raise exception 'Movimiento inexistente.' using errcode = 'P0001';
  end if;
  if v_m.kind not in ('bank_fee', 'adjustment') then
    raise exception 'Solo se retroceden gastos y ajustes manuales. Los movimientos de órdenes se corrigen con su flujo (reembolso, revisión).'
      using errcode = 'P0001';
  end if;
  if exists (select 1 from public.treasury_movements where reversal_of_id = v_m.id) then
    raise exception 'Este movimiento ya fue retrocedido.' using errcode = 'P0001';
  end if;
  insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, order_id, reversal_of_id,
                                         description, recorded_by)
  values (v_m.bank_account_id, case v_m.direction when 'in' then 'out'::public.movement_direction else 'in' end,
          'reversal', v_m.amount, v_m.currency, v_m.order_id, v_m.id,
          'Retrocesión: ' || trim(p_reason), auth.uid())
  returning id into v_id;
  select * into v_tx from public.ledger_transactions where movement_id = v_m.id;
  select jsonb_agg(app.je(e.account_code, case e.side when 'debit' then 'credit' else 'debit' end, e.amount, e.currency))
    into v_entries from public.ledger_entries e where e.transaction_id = v_tx.id;
  perform app.post_ledger('Retrocesión de ' || v_tx.reference || ' · ' || trim(p_reason), v_m.order_id, v_id,
                          v_entries, v_tx.id);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Conciliación bancaria (extracto vs. saldo calculado) y cuadre tesorería ↔ contabilidad
-- ---------------------------------------------------------------------------
create table public.bank_reconciliations (
  id                 uuid primary key default gen_random_uuid(),
  bank_account_id    uuid not null references public.bank_accounts (id),
  statement_date     date not null,
  statement_balance  numeric(20, 2) not null,
  computed_balance   numeric(20, 2) not null,
  difference         numeric(20, 2) not null,
  status             text not null check (status in ('matched', 'mismatch')),
  note               text,
  recorded_by        uuid references public.users (id),
  created_at         timestamptz not null default now()
);
create index bank_reconciliations_account_idx on public.bank_reconciliations (bank_account_id, statement_date desc);
create trigger bank_reconciliations_immutable before update or delete on public.bank_reconciliations
  for each row execute function app.forbid_mutation();
alter table public.bank_reconciliations enable row level security;
alter table public.bank_reconciliations force row level security;
create policy bank_reconciliations_read on public.bank_reconciliations
  for select to authenticated using (app.staff_can('treasury.read'));
grant select on public.bank_reconciliations to authenticated;

-- Saldo de una cuenta al cierre de un día (hora de Madrid)
create or replace function app.bank_balance_at(p_account uuid, p_date date)
returns numeric language sql stable security definer set search_path = '' as $$
  select a.opening_balance + coalesce((
    select sum(case when m.direction = 'in' then m.amount else -m.amount end)
      from public.treasury_movements m
     where m.bank_account_id = a.id
       and m.occurred_at < ((p_date + 1)::timestamp at time zone 'Europe/Madrid')), 0)
  from public.bank_accounts a where a.id = p_account;
$$;

create or replace function public.admin_record_reconciliation(
  p_account_id uuid, p_statement_date date, p_statement_balance numeric, p_note text default null
) returns public.bank_reconciliations language plpgsql security definer set search_path = '' as $$
declare
  v_a public.bank_accounts;
  v_computed numeric;
  v_tol numeric;
  v_row public.bank_reconciliations;
begin
  perform app.require_staff('treasury.manage');
  select * into v_a from public.bank_accounts where id = p_account_id;
  if not found then
    raise exception 'Cuenta inexistente.' using errcode = 'P0001';
  end if;
  if p_statement_date is null or p_statement_date > (now() at time zone 'Europe/Madrid')::date then
    raise exception 'Fecha de extracto no válida.' using errcode = 'P0001';
  end if;
  if p_statement_balance is null or scale(p_statement_balance) > 2 then
    raise exception 'Saldo de extracto no válido.' using errcode = '22023';
  end if;
  v_computed := app.bank_balance_at(v_a.id, p_statement_date);
  v_tol := coalesce((select (value ->> v_a.currency::text)::numeric from public.platform_settings
                      where key = 'reconciliation_tolerance'), 0);
  insert into public.bank_reconciliations (bank_account_id, statement_date, statement_balance, computed_balance,
                                           difference, status, note, recorded_by)
  values (v_a.id, p_statement_date, p_statement_balance, v_computed, p_statement_balance - v_computed,
          case when abs(p_statement_balance - v_computed) <= v_tol then 'matched' else 'mismatch' end,
          nullif(trim(p_note), ''), auth.uid())
  returning * into v_row;
  perform app.log_event('treasury.reconciliation', 'bank_accounts', v_a.id::text,
    jsonb_build_object('date', p_statement_date, 'difference', v_row.difference, 'status', v_row.status));
  return v_row;
end $$;

-- Cuadre: saldo de tesorería (suma de cuentas) = saldo contable de bancos, por moneda
create or replace function public.admin_ledger_check()
returns table (currency public.currency_code, treasury_balance numeric, ledger_balance numeric, difference numeric)
language plpgsql stable security definer set search_path = '' as $$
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
     where e.account_code in ('1000.EUR', '1000.USD', '1010.VES')
     group by e.currency
  ), c as (select unnest(array['EUR', 'USD', 'VES']::public.currency_code[]) as currency)
  select c.currency, coalesce(t.bal, 0), coalesce(l.bal, 0), coalesce(t.bal, 0) - coalesce(l.bal, 0)
    from c left join t on t.currency = c.currency left join l on l.currency = c.currency
   order by c.currency;
end $$;

-- Balance de sumas y saldos (respeta RLS de ledger_entries: ledger.read)
create view public.ledger_account_balances with (security_invoker = true) as
select a.code, a.name, a.type, a.currency,
       coalesce(sum(e.amount) filter (where e.side = 'debit'), 0)  as total_debit,
       coalesce(sum(e.amount) filter (where e.side = 'credit'), 0) as total_credit,
       case when a.type in ('asset', 'expense')
            then coalesce(sum(case when e.side = 'debit' then e.amount else -e.amount end), 0)
            else coalesce(sum(case when e.side = 'credit' then e.amount else -e.amount end), 0) end as balance
  from public.ledger_accounts a
  left join public.ledger_entries e on e.account_code = a.code
 group by a.code, a.name, a.type, a.currency;
grant select on public.ledger_account_balances to authenticated;

-- Rentabilidad por operación: comisión + margen − gastos bancarios imputados (moneda de origen)
create view public.order_profitability with (security_invoker = true) as
select o.id as order_id, o.reference, o.source_currency, o.send_amount, o.receive_amount_ves, o.status,
       o.created_at, c.recognized_at,
       coalesce(c.fee_amount, 0) as fee_amount,
       coalesce(c.fx_margin_amount, 0) as fx_margin_amount,
       coalesce((select sum(case when m.direction = 'out' then m.amount else -m.amount end)
                   from public.treasury_movements m
                  where m.order_id = o.id and (m.kind = 'bank_fee'
                        or (m.kind = 'reversal' and m.reversal_of_id in (select id from public.treasury_movements
                                                                          where kind = 'bank_fee')))
                    and m.currency::text = o.source_currency::text), 0) as bank_costs,
       coalesce(c.fee_amount, 0) + coalesce(c.fx_margin_amount, 0)
         - coalesce((select sum(case when m.direction = 'out' then m.amount else -m.amount end)
                       from public.treasury_movements m
                      where m.order_id = o.id and (m.kind = 'bank_fee'
                            or (m.kind = 'reversal' and m.reversal_of_id in (select id from public.treasury_movements
                                                                              where kind = 'bank_fee')))
                        and m.currency::text = o.source_currency::text), 0) as net_profit
  from public.remittance_orders o
  join public.commissions c on c.order_id = o.id;
grant select on public.order_profitability to authenticated;

-- ---------------------------------------------------------------------------
-- Incidencias
-- ---------------------------------------------------------------------------
create table public.incident_events (
  id          bigint generated always as identity primary key,
  incident_id uuid not null references public.incidents (id),
  kind        text not null check (kind in ('opened', 'note', 'status', 'assigned')),
  body        text,
  from_status public.incident_status,
  to_status   public.incident_status,
  created_by  uuid references public.users (id),
  created_at  timestamptz not null default now()
);
create index incident_events_incident_idx on public.incident_events (incident_id, created_at);
create trigger incident_events_immutable before update or delete on public.incident_events
  for each row execute function app.forbid_mutation();
create trigger incidents_no_delete before delete on public.incidents
  for each row execute function app.forbid_mutation();
alter table public.incident_events enable row level security;
alter table public.incident_events force row level security;
create policy incident_events_read on public.incident_events
  for select to authenticated using (app.staff_can('incidents.read'));
grant select on public.incident_events to authenticated;

create or replace function public.admin_open_incident(
  p_order_id uuid, p_severity public.incident_severity, p_category text, p_title text, p_description text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_user uuid;
begin
  perform app.require_staff('incidents.manage');
  if coalesce(char_length(trim(p_title)), 0) < 5 or coalesce(char_length(trim(p_description)), 0) < 10 then
    raise exception 'Indica un título (mín. 5) y una descripción (mín. 10 caracteres).' using errcode = 'P0001';
  end if;
  if p_order_id is not null then
    select user_id into v_user from public.remittance_orders where id = p_order_id;
    if not found then
      raise exception 'Operación inexistente.' using errcode = 'P0001';
    end if;
  end if;
  insert into public.incidents (order_id, user_id, severity, category, title, description, opened_by, assigned_to)
  values (p_order_id, v_user, p_severity, p_category, trim(p_title), trim(p_description), auth.uid(), auth.uid())
  returning id into v_id;
  insert into public.incident_events (incident_id, kind, body, to_status, created_by)
  values (v_id, 'opened', trim(p_description), 'open', auth.uid());
  return v_id;
end $$;

create or replace function public.admin_update_incident(
  p_id uuid, p_status public.incident_status, p_note text, p_assign_to uuid default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_i public.incidents;
  v_note text := nullif(trim(p_note), '');
begin
  perform app.require_staff('incidents.manage');
  select * into v_i from public.incidents where id = p_id for update;
  if not found then
    raise exception 'Incidencia inexistente.' using errcode = 'P0001';
  end if;
  if v_i.status = 'closed' then
    raise exception 'La incidencia está cerrada.' using errcode = 'P0001';
  end if;
  if p_status = 'closed' and v_i.status <> 'resolved' then
    raise exception 'Solo se cierra una incidencia resuelta.' using errcode = 'P0001';
  end if;
  if p_status = 'resolved' and coalesce(char_length(v_note), 0) < 10 then
    raise exception 'Describe la resolución (mínimo 10 caracteres).' using errcode = 'P0001';
  end if;
  if p_status = v_i.status and v_note is null and p_assign_to is null then
    raise exception 'No hay cambios que registrar.' using errcode = 'P0001';
  end if;
  if p_assign_to is not null and not app.is_staff(p_assign_to) then
    raise exception 'Solo se asigna a personal del equipo.' using errcode = 'P0001';
  end if;

  update public.incidents set
    status      = p_status,
    assigned_to = coalesce(p_assign_to, assigned_to),
    resolution  = case when p_status = 'resolved' then v_note else resolution end,
    resolved_by = case when p_status = 'resolved' then auth.uid() else resolved_by end,
    resolved_at = case when p_status = 'resolved' then now() else resolved_at end
  where id = v_i.id;
  if p_status <> v_i.status then
    insert into public.incident_events (incident_id, kind, body, from_status, to_status, created_by)
    values (v_i.id, 'status', v_note, v_i.status, p_status, auth.uid());
  elsif v_note is not null then
    insert into public.incident_events (incident_id, kind, body, created_by) values (v_i.id, 'note', v_note, auth.uid());
  end if;
  if p_assign_to is not null and p_assign_to is distinct from v_i.assigned_to then
    insert into public.incident_events (incident_id, kind, body, created_by)
    values (v_i.id, 'assigned', (select email from public.users where id = p_assign_to), auth.uid());
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Métricas del panel: series por día / semana / mes (hora de Madrid)
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard_series(p_bucket text, p_periods integer)
returns table (
  bucket date, orders integer, completed integer,
  volume_eur numeric, volume_usd numeric, volume_ves numeric,
  fee_eur numeric, fee_usd numeric, margin_eur numeric, margin_usd numeric
) language plpgsql stable security definer set search_path = '' as $$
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
         (select coalesce(sum(receive_amount_ves), 0) from o where o.b = bk.b),
         (select coalesce(sum(fee_amount), 0) from c where c.b = bk.b and c.currency = 'EUR'),
         (select coalesce(sum(fee_amount), 0) from c where c.b = bk.b and c.currency = 'USD'),
         (select coalesce(sum(fx_margin_amount), 0) from c where c.b = bk.b and c.currency = 'EUR'),
         (select coalesce(sum(fx_margin_amount), 0) from c where c.b = bk.b and c.currency = 'USD')
    from buckets bk order by bk.b;
end $$;

-- ---------------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.admin_create_bank_account(text, text, text, public.currency_code, text, text, text, numeric, boolean, jsonb)',
    'public.admin_set_bank_account_active(uuid, boolean)',
    'public.admin_record_movement(uuid, public.movement_direction, public.movement_kind, numeric, text, text, timestamptz, uuid, text)',
    'public.admin_record_liquidity_purchase(uuid, numeric, uuid, numeric, text, text, timestamptz)',
    'public.admin_record_transfer(uuid, uuid, numeric, text, text, timestamptz)',
    'public.admin_reverse_movement(uuid, text)',
    'public.admin_record_reconciliation(uuid, date, numeric, text)',
    'public.admin_ledger_check()',
    'public.admin_open_incident(uuid, public.incident_severity, text, text, text)',
    'public.admin_update_incident(uuid, public.incident_status, text, uuid)',
    'public.admin_dashboard_series(text, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function app.post_ledger(text, uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function app.post_opening_balance(uuid) from public, anon, authenticated;
revoke all on function app.order_financials() from public, anon, authenticated;
