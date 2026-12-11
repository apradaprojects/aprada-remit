-- =============================================================================
-- APRADA REMIT · Fase 6 · Seguridad
--  1) Mínimo privilegio en funciones internas
--  2) Límite de peticiones compartido entre instancias (en Postgres)
--  3) Alertas de riesgo / fraude con bloqueo del pago hasta su revisión
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) Funciones internas: nadie las invoca directamente salvo el propietario.
--    (Las funciones de disparador no necesitan EXECUTE del usuario que dispara.)
--    Se mantienen solo las que usan las políticas RLS y las vistas security_invoker:
--    staff_can, is_staff y bank_account_balance.
-- ---------------------------------------------------------------------------
-- (aplicado al final de la migración, tras crear las funciones nuevas)

-- ---------------------------------------------------------------------------
-- 2) Límite de peticiones (ventana deslizante aproximada con dos ventanas fijas).
--    Clave ya resumida con HMAC en servidor: nunca IP ni correo en claro.
-- ---------------------------------------------------------------------------
create table app.rate_limit_buckets (
  bucket       text not null,
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (bucket, window_start)
);
revoke all on app.rate_limit_buckets from public, anon, authenticated;

create or replace function public.system_rate_limit(p_scope text, p_key_hash text, p_limit integer, p_window_seconds integer)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_epoch numeric := extract(epoch from v_now);
  v_start timestamptz := to_timestamp(floor(v_epoch / p_window_seconds) * p_window_seconds);
  v_elapsed numeric := v_epoch - extract(epoch from v_start);
  v_bucket text := p_scope || ':' || p_key_hash;
  v_hits integer;
  v_prev integer;
  v_est numeric;
begin
  if p_scope !~ '^[a-z_]{2,30}$' or p_key_hash !~ '^[0-9a-f]{16,64}$'
     or p_limit not between 1 and 100000 or p_window_seconds not between 1 and 86400 then
    raise exception 'Parámetros de límite no válidos.' using errcode = '22023';
  end if;
  insert into app.rate_limit_buckets as b (bucket, window_start, hits) values (v_bucket, v_start, 1)
  on conflict (bucket, window_start) do update set hits = b.hits + 1
  returning b.hits into v_hits;
  select b.hits into v_prev from app.rate_limit_buckets b
   where b.bucket = v_bucket and b.window_start = v_start - make_interval(secs => p_window_seconds);
  v_est := v_hits + coalesce(v_prev, 0) * (1 - v_elapsed / p_window_seconds);
  allowed := v_est <= p_limit;
  remaining := greatest(0, floor(p_limit - v_est))::integer;
  retry_after_seconds := case when allowed then 0 else greatest(1, ceil(p_window_seconds - v_elapsed))::integer end;
  return next;
end $$;

create or replace function public.run_rate_limit_cleanup()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  delete from app.rate_limit_buckets where window_start < now() - interval '2 days';
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Alertas de riesgo
-- ---------------------------------------------------------------------------
create type public.risk_severity as enum ('low', 'medium', 'high');
create type public.risk_status as enum ('open', 'dismissed', 'confirmed');

insert into public.platform_settings (key, value, description) values
  ('risk_rules', '{"velocity_orders_1h": 3, "structuring_share_24h": 0.8, "new_account_hours": 24, "new_account_amount": 1000, "new_beneficiary_minutes": 60, "new_beneficiary_amount": 1500, "cancellations_7d": 3}',
   'Umbrales de las reglas de riesgo (revisables por el responsable de cumplimiento)')
on conflict (key) do nothing;

create table public.risk_alerts (
  id           uuid primary key default gen_random_uuid(),
  reference    text not null unique default app.generate_reference('RSK'),
  rule         text not null check (rule ~ '^[a-z_]{3,40}$'),
  severity     public.risk_severity not null,
  status       public.risk_status not null default 'open',
  user_id      uuid references public.users (id),
  order_id     uuid references public.remittance_orders (id),
  summary      text not null check (char_length(summary) <= 300),
  details      jsonb not null default '{}'::jsonb,
  dedupe_key   text not null unique,
  created_at   timestamptz not null default now(),
  reviewed_by  uuid references public.users (id),
  reviewed_at  timestamptz,
  review_note  text,
  incident_id  uuid references public.incidents (id),
  check (status = 'open' or (reviewed_by is not null and reviewed_at is not null and review_note is not null))
);
create index risk_alerts_open_idx on public.risk_alerts (status, severity, created_at desc);
create index risk_alerts_order_idx on public.risk_alerts (order_id);
create index risk_alerts_user_idx on public.risk_alerts (user_id);

