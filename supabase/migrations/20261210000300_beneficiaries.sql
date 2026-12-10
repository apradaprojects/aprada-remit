-- =============================================================================
-- APRADA REMIT · 0003 · Beneficiarios y cuentas bancarias venezolanas (versionadas)
-- Una cuenta nunca se edita: cada cambio crea una nueva versión. Las órdenes apuntan
-- a la versión concreta y guardan además una instantánea congelada.
-- =============================================================================

-- Catálogo de bancos venezolanos (código SUDEBAN de 4 dígitos). Validar antes de producción.
create table public.ve_banks (
  code      char(4) primary key check (code ~ '^[0-9]{4}$'),
  name      text not null,
  is_active boolean not null default true
);

create table public.beneficiaries (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.users (id) on delete restrict,
  first_name           text not null check (char_length(first_name) between 1 and 80),
  last_name            text not null check (char_length(last_name) between 1 and 80),
  alias                text check (char_length(alias) <= 60),
  document_type        text check (document_type in ('V', 'E', 'J', 'P', 'G')),
  document_number_enc  text,
  document_number_hash text,
  document_last4       text check (char_length(document_last4) <= 4),
  is_archived          boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index beneficiaries_user_idx on public.beneficiaries (user_id) where not is_archived;
create trigger beneficiaries_touch before update on public.beneficiaries
  for each row execute function app.touch_updated_at();

create table public.beneficiary_accounts (
  id                     uuid primary key default gen_random_uuid(),
  beneficiary_id         uuid not null references public.beneficiaries (id) on delete restrict,
  version                integer not null check (version >= 1),
  payout_method          text not null check (payout_method in ('bank_transfer', 'pago_movil')),
  bank_code              char(4) not null references public.ve_banks (code),
  account_type           public.ve_account_type not null,
  account_number_enc     text,
  account_number_hash    text,
  account_last4          text check (char_length(account_last4) <= 4),
  pago_movil_phone       text check (pago_movil_phone ~ '^\+58[0-9]{10}$'),
  holder_document_type   text not null check (holder_document_type in ('V', 'E', 'J', 'P', 'G')),
  holder_document_enc    text not null,
  holder_document_last4  text check (char_length(holder_document_last4) <= 4),
  is_current             boolean not null default true,
  verified_at            timestamptz,
  verified_by            uuid references public.users (id),
  change_confirmed_at    timestamptz,     -- el cliente confirmó el cambio (doble confirmación)
  superseded_at          timestamptz,
  superseded_by          uuid references public.beneficiary_accounts (id),
  created_by             uuid references public.users (id),
  created_at             timestamptz not null default now(),
  unique (beneficiary_id, version),
  -- Coherencia del método de pago
  check (
    (payout_method = 'bank_transfer' and account_number_enc is not null and account_type <> 'pago_movil')
    or (payout_method = 'pago_movil' and pago_movil_phone is not null and account_type = 'pago_movil')
  )
);
create unique index beneficiary_accounts_current_key
  on public.beneficiary_accounts (beneficiary_id) where is_current;
create index beneficiary_accounts_number_hash_idx on public.beneficiary_accounts (account_number_hash);

-- Los datos bancarios son inmutables: solo cambian marcas de estado/verificación.
create or replace function app.guard_beneficiary_account_update()
returns trigger language plpgsql as $$
begin
  if (new.beneficiary_id, new.version, new.payout_method, new.bank_code, new.account_type,
      new.account_number_enc, new.account_number_hash, new.account_last4, new.pago_movil_phone,
      new.holder_document_type, new.holder_document_enc, new.holder_document_last4,
      new.created_by, new.created_at)
     is distinct from
     (old.beneficiary_id, old.version, old.payout_method, old.bank_code, old.account_type,
      old.account_number_enc, old.account_number_hash, old.account_last4, old.pago_movil_phone,
      old.holder_document_type, old.holder_document_enc, old.holder_document_last4,
      old.created_by, old.created_at) then
    raise exception 'Los datos bancarios de un beneficiario no se editan: cree una nueva versión.'
      using errcode = 'P0001';
  end if;
  if old.is_current = false and new.is_current = true then
    raise exception 'Una versión sustituida no puede reactivarse.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger beneficiary_accounts_guard before update on public.beneficiary_accounts
  for each row execute function app.guard_beneficiary_account_update();
create trigger beneficiary_accounts_no_delete before delete on public.beneficiary_accounts
  for each row execute function app.forbid_mutation();
