-- =============================================================================
-- Canadá: dólar canadiense (CAD) como moneda de envío. Paso 2 de 2.
-- Corredores CAD → VES y CAD → USDT con el mismo modelo que EUR y USD:
-- comisiones y tasas comerciales propias (se crean en borrador y las activa el equipo).
-- =============================================================================

-- 1. Plan contable: mismas cuentas que USD, en CAD
insert into public.ledger_accounts (code, name, type, currency, description)
select replace(code, '.USD', '.CAD'), name, type, 'CAD'::public.currency_code,
       replace(replace(coalesce(description, ''), 'USD', 'CAD'), 'dólares', 'dólares canadienses')
  from public.ledger_accounts
 where currency = 'USD'
on conflict (code) do nothing;
update public.ledger_accounts set description = null where currency = 'CAD' and description = '';

-- 2. Cuentas de cobro con tarjeta también en CAD
alter table public.bank_accounts drop constraint bank_accounts_card_chk;
alter table public.bank_accounts add constraint bank_accounts_card_chk check (
  collection_channel = 'bank_transfer'
  or (purpose = 'collection' and currency in ('EUR', 'USD', 'CAD') and not show_in_payment_instructions));

-- Datos de pago canadienses (número de institución y de tránsito) en las instrucciones de pago
alter table public.bank_accounts drop constraint bank_accounts_public_details_keys;
alter table public.bank_accounts add constraint bank_accounts_public_details_keys check (
  public_payment_details - array['iban', 'bic', 'account_number', 'routing_number', 'institution_number', 'transit_number',
                                 'holder', 'bank', 'address', 'notice']
  = '{}'::jsonb);

-- 3. Corredores y configuración
update public.platform_settings
   set value = (select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
                  from jsonb_array_elements_text(value || '["CAD-VES"]'::jsonb) x)
 where key = 'supported_corridors';
update public.platform_settings
   set value = value || '{"CAD": {"source": "ref_cad_manual", "margin_percent": 3}}'::jsonb
 where key = 'rate_proposal' and not value ? 'CAD';
update public.platform_settings
   set description = 'Límites del envío exprés (sin registro completo). El importe se cuenta en la moneda de envío; USD y CAD 1:1 con EUR (criterio estricto).'
 where key = 'express_limits';

-- 4. Referencia CAD/VES (el BCV no publica CAD: carga manual, p. ej. cruce USD/VES × CAD/USD)
insert into public.exchange_sources
  (code, name, kind, base_currency, fetch_method, adapter_key, status, reliability_score, stale_after_minutes, display_order, notes)
values
  ('ref_cad_manual', 'Referencia CAD (manual)', 'aggregator', 'CAD', 'manual', 'manual_cad', 'manual', 0.70, 1800, 11,
   'El BCV no publica CAD. Cargar a mano el cruce BCV USD/VES × CAD/USD (Banco de Canadá) hasta tener una fuente verificada.')
on conflict (code) do nothing;

-- 5. Conciliación de tesorería con CAD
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
     where e.account_code in ('1000.EUR', '1000.USD', '1000.CAD', '1010.VES', '1020.USDT')
     group by e.currency
  ), c as (select unnest(array['EUR', 'USD', 'CAD', 'VES', 'USDT']::public.currency_code[]) as currency)
  select c.currency, coalesce(t.bal, 0), coalesce(l.bal, 0), coalesce(t.bal, 0) - coalesce(l.bal, 0)
    from c left join t on t.currency = c.currency left join l on l.currency = c.currency
   order by c.currency;
end $$;

-- 6. Configuración de propuestas por moneda (EUR, USD o CAD)
create or replace function public.admin_set_rate_proposal(p_currency text, p_source_code text, p_margin numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_cfg jsonb;
begin
  perform app.require_staff('rates.manage');
  if p_currency not in ('EUR', 'USD', 'CAD') then
    raise exception 'Moneda no válida.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.exchange_sources where code = p_source_code and quote_currency = 'VES'
                   and base_currency::text in (p_currency, case when p_currency = 'USD' then 'USDT' end)) then
    raise exception 'La fuente debe cotizar % (o USDT para USD) frente a VES.', p_currency using errcode = 'P0001';
  end if;
  if p_margin is null or p_margin < 0 or p_margin > 25 then
    raise exception 'El margen debe estar entre 0 y 25 %%.' using errcode = '22023';
  end if;
  select value into v_cfg from public.platform_settings where key = 'rate_proposal' for update;
  v_cfg := jsonb_set(coalesce(v_cfg, '{}'::jsonb), array[p_currency],
                     jsonb_build_object('source', p_source_code, 'margin_percent', p_margin));
  update public.platform_settings set value = v_cfg where key = 'rate_proposal';
  perform app.log_event('report.proposal_config_updated', 'platform_settings', 'rate_proposal',
    jsonb_build_object('currency', p_currency, 'source', p_source_code, 'margin_percent', p_margin));
end $$;

-- 7. Informe diario: propuesta también para CAD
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
  foreach v_cur in array array['EUR', 'USD', 'CAD'] loop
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