alter table public.risk_alerts enable row level security;
alter table public.risk_alerts force row level security;
grant select on public.risk_alerts to authenticated;
create policy risk_alerts_read on public.risk_alerts for select to authenticated using (app.staff_can('risk.read'));

-- Inmutable salvo la revisión (una sola vez) y la vinculación a incidencia
create or replace function app.guard_risk_alert()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Las alertas de riesgo no se borran.' using errcode = 'P0001';
  end if;
  if (new.rule, new.severity, new.user_id, new.order_id, new.summary, new.details, new.dedupe_key, new.created_at)
     is distinct from (old.rule, old.severity, old.user_id, old.order_id, old.summary, old.details, old.dedupe_key, old.created_at) then
    raise exception 'El contenido de una alerta no se modifica.' using errcode = 'P0001';
  end if;
  if old.status <> 'open' and new.status is distinct from old.status then
    raise exception 'La alerta ya fue revisada.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger risk_alerts_guard before update or delete on public.risk_alerts
  for each row execute function app.guard_risk_alert();
create trigger risk_alerts_audit after insert or update or delete on public.risk_alerts
  for each row execute function app.log_change();

create or replace function app.raise_risk_alert(
  p_rule text, p_severity public.risk_severity, p_user uuid, p_order uuid, p_summary text, p_details jsonb, p_dedupe text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.risk_alerts (rule, severity, user_id, order_id, summary, details, dedupe_key)
  values (p_rule, p_severity, p_user, p_order, left(p_summary, 300), coalesce(p_details, '{}'::jsonb), p_dedupe)
  on conflict (dedupe_key) do nothing;
end $$;

-- Reglas sobre una orden nueva
create or replace function app.evaluate_order_risk()
returns trigger language plpgsql security definer set search_path = '' as $$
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

  -- Cuenta de destino compartida por clientes distintos (posible cuenta mula)
  select * into v_acc from public.beneficiary_accounts where id = new.beneficiary_account_id;
  select count(distinct b.user_id) into v_shared
    from public.beneficiary_accounts a join public.beneficiaries b on b.id = a.beneficiary_id
   where b.user_id <> new.user_id
     and ((v_acc.account_number_hash is not null and a.account_number_hash = v_acc.account_number_hash)
          or (v_acc.pago_movil_phone is not null and a.pago_movil_phone = v_acc.pago_movil_phone and a.bank_code = v_acc.bank_code));
  if v_shared > 0 then
    perform app.raise_risk_alert('shared_payout_account', 'high', new.user_id, new.id,
      format('La cuenta de destino figura también en beneficiarios de %s cliente(s) distinto(s).', v_shared),
      jsonb_build_object('other_clients', v_shared, 'last4', coalesce(v_acc.account_last4, right(v_acc.pago_movil_phone, 4))),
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
create trigger remittance_orders_risk after insert on public.remittance_orders
  for each row execute function app.evaluate_order_risk();

-- Eventos de seguridad ya auditados que generan alerta (comprobante reutilizado, documento duplicado)
create or replace function app.risk_from_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.remittance_orders;
begin
  if new.action = 'proof.duplicate_hash' then
    select * into v_order from public.remittance_orders where id::text = new.entity_id;
    perform app.raise_risk_alert('duplicate_payment_proof', 'high', v_order.user_id, v_order.id,
      'Se intentó adjuntar un comprobante ya usado en otra operación.',
      jsonb_build_object('audit_id', new.id), 'dup_proof:' || new.id);
  elsif new.action = 'kyc.duplicate_document' then
    perform app.raise_risk_alert('duplicate_identity_document', 'high', new.entity_id::uuid, null,
      'Se intentó registrar un documento de identidad que ya pertenece a otro cliente.',
      jsonb_build_object('audit_id', new.id), 'dup_doc:' || new.id);
  end if;
  return null;
end $$;
create trigger audit_logs_risk after insert on public.audit_logs
  for each row when (new.action in ('proof.duplicate_hash', 'kyc.duplicate_document'))
  execute function app.risk_from_audit();

-- Bloqueo: no se aprueba ni registra el pago con una alerta alta abierta o confirmada
create or replace function app.guard_risk_hold()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_ref text;
begin
  if new.status in ('pending_payout', 'payout_sent') and new.status is distinct from old.status then
    select reference into v_ref from public.risk_alerts
     where status in ('open', 'confirmed') and severity = 'high'
       and (order_id = new.id or (order_id is null and user_id = new.user_id))
     order by created_at limit 1;
    if v_ref is not null then
      raise exception 'RISK_HOLD: pago bloqueado por la alerta de riesgo % hasta su revisión.', v_ref using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger remittance_orders_risk_hold before update of status on public.remittance_orders
  for each row execute function app.guard_risk_hold();

-- Revisión por el personal (risk.manage + MFA)
create or replace function public.admin_review_risk_alert(
  p_id uuid, p_decision public.risk_status, p_note text, p_open_incident boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_a public.risk_alerts;
  v_note text := nullif(trim(p_note), '');
  v_inc uuid;
begin
  perform app.require_staff('risk.manage');
  if p_decision not in ('dismissed', 'confirmed') then
    raise exception 'Decisión no válida.' using errcode = '22023';
  end if;
  if coalesce(char_length(v_note), 0) < 10 or char_length(v_note) > 1000 then
    raise exception 'Explica la revisión (entre 10 y 1000 caracteres).' using errcode = 'P0001';
  end if;
  select * into v_a from public.risk_alerts where id = p_id for update;
  if not found then
    raise exception 'Alerta inexistente.' using errcode = 'P0001';
  end if;
  if v_a.status <> 'open' then
    raise exception 'La alerta ya fue revisada.' using errcode = 'P0001';
  end if;
  if coalesce(p_open_incident, false) then
    insert into public.incidents (order_id, user_id, severity, category, title, description, opened_by, assigned_to)
    values (v_a.order_id, v_a.user_id, case v_a.severity when 'high' then 'high' when 'medium' then 'medium' else 'low' end::public.incident_severity,
            'fraud', left('Riesgo ' || v_a.reference || ': ' || v_a.summary, 120), v_note, auth.uid(), auth.uid())
    returning id into v_inc;
    insert into public.incident_events (incident_id, kind, body, to_status, created_by)
    values (v_inc, 'opened', v_note, 'open', auth.uid());
  end if;
  update public.risk_alerts
     set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note, incident_id = v_inc
   where id = p_id;
  perform app.log_event('risk.' || p_decision::text, 'risk_alerts', p_id::text,
    jsonb_build_object('rule', v_a.rule, 'severity', v_a.severity, 'incident', v_inc));
  return v_inc;
end $$;

-- ---------------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------------
revoke all on function public.admin_review_risk_alert(uuid, public.risk_status, text, boolean) from public, anon;
grant execute on function public.admin_review_risk_alert(uuid, public.risk_status, text, boolean) to authenticated, service_role;
revoke all on function public.system_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.system_rate_limit(text, text, integer, integer) to service_role;
revoke all on function public.run_rate_limit_cleanup() from public, anon, authenticated;
grant execute on function public.run_rate_limit_cleanup() to service_role;
revoke all on function app.raise_risk_alert(text, public.risk_severity, uuid, uuid, text, jsonb, text) from public, anon, authenticated;
revoke all on function app.evaluate_order_risk() from public, anon, authenticated;
revoke all on function app.risk_from_audit() from public, anon, authenticated;
revoke all on function app.guard_risk_hold() from public, anon, authenticated;

-- Mínimo privilegio en «app» (incluye las funciones creadas arriba)
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.staff_can(text), app.is_staff(uuid), app.bank_account_balance(uuid) to authenticated, service_role;
-- Las funciones que se creen en el futuro en «app» tampoco serán invocables por defecto
alter default privileges in schema app revoke execute on functions from public;
