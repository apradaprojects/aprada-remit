-- =============================================================================
-- APRADA REMIT · 0006 · Tesorería, reservas de liquidez y libro mayor inmutable
-- Versión 1: registro y conciliación supervisada (sin conexión bancaria automática).
-- =============================================================================

create table public.bank_accounts (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  bank_name          text not null,
  country            char(2) not null check (country ~ '^[A-Z]{2}$'),
  currency           public.currency_code not null,
  purpose            text not null check (purpose in ('collection', 'payout', 'liquidity', 'operating')),
  holder_name        text,
  account_masked     text,                 -- p. ej. ES12 **** 3456 (lo que se puede mostrar)
  account_number_enc text,                 -- dato completo cifrado (capa app)
  show_in_payment_instructions boolean not null default false,
  opening_balance    numeric(20, 2) not null default 0 check (opening_balance >= 0),
  allow_negative     boolean not null default false,
  is_active          boolean not null default true,
  created_by         uuid references public.users (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (not show_in_payment_instructions or purpose = 'collection')
);
create trigger bank_accounts_touch before update on public.bank_accounts
  for each row execute function app.touch_updated_at();
create trigger bank_accounts_no_delete before delete on public.bank_accounts
  for each row execute function app.forbid_mutation();

-- El saldo inicial no se toca una vez creado: se corrige con movimientos de ajuste
create or replace function app.guard_bank_account_update()
returns trigger language plpgsql as $$
begin
  if (new.currency, new.opening_balance) is distinct from (old.currency, old.opening_balance) then
    raise exception 'La moneda y el saldo inicial de una cuenta no se modifican: registre un ajuste.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger bank_accounts_guard before update on public.bank_accounts
  for each row execute function app.guard_bank_account_update();

alter table public.payout_proofs
  add constraint payout_proofs_bank_account_fk
  foreign key (paid_from_bank_account_id) references public.bank_accounts (id);

-- Reservas de bolívares comprometidos por orden
create table public.liquidity_reservations (
  id              uuid primary key default gen_random_uuid(),
  bank_account_id uuid not null references public.bank_accounts (id),
  order_id        uuid not null references public.remittance_orders (id),
  amount          numeric(20, 2) not null check (amount > 0),
  status          public.reservation_status not null default 'active',
  created_by      uuid references public.users (id),
  created_at      timestamptz not null default now(),
  consumed_at     timestamptz,
  consumed_movement_id uuid,
  released_at     timestamptz,
  released_by     uuid references public.users (id),
  release_reason  text,
  check (status <> 'consumed' or (consumed_at is not null and consumed_movement_id is not null)),
  check (status <> 'released' or (released_at is not null and release_reason is not null))
);
create unique index liquidity_reservations_one_active_per_order
  on public.liquidity_reservations (order_id) where status = 'active';
create index liquidity_reservations_account_idx
  on public.liquidity_reservations (bank_account_id) where status = 'active';

-- Movimientos de tesorería: inmutables; las correcciones son movimientos 'reversal'/'adjustment'
create table public.treasury_movements (
  id                     uuid primary key default gen_random_uuid(),
  bank_account_id        uuid not null references public.bank_accounts (id),
  direction              public.movement_direction not null,
  kind                   public.movement_kind not null,
  amount                 numeric(20, 2) not null check (amount > 0),
  currency               public.currency_code not null,
  order_id               uuid references public.remittance_orders (id),
  reservation_id         uuid references public.liquidity_reservations (id),
  reversal_of_id         uuid references public.treasury_movements (id),
  description            text not null,
  external_reference     text,
  occurred_at            timestamptz not null default now(),
  negative_override_by   uuid references public.users (id),  -- autorización especial
  negative_override_note text,
  recorded_by            uuid references public.users (id),
  created_at             timestamptz not null default now(),
  check (kind <> 'reversal' or reversal_of_id is not null),
  check (kind not in ('client_funds_in', 'payout_out', 'refund_out') or order_id is not null),
  check (negative_override_by is null or negative_override_note is not null)
);
create index treasury_movements_account_idx on public.treasury_movements (bank_account_id, occurred_at desc);
create index treasury_movements_order_idx on public.treasury_movements (order_id) where order_id is not null;
create unique index treasury_movements_one_reversal on public.treasury_movements (reversal_of_id)
  where reversal_of_id is not null;
create trigger treasury_movements_immutable before update or delete on public.treasury_movements
  for each row execute function app.forbid_mutation();

alter table public.liquidity_reservations
  add constraint liquidity_reservations_movement_fk
  foreign key (consumed_movement_id) references public.treasury_movements (id);

-- Saldos calculados (nunca almacenados): actual, reservado y disponible
create or replace function app.bank_account_balance(p_account uuid)
returns table (current_balance numeric, reserved numeric, available numeric)
language sql stable security definer set search_path = '' as $$
  with acc as (select opening_balance from public.bank_accounts where id = p_account),
  mov as (
    select coalesce(sum(case when direction = 'in' then amount else -amount end), 0) as net
    from public.treasury_movements where bank_account_id = p_account
  ),
  res as (
    select coalesce(sum(amount), 0) as reserved
    from public.liquidity_reservations where bank_account_id = p_account and status = 'active'
  )
  select acc.opening_balance + mov.net, res.reserved, acc.opening_balance + mov.net - res.reserved
  from acc, mov, res;
$$;

create view public.bank_account_balances with (security_invoker = true) as
select a.id as bank_account_id, a.name, a.bank_name, a.country, a.currency, a.purpose, a.is_active,
       a.opening_balance,
       coalesce(sum(case when m.direction = 'in' then m.amount end), 0) as total_in,
       coalesce(sum(case when m.direction = 'out' then m.amount end), 0) as total_out,
       b.current_balance, b.reserved, b.available
from public.bank_accounts a
left join public.treasury_movements m on m.bank_account_id = a.id
cross join lateral app.bank_account_balance(a.id) b
group by a.id, b.current_balance, b.reserved, b.available;

-- Validación concurrente de movimientos: moneda coherente y sin saldos negativos no autorizados
create or replace function app.guard_treasury_movement()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_account public.bank_accounts%rowtype;
  v_balance record;
begin
  -- Bloqueo de la cuenta: serializa movimientos y reservas concurrentes sobre la misma cuenta
  select * into v_account from public.bank_accounts where id = new.bank_account_id for update;
  if not found then
    raise exception 'Cuenta de tesorería inexistente.' using errcode = 'P0001';
  end if;
  if new.currency <> v_account.currency then
    raise exception 'La moneda del movimiento (%) no coincide con la de la cuenta (%).',
      new.currency, v_account.currency using errcode = 'P0001';
  end if;

  if new.direction = 'out' then
    select * into v_balance from app.bank_account_balance(new.bank_account_id);
    -- Una salida que consume su propia reserva no debe contarla dos veces
    if new.reservation_id is not null then
      v_balance.available := v_balance.available + coalesce(
        (select amount from public.liquidity_reservations
          where id = new.reservation_id and status = 'active'), 0);
    end if;
    if v_balance.available - new.amount < 0 and not v_account.allow_negative then
      if new.negative_override_by is null
         or not app.has_permission('treasury.override_negative', new.negative_override_by) then
        raise exception 'Saldo insuficiente en %: disponible %, salida %.',
          v_account.name, v_balance.available, new.amount using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger treasury_movements_guard before insert on public.treasury_movements
  for each row execute function app.guard_treasury_movement();

-- Reservas: no se puede reservar más de lo disponible; importe inmutable; transiciones controladas
create or replace function app.guard_liquidity_reservation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_account public.bank_accounts%rowtype;
  v_available numeric;
begin
  if tg_op = 'INSERT' then
    select * into v_account from public.bank_accounts where id = new.bank_account_id for update;
    if v_account.currency <> 'VES' then
      raise exception 'Las reservas de liquidez se hacen sobre cuentas en VES.' using errcode = 'P0001';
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
create trigger liquidity_reservations_guard before insert or update on public.liquidity_reservations
  for each row execute function app.guard_liquidity_reservation();
create trigger liquidity_reservations_no_delete before delete on public.liquidity_reservations
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Libro mayor de partida doble
-- ---------------------------------------------------------------------------
create table public.ledger_accounts (
  code        text primary key check (code ~ '^[0-9]{4}(\.[A-Z]{3,4})?$'),
  name        text not null,
  type        text not null check (type in ('asset', 'liability', 'equity', 'income', 'expense')),
  currency    public.currency_code not null,
  description text
);

create table public.ledger_transactions (
  id             uuid primary key default gen_random_uuid(),
  reference      text not null unique default app.generate_reference('LT'),
  description    text not null,
  order_id       uuid references public.remittance_orders (id),
  movement_id    uuid references public.treasury_movements (id),
  reversal_of_id uuid unique references public.ledger_transactions (id),
  posted_at      timestamptz not null default now(),
  posted_by      uuid references public.users (id)
);
create index ledger_transactions_order_idx on public.ledger_transactions (order_id);
create trigger ledger_transactions_immutable before update or delete on public.ledger_transactions
  for each row execute function app.forbid_mutation();

create table public.ledger_entries (
  id             bigint generated always as identity primary key,
  transaction_id uuid not null references public.ledger_transactions (id),
  account_code   text not null references public.ledger_accounts (code),
  side           public.ledger_side not null,
  amount         numeric(20, 2) not null check (amount > 0),
  currency       public.currency_code not null,
  order_id       uuid references public.remittance_orders (id),
  created_at     timestamptz not null default now()
);
create index ledger_entries_tx_idx on public.ledger_entries (transaction_id);
create index ledger_entries_account_idx on public.ledger_entries (account_code, created_at);
create trigger ledger_entries_immutable before update or delete on public.ledger_entries
  for each row execute function app.forbid_mutation();

-- Partida doble: al cerrar la transacción, debe = haber por moneda (restricción diferida)
create or replace function app.assert_ledger_balanced()
returns trigger language plpgsql as $$
declare
  v_unbalanced record;
begin
  select currency, sum(case when side = 'debit' then amount else -amount end) as diff
    into v_unbalanced
  from public.ledger_entries
  where transaction_id = new.transaction_id
  group by currency
  having sum(case when side = 'debit' then amount else -amount end) <> 0
  limit 1;
  if found then
    raise exception 'Asiento descuadrado en % (%): diferencia %.',
      new.transaction_id, v_unbalanced.currency, v_unbalanced.diff using errcode = 'P0001';
  end if;
  return null;
end $$;
create constraint trigger ledger_entries_balanced
  after insert on public.ledger_entries
  deferrable initially deferred
  for each row execute function app.assert_ledger_balanced();

-- La cuenta contable debe estar en la misma moneda que el apunte
create or replace function app.guard_ledger_entry_currency()
returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.ledger_accounts
                 where code = new.account_code and currency = new.currency) then
    raise exception 'La cuenta contable % no opera en %.', new.account_code, new.currency
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger ledger_entries_currency before insert on public.ledger_entries
  for each row execute function app.guard_ledger_entry_currency();
