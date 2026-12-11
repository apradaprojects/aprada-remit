-- ============================================================================
-- Vista del cliente (solo lectura) desde el Back Office
-- El personal con permiso clients.read puede ver lo que ve un cliente en su
-- cuenta para revisar o atender una llamada. No puede operar en su nombre:
-- la vista no tiene acciones y todas las RPC de cliente exigen auth.uid() del
-- propio cliente. Cada apertura queda en la auditoría con su autor.
-- ============================================================================
create or replace function public.admin_log_client_view(p_user_id uuid, p_reason text default null)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 200), '');
begin
  perform app.require_staff('clients.read');
  if not exists (select 1 from public.users where id = p_user_id and account_type = 'client') then
    return false;
  end if;
  perform app.log_event('client.view_as', 'users', p_user_id::text,
    case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end);
  return true;
end $$;

revoke all on function public.admin_log_client_view(uuid, text) from public, anon;
grant execute on function public.admin_log_client_view(uuid, text) to authenticated, service_role;
