-- =============================================================================
-- YUYO · Radar P2P: inteligencia de mercado sobre anuncios P2P
--
-- Reglas:
--  * Solo lectura de mercado. No ejecuta operaciones de criptomonedas.
--  * El radar NUNCA activa una tasa comercial. Aprobar una propuesta crea un
--    BORRADOR con admin_create_rate; se activa en Tasas con rates.activate.
--  * Cada consulta queda registrada; un fallo nunca se sustituye por otro dato.
-- =============================================================================

insert into public.admin_permissions (code, module, description) values
  ('radar.read',   'radar', 'Ver Radar P2P'),
  ('radar.manage', 'radar', 'Configurar Radar P2P, actualizar mercados y gestionar alertas')
on conflict (code) do nothing;

-- En una base ya sembrada; en una base nueva lo hace supabase/seeds/01-base.sql
insert into public.admin_role_permissions (role_id, permission_id)
select r.id, p.id from public.admin_roles r join public.admin_permissions p
  on (p.code = 'radar.read' and r.code in ('super_admin', 'operations_admin', 'finance_admin', 'auditor'))
  or (p.code = 'radar.manage' and r.code in ('super_admin', 'finance_admin'))
on conflict do nothing;

create table public.radar_markets (
  id                  smallint generated always as identity primary key,
  platform            text not null default 'binance' check (platform in ('binance')),
  asset               text not null default 'USDT' check (asset ~ '^[A-Z0-9]{2,10}$'),
  fiat                text not null check (fiat ~ '^[A-Z]{3}$'),
  trade_type          text not null check (trade_type in ('BUY', 'SELL')),  -- BUY: el usuario compra cripto
  payment_method      text check (payment_method ~ '^[A-Za-z0-9 _.-]{1,60}$'),
  country_label       text not null default '' check (char_length(country_label) <= 60),
  min_month_orders    integer not null default 20 check (min_month_orders between 0 and 100000),
  min_finish_rate     numeric(5, 4) not null default 0.95 check (min_finish_rate between 0 and 1),
  min_positive_rate   numeric(5, 4) not null default 0.95 check (min_positive_rate between 0 and 1),
  merchants_only      boolean not null default false,
  refresh_minutes     integer not null default 15 check (refresh_minutes between 5 and 1440),
  stale_after_minutes integer not null default 40 check (stale_after_minutes between 10 and 2880),
  is_enabled          boolean not null default true,
  last_attempt_at     timestamptz,
  last_success_at     timestamptz,
  last_error          text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique nulls not distinct (platform, asset, fiat, trade_type, payment_method)
);
create trigger radar_markets_touch before update on public.radar_markets
  for each row execute function app.touch_updated_at();

create table public.radar_snapshots (
  id            bigint generated always as identity primary key,
  market_id     smallint not null references public.radar_markets (id),
  fetched_at    timestamptz not null default now(),
  outcome       text not null check (outcome in ('ok', 'error')),
  ads_total     integer not null default 0,
  ads_qualified integer not null default 0,
  best_price    numeric(20, 8),
  median_price  numeric(20, 8),
  average_price numeric(20, 8),
  min_price     numeric(20, 8),
  max_price     numeric(20, 8),
  error_message text
);
create index radar_snapshots_market_idx on public.radar_snapshots (market_id, fetched_at desc);

-- Anuncios de cada consulta (se conservan 7 días; los agregados se conservan siempre)
create table public.radar_ads (
  id              bigint generated always as identity primary key,
  snapshot_id     bigint not null references public.radar_snapshots (id) on delete cascade,
  ad_no           text not null,
  advertiser      text not null,
  is_merchant     boolean not null,
  price           numeric(20, 8) not null check (price > 0),
  available       numeric(20, 8) not null,
  min_amount      numeric(20, 2) not null,
  max_amount      numeric(20, 2) not null,
  payment_methods text[] not null default '{}',
  month_orders    integer,
  finish_rate     numeric(9, 8),
  positive_rate   numeric(9, 8),
  qualified       boolean not null,
  reasons         text[] not null default '{}'
);
create index radar_ads_snapshot_idx on public.radar_ads (snapshot_id);

