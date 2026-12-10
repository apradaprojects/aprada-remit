-- =============================================================================
-- APRADA REMIT · 0005 · Cotizaciones, órdenes, estados, comprobantes e idempotencia
-- =============================================================================

-- Las condiciones de un esquema de comisión son inmutables (solo se activa/desactiva)
create or replace function app.guard_fee_update()
returns trigger language plpgsql as $$
begin
  if (new.source_currency, new.fixed_amount, new.percent, new.min_fee, new.max_fee,
      new.min_send_amount, new.max_send_amount)
     is distinct from
     (old.source_currency, old.fixed_amount, old.percent, old.min_fee, old.max_fee,
      old.min_send_amount, old.max_send_amount) then
    raise exception 'Un esquema de comisión no se modifica: cree uno nuevo.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger fees_guard before update on public.fees
  for each row execute function app.guard_fee_update();
create trigger fees_no_delete before delete on public.fees
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Cotizaciones (validez controlada por el servidor: expires_at)
-- ---------------------------------------------------------------------------
create table public.quotes (
  id                 uuid primary key default gen_random_uuid(),
  reference          text not null unique default app.generate_reference('Q'),
  user_id            uuid not null references public.users (id) on delete restrict,
  commercial_rate_id uuid not null references public.commercial_rates (id),
  fee_id             uuid not null references public.fees (id),
  source_currency    public.source_currency not null,
  send_amount        numeric(20, 2) not null check (send_amount > 0),
  fee_amount         numeric(20, 2) not null check (fee_amount >= 0),
  net_amount         numeric(20, 2) not null check (net_amount > 0),
  rate_applied       numeric(20, 8) not null check (rate_applied > 0),
  reference_rate     numeric(20, 8),
  margin_percent     numeric(7, 4) not null,
  receive_amount_ves numeric(20, 2) not null check (receive_amount_ves > 0),
  status             public.quote_status not null default 'issued',
  idempotency_key    text,
  created_at         timestamptz not null default now(),
  expires_at         timestamptz not null,
  accepted_at        timestamptz,
  check (net_amount = send_amount - fee_amount),
  check (receive_amount_ves = round(net_amount * rate_applied, 2)),
  check (expires_at > created_at),
  check (status <> 'accepted' or accepted_at is not null),
  check (accepted_at is null or accepted_at <= expires_at)
);
create index quotes_user_idx on public.quotes (user_id, created_at desc);
create index quotes_open_expiry_idx on public.quotes (expires_at) where status = 'issued';
create unique index quotes_idempotency_key on public.quotes (user_id, idempotency_key)
  where idempotency_key is not null;

-- Una cotización congelada no cambia sus importes; solo avanza de estado
create or replace function app.guard_quote_update()
returns trigger language plpgsql as $$
begin
  if (new.user_id, new.commercial_rate_id, new.fee_id, new.source_currency, new.send_amount,
      new.fee_amount, new.net_amount, new.rate_applied, new.reference_rate, new.margin_percent,
      new.receive_amount_ves, new.created_at, new.expires_at)
     is distinct from
     (old.user_id, old.commercial_rate_id, old.fee_id, old.source_currency, old.send_amount,
      old.fee_amount, old.net_amount, old.rate_applied, old.reference_rate, old.margin_percent,
      old.receive_amount_ves, old.created_at, old.expires_at) then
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
create trigger quotes_guard before update on public.quotes
  for each row execute function app.guard_quote_update();
