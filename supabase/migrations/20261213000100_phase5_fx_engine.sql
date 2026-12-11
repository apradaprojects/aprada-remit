-- =============================================================================
-- APRADA REMIT · Fase 5 · Motor cambiario (FX CONTROL), informe diario y
-- publicación pública de tasas (Public Rate Sharing)
--
-- Reglas:
--  * Cada fuente tiene su propio registro de observaciones. Si una fuente falla,
--    queda registrado el error y NUNCA se sustituye su valor por el de otra.
--  * Las consultas automáticas solo se hacen a fuentes con API oficial/documentada,
--    términos verificados y habilitadas por un administrador.
--  * El informe diario propone tasas; jamás las activa.
--  * Las publicaciones se construyen en servidor con datos reales (no se teclean
--    valores) y requieren aprobación antes de ser visibles.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) Ajustes y nueva fuente oficial verificada (BCE EUR/USD)
-- ---------------------------------------------------------------------------
insert into public.platform_settings (key, value, description) values
  ('fx_max_jump_percent', '20', 'Salto máximo entre dos observaciones de una fuente sin confirmación expresa'),
  ('rate_proposal', '{"EUR": {"source": "bcv_eur", "margin_percent": 3}, "USD": {"source": "bcv_usd", "margin_percent": 3}, "scenarios": [2, 3, 5]}',
   'Referencia y margen para la tasa propuesta del informe diario (nunca se activa sola)'),
  ('report_recipients', '[]', 'Destinatarios del informe diario de divisas'),
  ('publication_four_eyes', 'false', 'Si es true, quien aprueba una publicación debe ser distinto de quien la prepara')
on conflict (key) do nothing;

insert into public.exchange_sources
  (code, name, kind, base_currency, quote_currency, fetch_method, adapter_key, status, reliability_score,
   refresh_interval_minutes, stale_after_minutes, terms_verified, docs_url, display_order, notes)
values
  ('ecb_eur_usd', 'BCE EUR/USD (referencia)', 'official', 'EUR', 'USD', 'official_api', 'ecb', 'disconnected', 0.99,
   60, 4320, true, 'https://data.ecb.europa.eu/help/api/data', 0,
   'API oficial del Banco Central Europeo (data-api.ecb.europa.eu, serie EXR D.USD.EUR.SP00.A). Publicación diaria hacia las 16:00 CET; sin datos en fines de semana ni festivos TARGET. Se usa para conversiones EUR/USD.')
on conflict (code) do nothing;

create index if not exists exchange_rate_observations_observed_idx
  on public.exchange_rate_observations (source_id, observed_at desc) where outcome = 'ok';

-- ---------------------------------------------------------------------------
-- 2) Consolidado diario y estado de la fuente tras cada observación
-- ---------------------------------------------------------------------------
create or replace function app.fx_after_observation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_date date;
begin
  -- Serializa observaciones concurrentes de la misma fuente. FOR NO KEY UPDATE es compatible
  -- con el bloqueo KEY SHARE de la clave ajena de la inserción (evita interbloqueos).
  perform 1 from public.exchange_sources where id = new.source_id for no key update;

  if new.outcome = 'ok' then
    v_date := (new.observed_at at time zone 'Europe/Madrid')::date;
    insert into public.exchange_rate_history
      (source_id, rate_date, open_value, close_value, min_value, max_value, avg_value, observation_count, last_observed_at)
    select new.source_id, v_date,
           (array_agg(o.value order by o.observed_at, o.id))[1],
           (array_agg(o.value order by o.observed_at desc, o.id desc))[1],
           min(o.value), max(o.value), round(avg(o.value), 8), count(*), max(o.observed_at)
      from public.exchange_rate_observations o
     where o.source_id = new.source_id and o.outcome = 'ok'
       and (o.observed_at at time zone 'Europe/Madrid')::date = v_date
    on conflict (source_id, rate_date) do update set
      open_value = excluded.open_value, close_value = excluded.close_value,
      min_value = excluded.min_value, max_value = excluded.max_value, avg_value = excluded.avg_value,
      observation_count = excluded.observation_count, last_observed_at = excluded.last_observed_at;

    update public.exchange_sources s
       set last_attempt_at = now(),
           last_success_at = greatest(coalesce(s.last_success_at, new.observed_at), new.observed_at),
           last_error = null,
           status = case when s.fetch_method = 'manual' then 'manual'::public.fx_source_status
                         else 'available'::public.fx_source_status end
     where s.id = new.source_id;
  else
    update public.exchange_sources s
       set last_attempt_at = now(),
           last_error = left(new.error_message, 500),
           status = case when s.fetch_method = 'manual' then s.status
                         else 'error'::public.fx_source_status end
     where s.id = new.source_id;
  end if;
  return null;