create table public.radar_rules (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 3 and 80),
  kind             text not null check (kind in ('corridor', 'usdt_sell', 'usdt_buy')),
  market_id        smallint not null references public.radar_markets (id),
  source_market_id smallint references public.radar_markets (id),  -- corredor: compra de USDT con la divisa de origen
  metric           text not null default 'median' check (metric in ('best', 'median', 'average')),
  top_n            smallint not null default 10 check (top_n between 1 and 20),
  margin_percent   numeric(7, 4) not null default 0 check (margin_percent between -20 and 30),
  fixed_margin     numeric(20, 8) not null default 0,
  adjustment       numeric(20, 8) not null default 0,
  rounding_step    numeric(20, 8) not null default 0.01 check (rounding_step > 0),
  rounding_mode    text not null default 'house' check (rounding_mode in ('house', 'nearest')),
  min_price        numeric(20, 8) check (min_price > 0),
  max_price        numeric(20, 8) check (max_price > 0),
  mode             text not null default 'semiautomatic' check (mode in ('automatic', 'semiautomatic', 'manual')),
  manual_price     numeric(20, 8) check (manual_price > 0),
  is_enabled       boolean not null default true,
  updated_by       uuid references public.users (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((kind = 'corridor') = (source_market_id is not null)),
  check (mode <> 'manual' or manual_price is not null),
  check (min_price is null or max_price is null or max_price >= min_price)
);
create trigger radar_rules_touch before update on public.radar_rules
  for each row execute function app.touch_updated_at();

-- Serie por regla: referencia de mercado, precio calculado y tasa YUYO activa en ese momento
create table public.radar_rule_points (
  id          bigint generated always as identity primary key,
  rule_id     uuid not null references public.radar_rules (id) on delete cascade,
  at          timestamptz not null default now(),
  reference   numeric(20, 8) not null,
  price       numeric(20, 8),
  active_rate numeric(20, 8)
);
create index radar_rule_points_idx on public.radar_rule_points (rule_id, at desc);

create table public.radar_proposals (
  id                 uuid primary key default gen_random_uuid(),
  rule_id            uuid not null references public.radar_rules (id) on delete cascade,
  price              numeric(20, 8) not null check (price > 0),
  reference_price    numeric(20, 8) not null check (reference_price > 0),
  reference_at       timestamptz not null,   -- fecha del dato de mercado más antiguo usado
  status             text not null check (status in ('current', 'pending', 'approved', 'rejected', 'superseded')),
  detail             jsonb not null default '{}',
  decided_by         uuid references public.users (id),
  decided_at         timestamptz,
  decision_note      text,
  commercial_rate_id uuid references public.commercial_rates (id),
  created_at         timestamptz not null default now()
);
create unique index radar_proposals_one_open on public.radar_proposals (rule_id) where status in ('current', 'pending');

create table public.radar_alerts (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('price_jump', 'dispersion', 'no_ads', 'connection', 'stale', 'rate_gap')),
  severity    text not null check (severity in ('warning', 'critical')),
  market_id   smallint references public.radar_markets (id),
  rule_id     uuid references public.radar_rules (id) on delete cascade,
  message     text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  resolved_at timestamptz,
  acked_by    uuid references public.users (id),
  acked_at    timestamptz
);
create unique index radar_alerts_one_open on public.radar_alerts (kind, market_id, rule_id) nulls not distinct
  where resolved_at is null;

insert into public.platform_settings (key, value, description) values
  ('radar_alerts', '{"price_change_percent": 3, "dispersion_percent": 5, "rate_gap_percent": 3}',
   'Umbrales de alerta de Radar P2P (%)')
on conflict (key) do nothing;

insert into public.radar_markets (fiat, trade_type, country_label) values
  ('VES', 'BUY', 'Venezuela'), ('VES', 'SELL', 'Venezuela'),
  ('EUR', 'BUY', 'Zona euro'), ('USD', 'BUY', ''), ('CAD', 'BUY', 'Canadá')
on conflict do nothing;

