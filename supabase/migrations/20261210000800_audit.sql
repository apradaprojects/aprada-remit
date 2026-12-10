-- =============================================================================
-- APRADA REMIT · 0008 · Registro de auditoría (append-only)
-- Quién (auth.uid() o actor de sistema), cuándo, qué cambió. Los campos cifrados se ocultan.
-- =============================================================================

create table public.audit_logs (
  id             bigint generated always as identity primary key,
  occurred_at    timestamptz not null default now(),
  actor_id       uuid,
  actor_kind     text not null check (actor_kind in ('user', 'staff', 'system')),
  action         text not null,           -- INSERT/UPDATE/DELETE o evento de negocio (orders.funds_confirmed…)
  entity_table   text,
  entity_id      text,
  old_data       jsonb,
  new_data       jsonb,
  changed_fields text[],
  context        jsonb not null default '{}'::jsonb
);
create index audit_logs_entity_idx on public.audit_logs (entity_table, entity_id, occurred_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, occurred_at desc);
create index audit_logs_time_idx on public.audit_logs (occurred_at desc);
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function app.forbid_mutation();

create or replace function app.current_actor()
returns uuid language sql stable set search_path = '' as $$
  select coalesce(auth.uid(), nullif(current_setting('app.actor_id', true), '')::uuid);
$$;

create or replace function app.redact(p jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(
           key,
           case when key ~ '(_enc|_hash)$' then to_jsonb('[cifrado]'::text) else value end), '{}'::jsonb)
  from jsonb_each(p);
$$;

create or replace function app.log_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then app.redact(to_jsonb(old)) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then app.redact(to_jsonb(new)) end;
  v_changed text[];
  v_actor uuid := app.current_actor();
begin
  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key) into v_changed
    from jsonb_each(v_new) n
    where n.key not in ('updated_at', 'row_version')
      and n.value is distinct from (v_old -> n.key);
    if v_changed is null then
      return null;  -- sin cambios reales
    end if;
  end if;

  insert into public.audit_logs (actor_id, actor_kind, action, entity_table, entity_id,
                                 old_data, new_data, changed_fields)
  values (v_actor,
          case when v_actor is null then 'system'
               when app.is_staff(v_actor) then 'staff' else 'user' end,
          tg_op, tg_table_name,
          coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'user_id', v_old ->> 'user_id',
                   v_new ->> 'key', v_old ->> 'key', v_new ->> 'code', v_old ->> 'code'),
          v_old, v_new, v_changed);
  return null;
end $$;

-- Evento de negocio explícito (lo invocan las funciones financieras)
create or replace function app.log_event(p_action text, p_table text, p_id text, p_context jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.current_actor();
begin
  insert into public.audit_logs (actor_id, actor_kind, action, entity_table, entity_id, context)
  values (v_actor,
          case when v_actor is null then 'system'
               when app.is_staff(v_actor) then 'staff' else 'user' end,
          p_action, p_table, p_id, coalesce(p_context, '{}'::jsonb));
end $$;

-- Tablas auditadas
do $$
declare
  t text;
begin
  foreach t in array array[
    'users', 'user_profiles', 'identity_verifications', 'staff_role_assignments',
    'admin_role_permissions', 'beneficiaries', 'beneficiary_accounts', 'exchange_sources',
    'commercial_rates', 'fees', 'quotes', 'remittance_orders', 'payment_proofs', 'payout_proofs',
    'bank_accounts', 'treasury_movements', 'liquidity_reservations', 'ledger_transactions',
    'public_rate_publications', 'incidents', 'platform_settings', 'daily_fx_reports'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function app.log_change()', t || '_audit', t);
  end loop;
end $$;