create trigger quotes_no_delete before delete on public.quotes
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Órdenes de remesa
-- ---------------------------------------------------------------------------
create table public.remittance_orders (
  id                     uuid primary key default gen_random_uuid(),
  reference              text not null unique default app.generate_reference('AR'),
  user_id                uuid not null references public.users (id) on delete restrict,
  quote_id               uuid not null unique references public.quotes (id),  -- 1 cotización = 1 orden
  beneficiary_id         uuid not null references public.beneficiaries (id),
  beneficiary_account_id uuid not null references public.beneficiary_accounts (id),
  beneficiary_snapshot   jsonb not null,           -- datos del beneficiario congelados (enmascarados)
  source_currency        public.source_currency not null,
  send_amount            numeric(20, 2) not null check (send_amount > 0),
  fee_amount             numeric(20, 2) not null check (fee_amount >= 0),
  net_amount             numeric(20, 2) not null check (net_amount > 0),
  rate_applied           numeric(20, 8) not null check (rate_applied > 0),
  receive_amount_ves     numeric(20, 2) not null check (receive_amount_ves > 0),
  status                 public.order_status not null default 'pending_payment',
  payment_instructions   jsonb,                    -- cuenta de cobro congelada al crear la orden
  payment_due_at         timestamptz not null,
  funds_confirmed_at     timestamptz,
  funds_confirmed_by     uuid references public.users (id),
  payout_approved_at     timestamptz,
  payout_approved_by     uuid references public.users (id),
  payout_sent_at         timestamptz,
  payout_sent_by         uuid references public.users (id),
  beneficiary_paid_at    timestamptz,
  completed_at           timestamptz,
  completed_by           uuid references public.users (id),
  cancelled_at           timestamptz,
  cancelled_by           uuid references public.users (id),
  cancel_reason          text,
  review_reason          text,
  row_version            integer not null default 1,  -- control de concurrencia optimista
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (net_amount = send_amount - fee_amount),
  check (receive_amount_ves = round(net_amount * rate_applied, 2)),
  check (status <> 'completed' or (funds_confirmed_at is not null and payout_sent_at is not null
                                   and beneficiary_paid_at is not null and completed_by is not null)),
  check (status <> 'funds_confirmed' or funds_confirmed_by is not null),
  check (status <> 'cancelled' or cancel_reason is not null)
);
create index remittance_orders_user_idx on public.remittance_orders (user_id, created_at desc);
create index remittance_orders_status_idx on public.remittance_orders (status, created_at desc);
create index remittance_orders_created_idx on public.remittance_orders (created_at desc);
create index remittance_orders_due_idx on public.remittance_orders (payment_due_at)
  where status in ('pending_payment', 'proof_uploaded');

-- Matriz de transiciones permitidas
create or replace function app.order_transition_allowed(p_from public.order_status, p_to public.order_status)
returns boolean language sql immutable as $$
  select (p_from, p_to) in (
    ('quote_accepted', 'pending_payment'),
    ('quote_accepted', 'cancelled'),
    ('pending_payment', 'proof_uploaded'),
    ('pending_payment', 'payment_under_review'),
    ('pending_payment', 'payment_expired'),
    ('pending_payment', 'cancelled'),
    ('proof_uploaded', 'payment_under_review'),
    ('proof_uploaded', 'proof_uploaded'),
    ('proof_uploaded', 'cancelled'),
    ('payment_under_review', 'funds_confirmed'),
    ('payment_under_review', 'payment_not_found'),
    ('payment_under_review', 'payment_rejected'),
    ('payment_under_review', 'under_review'),
    ('payment_not_found', 'payment_under_review'),
    ('payment_not_found', 'cancelled'),
    ('payment_expired', 'payment_under_review'),   -- llegó el dinero tarde: revisión manual
    ('payment_expired', 'cancelled'),
    ('payment_rejected', 'refund_pending'),
    ('payment_rejected', 'cancelled'),
    ('funds_confirmed', 'pending_payout'),
    ('funds_confirmed', 'under_review'),
    ('funds_confirmed', 'refund_pending'),
    ('pending_payout', 'payout_sent'),
    ('pending_payout', 'under_review'),
    ('pending_payout', 'refund_pending'),
    ('payout_sent', 'beneficiary_paid'),
    ('payout_sent', 'under_review'),
    ('beneficiary_paid', 'completed'),
    ('under_review', 'payment_under_review'),
    ('under_review', 'funds_confirmed'),
    ('under_review', 'pending_payout'),
    ('under_review', 'payout_sent'),
    ('under_review', 'refund_pending'),
    ('under_review', 'cancelled'),
    ('refund_pending', 'refunded')
  );
$$;