-- Privilegios y RLS ----------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['radar_markets', 'radar_snapshots', 'radar_ads', 'radar_rules',
                           'radar_rule_points', 'radar_proposals', 'radar_alerts'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (app.staff_can(''radar.read''))',
                   t || '_read', t);
  end loop;
  foreach t in array array['radar_markets', 'radar_rules'] loop
    -- las consultas automáticas no generan ruido en la auditoría: solo cambios de configuración
    execute format('create trigger %I after insert or delete on public.%I for each row execute function app.log_change()',
                   t || '_audit', t);
  end loop;
end $$;
grant all on all sequences in schema public to service_role;

-- Configuración (personal) ------------------------------------------------------
create function public.admin_radar_save_market(p jsonb)
returns smallint language plpgsql security definer set search_path = '' as $$
declare
  v_id smallint := (p ->> 'id')::smallint;
  v_old public.radar_markets;
  v_new public.radar_markets;
begin
  perform app.require_staff('radar.manage');
  if v_id is null then
    insert into public.radar_markets (asset, fiat, trade_type, payment_method, country_label, min_month_orders,
      min_finish_rate, min_positive_rate, merchants_only, refresh_minutes, stale_after_minutes, is_enabled)
    values (p ->> 'asset', p ->> 'fiat', p ->> 'trade_type', nullif(p ->> 'payment_method', ''),
      coalesce(p ->> 'country_label', ''), (p ->> 'min_month_orders')::int, (p ->> 'min_finish_rate')::numeric,
      (p ->> 'min_positive_rate')::numeric, (p ->> 'merchants_only')::boolean, (p ->> 'refresh_minutes')::int,
      (p ->> 'stale_after_minutes')::int, (p ->> 'is_enabled')::boolean)
    returning * into v_new;
  else
    select * into v_old from public.radar_markets where id = v_id for update;
    if not found then raise exception 'Mercado inexistente.' using errcode = 'P0001'; end if;
    -- El par y el tipo de operación no se cambian: el historial dejaría de significar lo mismo
    update public.radar_markets set
      country_label = coalesce(p ->> 'country_label', ''), min_month_orders = (p ->> 'min_month_orders')::int,
      min_finish_rate = (p ->> 'min_finish_rate')::numeric, min_positive_rate = (p ->> 'min_positive_rate')::numeric,
      merchants_only = (p ->> 'merchants_only')::boolean, refresh_minutes = (p ->> 'refresh_minutes')::int,
      stale_after_minutes = (p ->> 'stale_after_minutes')::int, is_enabled = (p ->> 'is_enabled')::boolean,
      last_attempt_at = null
     where id = v_id returning * into v_new;
    if not v_new.is_enabled then
      update public.radar_alerts set resolved_at = now() where market_id = v_id and resolved_at is null;
    end if;
  end if;
  perform app.log_event('radar.market_saved', 'radar_markets', v_new.id::text,
    jsonb_build_object('before', to_jsonb(v_old), 'after', to_jsonb(v_new)));
  return v_new.id;
end $$;

