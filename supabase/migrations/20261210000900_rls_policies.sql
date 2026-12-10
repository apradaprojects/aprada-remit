-- =============================================================================
-- APRADA REMIT · 0009 · Row Level Security, privilegios y RPC de administración de roles
--
-- Modelo:
--  · anon: sin acceso directo a tablas (lo público se sirve desde el servidor).
--  · authenticated: SOLO LECTURA filtrada por RLS, salvo columnas concretas de su perfil
--    y marcar notificaciones como leídas. Toda escritura de negocio pasa por funciones
--    RPC SECURITY DEFINER que validan permisos (y MFA para personal) o por el servidor.
--  · service_role: procesos de sistema (cron, informes). Nunca expuesto al navegador.
-- =============================================================================

-- 1) Privilegios base -----------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon;

grant select on all tables in schema public to authenticated;
grant update (first_name, last_name, phone, country_of_residence, address_line1, address_line2,
              city, postal_code, region, preferred_locale)
  on public.user_profiles to authenticated;
grant update (read_at) on public.notifications to authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema app to service_role;

-- 2) Activar RLS en todas las tablas -------------------------------------------
do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- 3) Políticas ---------------------------------------------------------------
-- Ajustes y catálogos
create policy platform_settings_staff_read on public.platform_settings
  for select to authenticated using (app.staff_can('settings.manage') or app.staff_can('dashboard.read'));
create policy ve_banks_read on public.ve_banks for select to authenticated using (true);

-- Usuarios y perfiles
create policy users_self_read on public.users
  for select to authenticated using (id = auth.uid() or app.staff_can('clients.read'));
create policy user_profiles_self_read on public.user_profiles
  for select to authenticated using (user_id = auth.uid() or app.staff_can('clients.read'));
create policy user_profiles_self_update on public.user_profiles
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy identity_verifications_read on public.identity_verifications
  for select to authenticated using (user_id = auth.uid() or app.staff_can('kyc.review'));

-- Roles y permisos: el personal ve su propio catálogo; la gestión exige staff.read
create policy admin_roles_read on public.admin_roles
  for select to authenticated using (app.is_staff());
create policy admin_permissions_read on public.admin_permissions
  for select to authenticated using (app.is_staff());
create policy admin_role_permissions_read on public.admin_role_permissions
  for select to authenticated using (app.is_staff());
create policy staff_role_assignments_read on public.staff_role_assignments
  for select to authenticated using (user_id = auth.uid() or app.staff_can('staff.read'));

-- Beneficiarios
create policy beneficiaries_read on public.beneficiaries
  for select to authenticated using (user_id = auth.uid() or app.staff_can('beneficiaries.read'));
create policy beneficiary_accounts_read on public.beneficiary_accounts
  for select to authenticated using (
    exists (select 1 from public.beneficiaries b where b.id = beneficiary_id and b.user_id = auth.uid())
    or app.staff_can('beneficiaries.read'));

-- Indicadores y tasas
create policy exchange_sources_read on public.exchange_sources
  for select to authenticated using (app.staff_can('fx.read'));
create policy exchange_rate_observations_read on public.exchange_rate_observations
  for select to authenticated using (app.staff_can('fx.read'));
create policy exchange_rate_history_read on public.exchange_rate_history
  for select to authenticated using (app.staff_can('fx.read'));
create policy fees_read on public.fees
  for select to authenticated using (app.staff_can('rates.read'));
create policy commercial_rates_read on public.commercial_rates
  for select to authenticated using (app.staff_can('rates.read'));

-- Cotizaciones, órdenes y comprobantes
create policy quotes_read on public.quotes
  for select to authenticated using (user_id = auth.uid() or app.staff_can('orders.read'));
create policy remittance_orders_read on public.remittance_orders
  for select to authenticated using (user_id = auth.uid() or app.staff_can('orders.read'));
create policy order_status_history_read on public.order_status_history
  for select to authenticated using (
    exists (select 1 from public.remittance_orders o where o.id = order_id and o.user_id = auth.uid())
    or app.staff_can('orders.read'));
create policy payment_proofs_read on public.payment_proofs
  for select to authenticated using (uploaded_by = auth.uid() or app.staff_can('orders.read'));
create policy payout_proofs_read on public.payout_proofs
  for select to authenticated using (
    exists (select 1 from public.remittance_orders o where o.id = order_id and o.user_id = auth.uid())
    or app.staff_can('orders.read'));