create table public.order_status_history (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.remittance_orders (id),
  from_status public.order_status,
  to_status   public.order_status not null,
  changed_by  uuid references public.users (id),
  reason      text,
  created_at  timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history (order_id, created_at);
create trigger order_status_history_immutable before update or delete on public.order_status_history
  for each row execute function app.forbid_mutation();

create or replace function app.guard_order_change()
returns trigger language plpgsql as $$
begin
  -- Condiciones económicas y destino congelados
  if (new.user_id, new.quote_id, new.beneficiary_id, new.beneficiary_account_id,
      new.beneficiary_snapshot, new.source_currency, new.send_amount, new.fee_amount,
      new.net_amount, new.rate_applied, new.receive_amount_ves, new.payment_instructions,
      new.created_at)
     is distinct from
     (old.user_id, old.quote_id, old.beneficiary_id, old.beneficiary_account_id,
      old.beneficiary_snapshot, old.source_currency, old.send_amount, old.fee_amount,
      old.net_amount, old.rate_applied, old.receive_amount_ves, old.payment_instructions,
      old.created_at) then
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

create or replace function app.record_order_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, reason)
    values (new.id,
            case when tg_op = 'UPDATE' then old.status end,
            new.status,
            coalesce(auth.uid(), nullif(current_setting('app.actor_id', true), '')::uuid),
            case when tg_op = 'UPDATE' then coalesce(new.cancel_reason, new.review_reason) end);
  end if;
  return null;
end $$;

create trigger remittance_orders_guard before update on public.remittance_orders
  for each row execute function app.guard_order_change();
create trigger remittance_orders_status_history after insert or update of status on public.remittance_orders
  for each row execute function app.record_order_status();
create trigger remittance_orders_no_delete before delete on public.remittance_orders
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Comprobantes (ficheros en buckets privados; aquí solo metadatos)
-- ---------------------------------------------------------------------------
create table public.payment_proofs (
  id                uuid primary key default gen_random_uuid(),
  order_id          uuid not null references public.remittance_orders (id),
  uploaded_by       uuid not null references public.users (id),
  storage_bucket    text not null default 'payment-proofs' check (storage_bucket = 'payment-proofs'),
  storage_path      text not null unique,
  original_filename text not null check (char_length(original_filename) <= 255),
  mime_type         text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes        integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  sha256            text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  status            public.proof_status not null default 'uploaded',
  reviewed_by       uuid references public.users (id),
  reviewed_at       timestamptz,
  review_notes      text,
  created_at        timestamptz not null default now()
);
create index payment_proofs_order_idx on public.payment_proofs (order_id, created_at);
create trigger payment_proofs_no_delete before delete on public.payment_proofs
  for each row execute function app.forbid_mutation();

create table public.payout_proofs (
  id                       uuid primary key default gen_random_uuid(),
  order_id                 uuid not null references public.remittance_orders (id),
  uploaded_by              uuid not null references public.users (id),
  storage_bucket           text not null default 'payout-proofs' check (storage_bucket = 'payout-proofs'),
  storage_path             text not null unique,
  original_filename        text not null check (char_length(original_filename) <= 255),
  mime_type                text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes               integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  sha256                   text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  bank_reference           text,
  paid_from_bank_account_id uuid,   -- FK añadida en 0006 (tesorería)
  paid_at                  timestamptz not null,
  created_at               timestamptz not null default now()
);
create index payout_proofs_order_idx on public.payout_proofs (order_id);
create trigger payout_proofs_immutable before update or delete on public.payout_proofs
  for each row execute function app.forbid_mutation();

-- Ingreso reconocido por operación (comisión + margen cambiario), separado de los fondos del cliente
create table public.commissions (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null unique references public.remittance_orders (id),
  currency         public.source_currency not null,
  fee_amount       numeric(20, 2) not null check (fee_amount >= 0),
  fx_margin_amount numeric(20, 2) not null default 0,
  recognized_at    timestamptz not null default now(),
  created_at       timestamptz not null default now()
);
create trigger commissions_immutable before update or delete on public.commissions
  for each row execute function app.forbid_mutation();

-- Idempotencia de peticiones que comprometen dinero
create table public.idempotency_keys (
  scope        text not null,
  user_id      uuid not null references public.users (id),
  key          text not null check (char_length(key) between 8 and 128),
  request_hash text not null,
  response     jsonb,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '24 hours',
  primary key (scope, user_id, key)
);