create function public.admin_radar_save_rule(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_kind text := p ->> 'kind';
  v_target public.radar_markets;
  v_source public.radar_markets;
  v_old public.radar_rules;
  v_new public.radar_rules;
begin
  perform app.require_staff('radar.manage');
  -- Cambiar márgenes es cambiar tasas: exige además el permiso de tasas
  perform app.require_staff('rates.manage');
  select * into v_target from public.radar_markets where id = (p ->> 'market_id')::smallint;
  if not found then raise exception 'Elige el mercado de referencia.' using errcode = 'P0001'; end if;
  if v_kind = 'corridor' then
    select * into v_source from public.radar_markets where id = nullif(p ->> 'source_market_id', '')::smallint;
    if not found or v_source.trade_type <> 'BUY' or v_source.fiat not in ('EUR', 'USD', 'CAD')
       or v_target.fiat <> 'VES' or v_target.trade_type <> 'SELL' or v_source.asset <> v_target.asset then
      raise exception 'Un corredor usa la compra (BUY) en EUR, USD o CAD y la venta (SELL) en VES del mismo activo.'
        using errcode = 'P0001';
    end if;
  end if;
  if v_id is not null then
    select * into v_old from public.radar_rules where id = v_id for update;
    if not found then raise exception 'Regla inexistente.' using errcode = 'P0001'; end if;
    update public.radar_rules set name = trim(p ->> 'name'), kind = v_kind, market_id = v_target.id,
      source_market_id = case when v_kind = 'corridor' then v_source.id end, metric = p ->> 'metric',
      top_n = (p ->> 'top_n')::smallint, margin_percent = (p ->> 'margin_percent')::numeric,
      fixed_margin = (p ->> 'fixed_margin')::numeric, adjustment = (p ->> 'adjustment')::numeric,
      rounding_step = (p ->> 'rounding_step')::numeric, rounding_mode = p ->> 'rounding_mode',
      min_price = nullif(p ->> 'min_price', '')::numeric, max_price = nullif(p ->> 'max_price', '')::numeric,
      mode = p ->> 'mode', manual_price = nullif(p ->> 'manual_price', '')::numeric,
      is_enabled = (p ->> 'is_enabled')::boolean, updated_by = auth.uid()
     where id = v_id returning * into v_new;
  else
    insert into public.radar_rules (name, kind, market_id, source_market_id, metric, top_n, margin_percent,
      fixed_margin, adjustment, rounding_step, rounding_mode, min_price, max_price, mode, manual_price, is_enabled, updated_by)
    values (trim(p ->> 'name'), v_kind, v_target.id, case when v_kind = 'corridor' then v_source.id end,
      p ->> 'metric', (p ->> 'top_n')::smallint, (p ->> 'margin_percent')::numeric, (p ->> 'fixed_margin')::numeric,
      (p ->> 'adjustment')::numeric, (p ->> 'rounding_step')::numeric, p ->> 'rounding_mode',
      nullif(p ->> 'min_price', '')::numeric, nullif(p ->> 'max_price', '')::numeric, p ->> 'mode',
      nullif(p ->> 'manual_price', '')::numeric, (p ->> 'is_enabled')::boolean, auth.uid())
    returning * into v_new;
  end if;
  -- Una propuesta calculada con la regla anterior deja de ser válida
  update public.radar_proposals set status = 'superseded' where rule_id = v_new.id and status in ('current', 'pending');
  update public.radar_alerts set resolved_at = now() where rule_id = v_new.id and resolved_at is null;
  update public.radar_markets set last_attempt_at = null where id in (v_new.market_id, v_new.source_market_id);
  perform app.log_event('radar.rule_saved', 'radar_rules', v_new.id::text,
    jsonb_build_object('before', to_jsonb(v_old), 'after', to_jsonb(v_new)));
  return v_new.id;
end $$;

create function public.admin_radar_set_thresholds(p_price numeric, p_dispersion numeric, p_gap numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('radar.manage');
  if p_price is null or p_dispersion is null or p_gap is null
     or p_price not between 0.1 and 100 or p_dispersion not between 0.1 and 100 or p_gap not between 0.1 and 100 then
    raise exception 'Los umbrales deben estar entre 0,1 y 100 %%.' using errcode = '22023';
  end if;
  update public.platform_settings set value = jsonb_build_object('price_change_percent', p_price,
    'dispersion_percent', p_dispersion, 'rate_gap_percent', p_gap) where key = 'radar_alerts';
end $$;

create function public.admin_radar_ack_alert(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('radar.manage');
  update public.radar_alerts set acked_by = auth.uid(), acked_at = now() where id = p_id and acked_at is null;
  if found then perform app.log_event('radar.alert_acked', 'radar_alerts', p_id::text); end if;
end $$;

create function public.admin_radar_log_refresh()
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('radar.manage');
  perform app.log_event('radar.manual_refresh', 'radar_markets', null);
end $$;

create function public.admin_radar_decide_proposal(p_id uuid, p_approve boolean, p_fee_id uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_p public.radar_proposals;
  v_r public.radar_rules;
  v_cur text;
  v_max_age integer;
  v_rate uuid;
begin
  perform app.require_staff('rates.manage');
  select * into v_p from public.radar_proposals where id = p_id for update;
  if not found or v_p.status not in ('current', 'pending') then
    raise exception 'La propuesta ya no está abierta. Recarga la página.' using errcode = 'P0001';
  end if;
  select * into v_r from public.radar_rules where id = v_p.rule_id;
  if p_approve then
    select min(stale_after_minutes) into v_max_age from public.radar_markets
     where id in (v_r.market_id, v_r.source_market_id);
    if v_p.reference_at < now() - make_interval(mins => v_max_age) then
      raise exception 'El dato de mercado de esta propuesta está desactualizado. Actualiza el radar.' using errcode = 'P0001';
    end if;
    if v_r.kind = 'corridor' then
      select fiat into v_cur from public.radar_markets where id = v_r.source_market_id;
      if p_fee_id is null then raise exception 'Elige la comisión para el borrador.' using errcode = 'P0001'; end if;
      v_rate := public.admin_create_rate(v_cur::public.source_currency, v_p.price, v_p.reference_price,
        'binance_p2p', null, p_fee_id, left('Radar P2P: ' || v_r.name || coalesce('. ' || nullif(trim(p_note), ''), ''), 300), 'VES');
    end if;
  end if;
  update public.radar_proposals set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = nullif(left(trim(p_note), 300), ''),
    commercial_rate_id = v_rate
   where id = p_id;
  perform app.log_event(case when p_approve then 'radar.proposal_approved' else 'radar.proposal_rejected' end,
    'radar_proposals', p_id::text, jsonb_build_object('price', v_p.price, 'reference', v_p.reference_price,
    'rule', v_r.name, 'commercial_rate_id', v_rate));
  return v_rate;
end $$;

-- Sistema (solo servidor) --------------------------------------------------------
create function public.system_radar_record(p_market_id smallint, p_ok boolean, p_stats jsonb, p_ads jsonb, p_error text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into public.radar_snapshots (market_id, outcome, ads_total, ads_qualified, best_price, median_price,
    average_price, min_price, max_price, error_message)
  values (p_market_id, case when p_ok then 'ok' else 'error' end, coalesce((p_stats ->> 'total')::int, 0),
    coalesce((p_stats ->> 'qualified')::int, 0), (p_stats ->> 'best')::numeric, (p_stats ->> 'median')::numeric,
    (p_stats ->> 'average')::numeric, (p_stats ->> 'min')::numeric, (p_stats ->> 'max')::numeric,
    case when not p_ok then left(coalesce(p_error, 'Error desconocido'), 300) end)
  returning id into v_id;

  if p_ok then
    insert into public.radar_ads (snapshot_id, ad_no, advertiser, is_merchant, price, available, min_amount,
      max_amount, payment_methods, month_orders, finish_rate, positive_rate, qualified, reasons)
    select v_id, a.ad_no, a.advertiser, a.is_merchant, a.price, a.available, a.min_amount, a.max_amount,
           coalesce(a.payment_methods, '{}'), a.month_orders, a.finish_rate, a.positive_rate, a.qualified,
           coalesce(a.reasons, '{}')
      from jsonb_to_recordset(p_ads) as a(ad_no text, advertiser text, is_merchant boolean, price numeric,
        available numeric, min_amount numeric, max_amount numeric, payment_methods text[], month_orders integer,
        finish_rate numeric, positive_rate numeric, qualified boolean, reasons text[]);
  end if;

  update public.radar_markets set last_attempt_at = now(),
    last_success_at = case when p_ok then now() else last_success_at end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'Error desconocido'), 300) end
   where id = p_market_id;

  delete from public.radar_ads a using public.radar_snapshots s
   where a.snapshot_id = s.id and s.fetched_at < now() - interval '7 days';
  return v_id;
end $$;

create function public.system_radar_rule_result(p_rule_id uuid, p_reference numeric, p_price numeric,
  p_reference_at timestamptz, p_detail jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_r public.radar_rules;
  v_active numeric;
  v_status text;
  v_last public.radar_proposals;
  v_cur text;
begin
  select * into v_r from public.radar_rules where id = p_rule_id and is_enabled for update;
  if not found then return; end if;
  if v_r.kind = 'corridor' then
    select fiat into v_cur from public.radar_markets where id = v_r.source_market_id;
    select rate into v_active from public.commercial_rates
     where source_currency = v_cur::public.source_currency and payout_currency = 'VES' and status = 'active';
  end if;
  insert into public.radar_rule_points (rule_id, reference, price, active_rate)
  values (p_rule_id, p_reference, p_price, v_active);
  if p_price is null then
    update public.radar_proposals set status = 'superseded' where rule_id = p_rule_id and status in ('current', 'pending');
    return;
  end if;
  v_status := case when v_r.mode = 'automatic' then 'current' else 'pending' end;
  select * into v_last from public.radar_proposals where rule_id = p_rule_id order by created_at desc, id limit 1;
  if found and v_last.price = round(p_price, 8) then
    if v_last.status = v_status then
      update public.radar_proposals set reference_price = p_reference, reference_at = p_reference_at, detail = p_detail
       where id = v_last.id;
      return;
    end if;
    -- Ya decidida con el mismo precio: no se vuelve a pedir aprobación
    if v_last.status in ('approved', 'rejected') then return; end if;
  end if;
  update public.radar_proposals set status = 'superseded' where rule_id = p_rule_id and status in ('current', 'pending');
  insert into public.radar_proposals (rule_id, price, reference_price, reference_at, status, detail)
  values (p_rule_id, round(p_price, 8), p_reference, p_reference_at, v_status, p_detail);
end $$;

-- Abre, actualiza o resuelve una alerta
create function public.system_radar_alert(p_kind text, p_market_id smallint, p_rule_id uuid, p_active boolean,
  p_severity text, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_active then
    insert into public.radar_alerts (kind, market_id, rule_id, severity, message)
    values (p_kind, p_market_id, p_rule_id, p_severity, left(p_message, 300))
    on conflict (kind, market_id, rule_id) where resolved_at is null
    do update set message = excluded.message, severity = excluded.severity, updated_at = now();
  else
    update public.radar_alerts set resolved_at = now()
     where kind = p_kind and market_id is not distinct from p_market_id and rule_id is not distinct from p_rule_id
       and resolved_at is null;
  end if;
end $$;

-- Serie agregada para los gráficos (evita el límite de 1000 filas)
create function public.admin_radar_history(p_market_ids smallint[], p_from timestamptz, p_to timestamptz, p_bucket_minutes integer)
returns table (market_id smallint, bucket timestamptz, best numeric, median numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_staff('radar.read');
  return query
  select s.market_id, date_bin(make_interval(mins => greatest(p_bucket_minutes, 1)), s.fetched_at, timestamptz '2026-01-01'),
         round(avg(s.best_price), 8), round(avg(s.median_price), 8)
    from public.radar_snapshots s
   where s.market_id = any (p_market_ids) and s.outcome = 'ok' and s.best_price is not null
     and s.fetched_at between p_from and p_to
   group by 1, 2 order by 2, 1;
end $$;

create function public.admin_radar_rule_history(p_rule_id uuid, p_from timestamptz, p_to timestamptz, p_bucket_minutes integer)
returns table (bucket timestamptz, reference numeric, price numeric, active_rate numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_staff('radar.read');
  return query
  select date_bin(make_interval(mins => greatest(p_bucket_minutes, 1)), r.at, timestamptz '2026-01-01'),
         round(avg(r.reference), 8), round(avg(r.price), 8), round(avg(r.active_rate), 8)
    from public.radar_rule_points r
   where r.rule_id = p_rule_id and r.at between p_from and p_to
   group by 1 order by 1;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_radar_save_market(jsonb)', 'admin_radar_save_rule(jsonb)', 'admin_radar_set_thresholds(numeric, numeric, numeric)',
    'admin_radar_ack_alert(bigint)', 'admin_radar_log_refresh()', 'admin_radar_decide_proposal(uuid, boolean, uuid, text)',
    'admin_radar_history(smallint[], timestamptz, timestamptz, integer)',
    'admin_radar_rule_history(uuid, timestamptz, timestamptz, integer)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'system_radar_record(smallint, boolean, jsonb, jsonb, text)',
    'system_radar_rule_result(uuid, numeric, numeric, timestamptz, jsonb)',
    'system_radar_alert(text, smallint, uuid, boolean, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