create policy commissions_read on public.commissions
  for select to authenticated using (app.staff_can('ledger.read'));
create policy idempotency_keys_none on public.idempotency_keys
  for select to authenticated using (false);

-- Tesorería y contabilidad: solo personal autorizado
create policy bank_accounts_read on public.bank_accounts
  for select to authenticated using (app.staff_can('treasury.read'));
create policy treasury_movements_read on public.treasury_movements
  for select to authenticated using (app.staff_can('treasury.read'));
create policy liquidity_reservations_read on public.liquidity_reservations
  for select to authenticated using (app.staff_can('treasury.read'));
create policy ledger_accounts_read on public.ledger_accounts
  for select to authenticated using (app.staff_can('ledger.read'));
create policy ledger_transactions_read on public.ledger_transactions
  for select to authenticated using (app.staff_can('ledger.read'));
create policy ledger_entries_read on public.ledger_entries
  for select to authenticated using (app.staff_can('ledger.read'));

-- Comunicación, informes y publicaciones
create policy notifications_self_read on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy notifications_self_mark_read on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy daily_fx_reports_read on public.daily_fx_reports
  for select to authenticated using (app.staff_can('reports.read'));
create policy public_rate_publications_read on public.public_rate_publications
  for select to authenticated using (app.staff_can('publications.read'));
create policy public_rate_publication_views_read on public.public_rate_publication_views
  for select to authenticated using (app.staff_can('publications.read'));
create policy incidents_read on public.incidents
  for select to authenticated using (app.staff_can('incidents.read'));
create policy audit_logs_read on public.audit_logs
  for select to authenticated using (app.staff_can('audit.read'));

-- La vista de saldos hereda RLS (security_invoker)
grant select on public.bank_account_balances to authenticated;

-- 4) RPC: gestión de roles del personal (solo superadministrador con MFA) -------
create or replace function public.admin_assign_role(p_user_id uuid, p_role_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_role_id smallint;
  v_id uuid;
begin
  if not app.staff_can('staff.manage') then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  select id into v_role_id from public.admin_roles where code = p_role_code;
  if v_role_id is null then
    raise exception 'Rol desconocido: %', p_role_code using errcode = 'P0001';
  end if;
  update public.users set account_type = 'staff' where id = p_user_id;
  if not found then
    raise exception 'Usuario inexistente.' using errcode = 'P0001';
  end if;
  insert into public.staff_role_assignments (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, auth.uid())
  on conflict (user_id, role_id) where revoked_at is null do nothing
  returning id into v_id;
  perform app.log_event('staff.role_assigned', 'staff_role_assignments', coalesce(v_id::text, ''),
                        jsonb_build_object('user_id', p_user_id, 'role', p_role_code));
  return v_id;
end $$;

create or replace function public.admin_revoke_role(p_user_id uuid, p_role_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_super_count integer;
begin
  if not app.staff_can('staff.manage') then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  -- Nunca dejar la plataforma sin superadministrador
  if p_role_code = 'super_admin' then
    select count(*) into v_super_count
    from public.staff_role_assignments a join public.admin_roles r on r.id = a.role_id
    where r.code = 'super_admin' and a.revoked_at is null;
    if v_super_count <= 1 then
      raise exception 'No se puede revocar el último superadministrador.' using errcode = 'P0001';
    end if;
  end if;
  update public.staff_role_assignments a
     set revoked_at = now(), revoked_by = auth.uid()
    from public.admin_roles r
   where r.id = a.role_id and a.user_id = p_user_id and r.code = p_role_code and a.revoked_at is null;
  perform app.log_event('staff.role_revoked', 'staff_role_assignments', p_user_id::text,
                        jsonb_build_object('role', p_role_code));
end $$;

-- Información de acceso de la sesión actual (lo usa el servidor para pintar el Back Office)
create or replace function public.my_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'is_staff', app.is_staff(),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'roles', coalesce((select jsonb_agg(r.code order by r.code)
                         from public.staff_role_assignments a
                         join public.admin_roles r on r.id = a.role_id
                        where a.user_id = auth.uid() and a.revoked_at is null), '[]'::jsonb),
    'permissions', to_jsonb(app.my_permissions())
  );
$$;

revoke all on function public.admin_assign_role(uuid, text), public.admin_revoke_role(uuid, text),
  public.my_access() from public, anon;
grant execute on function public.admin_assign_role(uuid, text), public.admin_revoke_role(uuid, text),
  public.my_access() to authenticated;
