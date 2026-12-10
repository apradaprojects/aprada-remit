-- =============================================================================
-- APRADA REMIT · 0004 · Indicadores cambiarios (FX CONTROL), comisiones y tasas comerciales
-- =============================================================================

create table public.exchange_sources (
  id                       smallint generated always as identity primary key,
  code                     text not null unique check (code ~ '^[a-z0-9_]+$'),
  name                     text not null,
  kind                     text not null check (kind in ('official', 'p2p', 'aggregator')),
  base_currency            public.currency_code not null,
  quote_currency           public.currency_code not null default 'VES',
  fetch_method             public.fx_fetch_method not null default 'manual',
  adapter_key              text not null,
  status                   public.fx_source_status not null default 'manual',
  reliability_score        numeric(3, 2) not null default 0.50 check (reliability_score between 0 and 1),
  refresh_interval_minutes integer not null default 60 check (refresh_interval_minutes > 0),
  stale_after_minutes      integer not null default 1440 check (stale_after_minutes > 0),
  is_enabled               boolean not null default true,
  terms_verified           boolean not null default false,
  docs_url                 text,
  notes                    text,
  last_attempt_at          timestamptz,
  last_success_at          timestamptz,
  last_error               text,
  display_order            smallint not null default 0,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  check (base_currency <> quote_currency)
);
create trigger exchange_sources_touch before update on public.exchange_sources
  for each row execute function app.touch_updated_at();

-- Cada consulta (o carga manual) queda registrada tal cual. Inmutable.
create table public.exchange_rate_observations (
  id             bigint generated always as identity primary key,
  source_id      smallint not null references public.exchange_sources (id),
  outcome        text not null check (outcome in ('ok', 'error')),
  value          numeric(20, 8) check (value > 0),
  base_currency  public.currency_code not null,
  quote_currency public.currency_code not null,
  observed_at    timestamptz,                -- fecha del dato según la fuente
  fetched_at     timestamptz not null default now(), -- hora de consulta
  valid_from     timestamptz,                -- vigencia declarada por la fuente (p. ej. BCV)
  valid_until    timestamptz,
  method         public.fx_fetch_method not null,
  error_message  text,
  raw_payload    jsonb,
  recorded_by    uuid references public.users (id),  -- carga manual
  created_at     timestamptz not null default now(),
  check ((outcome = 'ok' and value is not null and observed_at is not null)
      or (outcome = 'error' and error_message is not null))
);
create index exchange_rate_observations_source_idx
  on public.exchange_rate_observations (source_id, fetched_at desc);
create trigger exchange_rate_observations_immutable before update or delete
  on public.exchange_rate_observations for each row execute function app.forbid_mutation();

-- Consolidado diario por fuente (alimenta gráficos e informe diario)
create table public.exchange_rate_history (
  id                bigint generated always as identity primary key,
  source_id         smallint not null references public.exchange_sources (id),
  rate_date         date not null,              -- fecha local Europe/Madrid
  open_value        numeric(20, 8),
  close_value       numeric(20, 8),
  min_value         numeric(20, 8),
  max_value         numeric(20, 8),
  avg_value         numeric(20, 8),
  observation_count integer not null default 0,
  last_observed_at  timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (source_id, rate_date)
);
create trigger exchange_rate_history_touch before update on public.exchange_rate_history
  for each row execute function app.touch_updated_at();

-- Esquemas de comisión (fijo + porcentaje, con mínimos y máximos)
create table public.fees (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  source_currency public.source_currency not null,
  fixed_amount    numeric(20, 2) not null default 0 check (fixed_amount >= 0),
  percent         numeric(7, 4) not null default 0 check (percent >= 0 and percent < 100),
  min_fee         numeric(20, 2) not null default 0 check (min_fee >= 0),
  max_fee         numeric(20, 2) check (max_fee is null or max_fee >= min_fee),
  min_send_amount numeric(20, 2) not null default 10 check (min_send_amount > 0),
  max_send_amount numeric(20, 2) not null default 5000 check (max_send_amount > min_send_amount),
  is_active       boolean not null default false,
  created_by      uuid references public.users (id),
  created_at      timestamptz not null default now()
);
create unique index fees_one_active_per_currency on public.fees (source_currency) where is_active;

-- Tasas comerciales APRADA (separadas de los indicadores). Nunca se activan solas.
create table public.commercial_rates (
  id                  uuid primary key default gen_random_uuid(),
  source_currency     public.source_currency not null,
  rate                numeric(20, 8) not null check (rate > 0),       -- VES por unidad
  reference_rate      numeric(20, 8) check (reference_rate > 0),
  reference_source_id smallint references public.exchange_sources (id),
  margin_percent      numeric(7, 4) not null default 0,
  fee_id              uuid not null references public.fees (id),
  status              public.commercial_rate_status not null default 'draft',
  scheduled_for       timestamptz,
  activated_at        timestamptz,
  activated_by        uuid references public.users (id),
  deactivated_at      timestamptz,
  deactivated_by      uuid references public.users (id),
  notes               text,
  created_by          uuid references public.users (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (status <> 'scheduled' or scheduled_for is not null),
  check (status <> 'active' or (activated_at is not null and activated_by is not null))
);
create unique index commercial_rates_one_active_per_currency
  on public.commercial_rates (source_currency) where status = 'active';
create trigger commercial_rates_touch before update on public.commercial_rates
  for each row execute function app.touch_updated_at();

-- Las condiciones económicas de una tasa no se modifican tras salir de borrador
create or replace function app.guard_commercial_rate_update()
returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' and (new.rate, new.margin_percent, new.fee_id, new.source_currency)
       is distinct from (old.rate, old.margin_percent, old.fee_id, old.source_currency) then
    raise exception 'Una tasa comercial publicada no puede modificarse: cree una nueva.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger commercial_rates_guard before update on public.commercial_rates
  for each row execute function app.guard_commercial_rate_update();
create trigger commercial_rates_no_delete before delete on public.commercial_rates
  for each row execute function app.forbid_mutation();