end $$;

create trigger exchange_rate_observations_after_insert
  after insert on public.exchange_rate_observations
  for each row execute function app.fx_after_observation();

-- Última observación válida de una fuente hasta un instante dado
create or replace function app.fx_latest(p_source_id smallint, p_at timestamptz default now())
returns table (value numeric, observed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.value, o.observed_at
    from public.exchange_rate_observations o
   where o.source_id = p_source_id and o.outcome = 'ok' and o.observed_at <= p_at
   order by o.observed_at desc, o.id desc
   limit 1;
$$;

-- ---------------------------------------------------------------------------
-- 3) Carga manual (FX CONTROL) y registro de consultas automáticas
-- ---------------------------------------------------------------------------
create or replace function public.admin_record_fx_observation(
  p_source_code text, p_value numeric, p_observed_at timestamptz, p_note text,
  p_acknowledge_jump boolean default false
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_src public.exchange_sources;
  v_last numeric;
  v_max numeric := app.setting_numeric('fx_max_jump_percent', 20);
  v_note text := nullif(trim(p_note), '');
  v_id bigint;
begin
  perform app.require_staff('fx.manage');
  -- Bloqueo de la fuente: la comprobación de salto se hace contra el último dato real
  select * into v_src from public.exchange_sources where code = p_source_code for no key update;
  if not found then
    raise exception 'Fuente inexistente.' using errcode = 'P0001';
  end if;
  if not v_src.is_enabled then
    raise exception 'La fuente % está deshabilitada.', v_src.name using errcode = 'P0001';
  end if;
  if p_value is null or p_value <= 0 or p_value > 1e9 then
    raise exception 'Valor no válido.' using errcode = '22023';
  end if;
  if p_observed_at is null or p_observed_at > now() + interval '5 minutes'
     or p_observed_at < now() - interval '30 days' then
    raise exception 'La fecha del dato debe estar entre los últimos 30 días y ahora.' using errcode = '22023';
  end if;
  if v_src.fetch_method <> 'manual' and v_note is null then
    raise exception 'Esta fuente se consulta automáticamente: una carga manual exige una nota que la justifique.'
      using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'La nota no puede superar 300 caracteres.' using errcode = '22023';
  end if;

  select l.value into v_last from app.fx_latest(v_src.id, now() + interval '5 minutes') l;
  if v_last is not null and not coalesce(p_acknowledge_jump, false)
     and abs(p_value / v_last - 1) * 100 > v_max then
    raise exception 'JUMP: el valor se desvía más de un % %% del último dato de esta fuente (%). Confirma expresamente.',
      v_max, v_last using errcode = 'P0001';
  end if;

  insert into public.exchange_rate_observations
    (source_id, outcome, value, base_currency, quote_currency, observed_at, method, raw_payload, recorded_by)
  values (v_src.id, 'ok', round(p_value, 8), v_src.base_currency, v_src.quote_currency, p_observed_at, 'manual',
          jsonb_strip_nulls(jsonb_build_object('note', v_note, 'jump_acknowledged',
            case when coalesce(p_acknowledge_jump, false) then true end)),
          auth.uid())
  returning id into v_id;

  perform app.log_event('fx.observation_recorded', 'exchange_rate_observations', v_id::text,
    jsonb_build_object('source', v_src.code, 'value', p_value, 'observed_at', p_observed_at,
                       'previous', v_last, 'jump_acknowledged', coalesce(p_acknowledge_jump, false)));
  return v_id;
end $$;

create or replace function public.admin_update_fx_source(
  p_code text, p_is_enabled boolean, p_refresh_minutes integer, p_stale_minutes integer,
  p_reliability numeric, p_terms_verified boolean, p_notes text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_src public.exchange_sources;
begin
  perform app.require_staff('fx.manage');
  select * into v_src from public.exchange_sources where code = p_code for update;
  if not found then
    raise exception 'Fuente inexistente.' using errcode = 'P0001';
  end if;
  if p_refresh_minutes not between 5 and 10080 or p_stale_minutes not between 15 and 20160 then
    raise exception 'Intervalos fuera de rango (consulta 5-10080 min, antigüedad 15-20160 min).' using errcode = '22023';
  end if;
  if p_reliability not between 0 and 1 then
    raise exception 'La fiabilidad debe estar entre 0 y 1.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_notes, '')) > 500 then
    raise exception 'Las notas no pueden superar 500 caracteres.' using errcode = '22023';
  end if;
  update public.exchange_sources
     set is_enabled = p_is_enabled, refresh_interval_minutes = p_refresh_minutes,
         stale_after_minutes = p_stale_minutes, reliability_score = round(p_reliability, 2),
         terms_verified = p_terms_verified, notes = nullif(trim(p_notes), '')
   where id = v_src.id;
  perform app.log_event('fx.source_updated', 'exchange_sources', v_src.id::text,
    jsonb_build_object('code', p_code, 'enabled', p_is_enabled, 'terms_verified', p_terms_verified,
                       'was_enabled', v_src.is_enabled, 'was_terms_verified', v_src.terms_verified));
end $$;

-- Fuentes automáticas cuya consulta toca (solo servidor)
create or replace function public.system_fx_due_sources()
returns table (code text, adapter_key text)
language sql stable security definer set search_path = '' as $$
  select s.code, s.adapter_key
    from public.exchange_sources s
   where s.is_enabled and s.terms_verified and s.fetch_method <> 'manual'
     and (s.last_attempt_at is null
          or s.last_attempt_at < now() - make_interval(mins => s.refresh_interval_minutes))
   order by s.display_order;
$$;

-- Resultado de una consulta automática (solo servidor). Un salto anómalo se
-- registra como error: el dato no se usa hasta que un administrador lo revise.
create or replace function public.system_record_fx_fetch(
  p_source_code text, p_ok boolean, p_value numeric, p_observed_at timestamptz,
  p_valid_from timestamptz, p_raw jsonb, p_error text
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_src public.exchange_sources;
  v_last numeric;
  v_max numeric := app.setting_numeric('fx_max_jump_percent', 20);
  v_id bigint;
  v_ok boolean := coalesce(p_ok, false);
  v_error text := p_error;
begin
  select * into v_src from public.exchange_sources where code = p_source_code for no key update;
  if not found or v_src.fetch_method = 'manual' then
    raise exception 'Fuente no automatizable: %', p_source_code using errcode = 'P0001';
  end if;
  if v_ok and (p_value is null or p_value <= 0 or p_observed_at is null or p_observed_at > now() + interval '1 day') then
    v_ok := false;
    v_error := 'Respuesta de la fuente sin valor o fecha válidos.';
  end if;
  if v_ok then
    select l.value into v_last from app.fx_latest(v_src.id, now() + interval '1 day') l;
    if v_last is not null and abs(p_value / v_last - 1) * 100 > v_max then
      v_ok := false;
      v_error := format('Valor anómalo %s (último %s, salto > %s %%). Pendiente de revisión manual.', p_value, v_last, v_max);
    end if;
  end if;

  if v_ok then
    -- La misma publicación de la fuente no se duplica
    select o.id into v_id from public.exchange_rate_observations o
     where o.source_id = v_src.id and o.outcome = 'ok' and o.observed_at = p_observed_at and o.value = round(p_value, 8);
    if v_id is not null then
      update public.exchange_sources set last_attempt_at = now(), last_error = null,
             status = 'available' where id = v_src.id;
      return v_id;
    end if;
    insert into public.exchange_rate_observations
      (source_id, outcome, value, base_currency, quote_currency, observed_at, valid_from, method, raw_payload)
    values (v_src.id, 'ok', round(p_value, 8), v_src.base_currency, v_src.quote_currency, p_observed_at,
            p_valid_from, v_src.fetch_method, p_raw)
    returning id into v_id;
  else
    insert into public.exchange_rate_observations
      (source_id, outcome, base_currency, quote_currency, method, error_message, raw_payload)
    values (v_src.id, 'error', v_src.base_currency, v_src.quote_currency, v_src.fetch_method,
            left(coalesce(v_error, 'Error desconocido'), 500),
            case when p_value is not null then jsonb_build_object('value', p_value, 'observed_at', p_observed_at) end)
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- Marca como antiguas las fuentes automáticas sin datos recientes
create or replace function public.run_fx_mark_stale()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  update public.exchange_sources s set status = 'stale'
   where s.fetch_method <> 'manual' and s.status = 'available'
     and s.last_success_at < now() - make_interval(mins => s.stale_after_minutes);
  get diagnostics n = row_count;
  return n;
end $$;

-- Vista de FX CONTROL: último dato, antigüedad y variación por fuente
create or replace function public.admin_fx_overview()
returns table (
  code text, name text, kind text, base_currency public.currency_code, quote_currency public.currency_code,
  fetch_method public.fx_fetch_method, status public.fx_source_status, is_enabled boolean, terms_verified boolean,
  refresh_interval_minutes integer, stale_after_minutes integer, reliability_score numeric, notes text, docs_url text,
  last_value numeric, last_observed_at timestamptz, previous_value numeric, change_percent numeric,
  last_attempt_at timestamptz, last_error text, is_stale boolean
) language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_staff('fx.read');
  return query
  select s.code, s.name, s.kind, s.base_currency, s.quote_currency, s.fetch_method, s.status, s.is_enabled,
         s.terms_verified, s.refresh_interval_minutes, s.stale_after_minutes, s.reliability_score, s.notes, s.docs_url,
         l.value, l.observed_at, p.value,
         case when p.value is not null and l.value is not null then round((l.value / p.value - 1) * 100, 2) end,
         s.last_attempt_at, s.last_error,
         (l.observed_at is not null and l.observed_at < now() - make_interval(mins => s.stale_after_minutes))
    from public.exchange_sources s
    left join lateral app.fx_latest(s.id, now() + interval '1 day') l on true
    left join lateral (
      select o.value from public.exchange_rate_observations o
       where o.source_id = s.id and o.outcome = 'ok' and o.observed_at < l.observed_at
       order by o.observed_at desc, o.id desc limit 1
    ) p on true
   order by s.display_order, s.id;
end $$;

-- ---------------------------------------------------------------------------
-- 4) Informe diario de divisas (08:00 Europe/Madrid)
-- ---------------------------------------------------------------------------
create or replace function app.build_daily_fx_report(p_date date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
           'currency', c.source_currency, 'rate', c.rate, 'reference_rate', c.reference_rate,
           'reference_source', s.name, 'margin_percent', c.margin_percent, 'activated_at', c.activated_at)
         order by c.source_currency), '[]'::jsonb)
    into v_commercial
    from public.commercial_rates c
    left join public.exchange_sources s on s.id = c.reference_source_id
   where c.status = 'active';

  -- Tasas propuestas (solo propuesta: requieren creación y activación manual)
  foreach v_cur in array array['EUR', 'USD'] loop
    select * into v_src from public.exchange_sources where code = v_cfg -> v_cur ->> 'source';
    v_margin := coalesce((v_cfg -> v_cur ->> 'margin_percent')::numeric, 3);
    select rate into v_active from public.commercial_rates
     where source_currency = v_cur::public.source_currency and status = 'active';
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
      select jsonb_agg(jsonb_build_object('currency', t.cur, 'send_volume', t.vol, 'ves_paid', t.ves,
                                          'fees', t.fees, 'fx_margin', t.margin) order by t.cur)
        from (select o.source_currency as cur, sum(o.send_amount) as vol, sum(o.receive_amount_ves) as ves,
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
end $$;

-- Los informes no se borran (histórico)
create trigger daily_fx_reports_no_delete before delete on public.daily_fx_reports
  for each row execute function app.forbid_mutation();

create or replace function app.generate_daily_report(p_date date, p_actor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existing public.daily_fx_reports;
  v_summary jsonb;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('daily_fx_report:' || p_date::text));
  select * into v_existing from public.daily_fx_reports where report_date = p_date for update;
  if found and v_existing.status = 'sent' then
    raise exception 'El informe del % ya se envió y no se regenera.', p_date using errcode = 'P0001';
  end if;
  v_summary := app.build_daily_fx_report(p_date);
  insert into public.daily_fx_reports (report_date, status, generated_at, summary, proposed_rate_eur, proposed_rate_usd,
                                       pdf_storage_path, error)
  values (p_date, 'generated', now(), v_summary,
          (v_summary #>> '{proposals,EUR,rate}')::numeric, (v_summary #>> '{proposals,USD,rate}')::numeric, null, null)
  on conflict (report_date) do update set
    status = 'generated', generated_at = now(), summary = excluded.summary,
    proposed_rate_eur = excluded.proposed_rate_eur, proposed_rate_usd = excluded.proposed_rate_usd,
    pdf_storage_path = null, error = null
  returning id into v_id;
  perform app.log_event('report.generated', 'daily_fx_reports', v_id::text,
    jsonb_build_object('date', p_date, 'actor', p_actor, 'regenerated', v_existing.id is not null,
                       'proposed_eur', v_summary #>> '{proposals,EUR,rate}', 'proposed_usd', v_summary #>> '{proposals,USD,rate}'));
  return v_id;
end $$;

create or replace function public.admin_generate_daily_report(p_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('reports.manage');
  if p_date is null or p_date > (now() at time zone 'Europe/Madrid')::date or p_date < date '2026-01-01' then
    raise exception 'Fecha de informe no válida.' using errcode = '22023';
  end if;
  return app.generate_daily_report(p_date, auth.uid());
end $$;

-- Autoriza un envío manual desde el Back Office y devuelve los destinatarios
create or replace function public.admin_request_report_send(p_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v_r public.daily_fx_reports;
  v_to text[];
begin
  perform app.require_staff('reports.manage');
  select * into v_r from public.daily_fx_reports where id = p_id;
  if not found then
    raise exception 'Informe inexistente.' using errcode = 'P0001';
  end if;
  if v_r.status not in ('generated', 'sent', 'failed') or v_r.summary is null then
    raise exception 'El informe aún no está generado.' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(e), '{}') into v_to
    from jsonb_array_elements_text(coalesce((select value from public.platform_settings where key = 'report_recipients'), '[]')) e;
  if cardinality(v_to) = 0 then
    raise exception 'No hay destinatarios configurados para el informe.' using errcode = 'P0001';
  end if;
  perform app.log_event('report.send_requested', 'daily_fx_reports', p_id::text,
    jsonb_build_object('date', v_r.report_date, 'recipients', cardinality(v_to)));
  return v_to;
end $$;

create or replace function public.admin_set_report_recipients(p_emails text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  e text;
  v_clean text[] := '{}';
begin
  perform app.require_staff('reports.manage');
  if cardinality(coalesce(p_emails, '{}')) > 10 then
    raise exception 'Máximo 10 destinatarios.' using errcode = '22023';
  end if;
  foreach e in array coalesce(p_emails, '{}') loop
    e := lower(trim(e));
    continue when e = '';
    if e !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' or char_length(e) > 254 then
      raise exception 'Correo no válido: %', e using errcode = '22023';
    end if;
    if not e = any (v_clean) then
      v_clean := v_clean || e;
    end if;
  end loop;
  update public.platform_settings set value = to_jsonb(v_clean) where key = 'report_recipients';
  perform app.log_event('report.recipients_updated', 'platform_settings', 'report_recipients',
    jsonb_build_object('count', cardinality(v_clean)));
end $$;

create or replace function public.admin_set_rate_proposal(p_currency text, p_source_code text, p_margin numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_cfg jsonb;
begin
  perform app.require_staff('rates.manage');
  if p_currency not in ('EUR', 'USD') then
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

-- Funciones del programador (solo servidor)
create or replace function public.system_daily_report_due()
returns date language plpgsql stable security definer set search_path = '' as $$
declare
  v_cfg jsonb := coalesce((select value from public.platform_settings where key = 'report_schedule'),
                          '{"local_time": "08:00", "timezone": "Europe/Madrid"}'::jsonb);
  v_tz text := coalesce(v_cfg ->> 'timezone', 'Europe/Madrid');
  v_local timestamp := now() at time zone v_tz;
  v_r public.daily_fx_reports;
begin
  if v_local::time < coalesce((v_cfg ->> 'local_time')::time, time '08:00') then
    return null;
  end if;
  select * into v_r from public.daily_fx_reports where report_date = v_local::date;
  if not found then
    return v_local::date;
  end if;
  -- Reintento de un informe fallido o sin PDF como máximo cada 15 minutos (hasta las 20:00).
  -- La ausencia de proveedor de correo o de destinatarios no se reintenta: queda anotada.
  if v_r.status in ('pending', 'failed') or (v_r.status = 'generated' and v_r.pdf_storage_path is null) then
    if v_r.updated_at < now() - interval '15 minutes' and v_local::time < time '20:00' then
      return v_local::date;
    end if;
  end if;
  return null;
end $$;

create or replace function public.system_generate_daily_report(p_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_r public.daily_fx_reports;
begin
  select * into v_r from public.daily_fx_reports where report_date = p_date;
  if found and v_r.status in ('generated', 'sent') then
    -- Ya generado: el programador solo completa PDF y envío
    update public.daily_fx_reports set updated_at = now() where id = v_r.id;
    return v_r.id;
  end if;
  return app.generate_daily_report(p_date, null);
end $$;

create or replace function public.system_set_report_pdf(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_path !~ '^[0-9]{4}/[0-9]{2}/informe-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9a-f]{8}\.pdf$' then
    raise exception 'Ruta de informe no válida.' using errcode = '22023';
  end if;
  update public.daily_fx_reports set pdf_storage_path = p_path where id = p_id;
end $$;

create or replace function public.system_mark_report_sent(p_id uuid, p_recipients text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.daily_fx_reports
     set status = 'sent', emailed_to = p_recipients, emailed_at = now(), error = null
   where id = p_id;
  perform app.log_event('report.sent', 'daily_fx_reports', p_id::text,
    jsonb_build_object('recipients', cardinality(p_recipients)));
end $$;

create or replace function public.system_mark_report_failed(p_id uuid, p_error text, p_keep_status boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.daily_fx_reports
     set error = left(p_error, 500),
         status = case when status = 'sent' or coalesce(p_keep_status, false) then status else 'failed' end
   where id = p_id;
  perform app.log_event(case when coalesce(p_keep_status, false) then 'report.send_pending' else 'report.failed' end,
    'daily_fx_reports', p_id::text, jsonb_build_object('error', left(p_error, 200)));
end $$;

-- ---------------------------------------------------------------------------
-- 5) Public Rate Sharing
-- ---------------------------------------------------------------------------
alter table public.public_rate_publications
  add column if not exists disabled_reason text;

-- Corrección: «old is not null» es falso si cualquier columna de la fila es nula, por lo que
-- la protección del contenido aprobado no se aplicaba. Se usa TG_OP.
create or replace function app.guard_publication_content()
returns trigger language plpgsql as $$
declare
  k text;
begin
  for k in select jsonb_object_keys(new.content) loop
    if k not in ('generated_at', 'indicators', 'commercial_rates', 'note', 'valid_until') then
      raise exception 'Campo no autorizado en publicación pública: %', k using errcode = 'P0001';
    end if;
  end loop;
  if tg_op = 'UPDATE' then
    if old.status in ('approved', 'active', 'disabled', 'expired')
       and (new.content, new.title, new.slug) is distinct from (old.content, old.title, old.slug) then
      raise exception 'Una publicación aprobada no se modifica: cree una nueva.' using errcode = 'P0001';
    end if;
    if old.status in ('disabled', 'expired') and new.status <> old.status then
      raise exception 'Una publicación desactivada o caducada no se reactiva.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger public_rate_publications_no_delete before delete on public.public_rate_publications
  for each row execute function app.forbid_mutation();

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
    select coalesce(jsonb_agg(jsonb_build_object('currency', c.source_currency, 'rate', c.rate,
                                                 'since', c.activated_at) order by c.source_currency), '[]'::jsonb)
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

create or replace function public.admin_set_publication_status(p_id uuid, p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_p public.public_rate_publications;
  v_four_eyes boolean := coalesce((select (value #>> '{}')::boolean from public.platform_settings
                                    where key = 'publication_four_eyes'), false);
begin
  perform app.require_staff('publications.approve');
  select * into v_p from public.public_rate_publications where id = p_id for update;
  if not found then
    raise exception 'Publicación inexistente.' using errcode = 'P0001';
  end if;
  if p_action = 'approve' then
    if v_p.status <> 'draft' then
      raise exception 'Solo se aprueban borradores.' using errcode = 'P0001';
    end if;
    if v_four_eyes and v_p.created_by = auth.uid() then
      raise exception 'Doble control activo: la aprobación debe hacerla otra persona.' using errcode = '42501';
    end if;
    if v_p.expires_at <= now() then
      raise exception 'La publicación ya ha caducado: prepara una nueva.' using errcode = 'P0001';
    end if;
    update public.public_rate_publications
       set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_id;
  elsif p_action = 'activate' then
    if v_p.status <> 'approved' then
      raise exception 'Solo se activan publicaciones aprobadas.' using errcode = 'P0001';
    end if;
    if v_p.expires_at <= now() then
      raise exception 'La publicación ya ha caducado: prepara una nueva.' using errcode = 'P0001';
    end if;
    update public.public_rate_publications set status = 'active' where id = p_id;
  elsif p_action = 'disable' then
    if v_p.status in ('disabled', 'expired') then
      raise exception 'La publicación ya no está visible.' using errcode = 'P0001';
    end if;
    if coalesce(char_length(trim(p_reason)), 0) < 5 then
      raise exception 'Indica el motivo (mín. 5 caracteres).' using errcode = 'P0001';
    end if;
    update public.public_rate_publications
       set status = 'disabled', disabled_by = auth.uid(), disabled_at = now(), disabled_reason = trim(p_reason)
     where id = p_id;
  else
    raise exception 'Acción no válida.' using errcode = '22023';
  end if;
  perform app.log_event('publication.' || p_action, 'public_rate_publications', p_id::text,
    jsonb_strip_nulls(jsonb_build_object('reason', nullif(trim(p_reason), ''))));
end $$;

create or replace function public.run_expire_publications()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  update public.public_rate_publications set status = 'expired'
   where status in ('draft', 'approved', 'active') and expires_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Lectura pública (la invoca el servidor con la clave de sistema). Registra la visita
-- con la IP ya resumida (HMAC) en servidor: nunca se guarda la IP en claro.
create or replace function public.system_view_publication(
  p_slug text, p_ip_hash text, p_user_agent text, p_referrer text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_p public.public_rate_publications;
begin
  if p_slug !~ '^[0-9a-f]{18}$' then
    return null;
  end if;
  select * into v_p from public.public_rate_publications
   where slug = p_slug and status = 'active' and expires_at > now();
  if not found then
    return null;
  end if;
  -- Una visita por huella y hora como máximo (evita inflar el contador)
  if not exists (select 1 from public.public_rate_publication_views
                  where publication_id = v_p.id and ip_hash = p_ip_hash and viewed_at > now() - interval '1 hour') then
    insert into public.public_rate_publication_views (publication_id, ip_hash, user_agent, referrer)
    values (v_p.id, left(p_ip_hash, 64), left(p_user_agent, 300), left(p_referrer, 300));
    update public.public_rate_publications set view_count = view_count + 1 where id = v_p.id;
  end if;
  return jsonb_build_object('title', v_p.title, 'content', v_p.content, 'expires_at', v_p.expires_at,
                            'approved_at', v_p.approved_at);
end $$;

-- ---------------------------------------------------------------------------
-- 6) Permisos de ejecución
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.admin_record_fx_observation(text, numeric, timestamptz, text, boolean)',
    'public.admin_update_fx_source(text, boolean, integer, integer, numeric, boolean, text)',
    'public.admin_fx_overview()',
    'public.admin_generate_daily_report(date)',
    'public.admin_request_report_send(uuid)',
    'public.admin_set_report_recipients(text[])',
    'public.admin_set_rate_proposal(text, text, numeric)',
    'public.admin_create_publication(text, text[], boolean, text, integer)',
    'public.admin_set_publication_status(uuid, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'public.system_fx_due_sources()',
    'public.system_record_fx_fetch(text, boolean, numeric, timestamptz, timestamptz, jsonb, text)',
    'public.run_fx_mark_stale()',
    'public.system_daily_report_due()',
    'public.system_generate_daily_report(date)',
    'public.system_set_report_pdf(uuid, text)',
    'public.system_mark_report_sent(uuid, text[])',
    'public.system_mark_report_failed(uuid, text, boolean)',
    'public.run_expire_publications()',
    'public.system_view_publication(text, text, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
revoke all on function app.fx_after_observation() from public, anon, authenticated;
revoke all on function app.fx_latest(smallint, timestamptz) from public, anon, authenticated;
revoke all on function app.build_daily_fx_report(date) from public, anon, authenticated;
revoke all on function app.generate_daily_report(date, uuid) from public, anon, authenticated;
