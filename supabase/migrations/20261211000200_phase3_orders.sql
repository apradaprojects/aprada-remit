-- =============================================================================
-- APRADA REMIT · 0012 · Fase 3: operaciones
--  · Aceptar una cotización vigente crea UNA orden (transaccional, bloqueo de la cotización).
--  · Instrucciones de pago congeladas en la orden; plazo de pago controlado por el servidor.
--  · Comprobantes del cliente (huella SHA-256, no reutilizables entre operaciones).
--  · Cambios de estado manuales del personal con permiso por transición, motivo y
--    control de concurrencia optimista (row_version).
--  · Pago en Venezuela con justificante obligatorio. Notificaciones in-app por estado.
--  · Tesorería (reservas de liquidez) y asientos contables: Fase 4.
-- =============================================================================

insert into public.platform_settings (key, value, description) values
  ('max_open_orders_per_client', '3', 'Órdenes pendientes de pago simultáneas por cliente'),
  ('client_daily_limit', '{"EUR": 3000, "USD": 3000}', 'Importe máximo enviado por cliente en 24 h (por moneda)'),
  ('max_proofs_per_order', '5', 'Comprobantes de pago por orden'),
  ('require_four_eyes_payout', 'false', 'Si es true, quien aprueba el pago no puede ser quien confirmó los fondos')
on conflict (key) do nothing;

-- Datos de cobro que se pueden mostrar al cliente (lista blanca de campos).
alter table public.bank_accounts add column public_payment_details jsonb not null default '{}'::jsonb;
alter table public.bank_accounts add constraint bank_accounts_public_details_keys check (
  public_payment_details - array['iban', 'bic', 'account_number', 'routing_number', 'holder', 'bank', 'address', 'notice']
  = '{}'::jsonb);

-- ---------------------------------------------------------------------------
-- Historial: el motivo de cada transición se pasa explícitamente
-- ---------------------------------------------------------------------------
create or replace function app.record_order_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, reason)
    values (new.id,
            case when tg_op = 'UPDATE' then old.status end,
            new.status,
            coalesce(auth.uid(), nullif(current_setting('app.actor_id', true), '')::uuid),
            nullif(current_setting('app.transition_reason', true), ''));
  end if;
  return null;
end $$;

-- Notificación in-app al cliente en cada cambio de estado relevante
create or replace function app.notify_order_status()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.remittance_orders;
  v_title text;
  v_body text;
begin
  select * into v_order from public.remittance_orders where id = new.order_id;
  select t.title, t.body into v_title, v_body from (values
    ('pending_payment',      'Orden creada',              'Realiza la transferencia antes del plazo indicado y sube el comprobante.'),
    ('proof_uploaded',       'Comprobante recibido',      'Hemos recibido tu comprobante. Lo revisaremos en breve.'),
    ('payment_under_review', 'Pago en comprobación',      'Estamos comprobando la recepción de tu pago.'),
    ('funds_confirmed',      'Fondos confirmados',        'Hemos recibido tu dinero. Preparamos el pago en Venezuela.'),
    ('pending_payout',       'Pago en preparación',       'El pago a tu beneficiario está aprobado y pendiente de ejecución.'),
    ('payout_sent',          'Transferencia enviada',     'Hemos enviado el dinero a tu beneficiario en Venezuela.'),
    ('beneficiary_paid',     'Beneficiario pagado',       'Tu beneficiario ha recibido el dinero.'),
    ('completed',            'Operación completada',      'La operación ha finalizado correctamente.'),
    ('payment_expired',      'Plazo de pago vencido',     'No hemos recibido el pago a tiempo. Si ya pagaste, contacta con soporte.'),
    ('payment_not_found',    'Pago no localizado',        'No encontramos tu pago. Revisa el comprobante o contacta con soporte.'),
    ('payment_rejected',     'Pago rechazado',            'Tu pago no se ha podido aceptar. Te contactaremos para el reembolso.'),
    ('cancelled',            'Operación cancelada',       'La operación ha sido cancelada.'),
    ('under_review',         'Operación en revisión',     'Tu operación está en revisión. Te avisaremos en cuanto avance.'),
    ('refund_pending',       'Reembolso en curso',        'Estamos tramitando la devolución de tu dinero.'),
    ('refunded',             'Reembolso realizado',       'Hemos devuelto tu dinero.')
  ) as t(status, title, body) where t.status = new.to_status::text;
  if v_title is not null then
    insert into public.notifications (user_id, type, title, body, data, order_id)
    values (v_order.user_id, 'order.' || new.to_status::text, v_title || ' · ' || v_order.reference, v_body,
            jsonb_build_object('reference', v_order.reference, 'status', new.to_status), v_order.id);
  end if;
  return null;
end $$;
create trigger order_status_history_notify after insert on public.order_status_history
  for each row execute function app.notify_order_status();

-- ---------------------------------------------------------------------------
-- Aceptar cotización → crear orden
-- ---------------------------------------------------------------------------
create or replace function public.create_order_from_quote(p_quote_id uuid, p_beneficiary_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_q public.quotes;
  v_ben public.beneficiaries;
  v_acc public.beneficiary_accounts;
  v_bank public.bank_accounts;
  v_existing public.remittance_orders;
  v_ref text;
  v_id uuid;
  v_open integer;
  v_daily numeric;
  v_limit numeric;
  v_window integer := app.setting_numeric('payment_window_minutes', 120)::integer;
begin
  if v_user.kyc_status <> 'approved' then
    raise exception 'KYC_REQUIRED: verifica tu identidad antes de enviar dinero.' using errcode = 'P0001';
  end if;

  -- Bloqueo de la cotización: dos aceptaciones simultáneas se serializan aquí
  select * into v_q from public.quotes where id = p_quote_id for update;
  if not found or v_q.user_id <> v_user.id then
    raise exception 'Cotización inexistente.' using errcode = 'P0001';
  end if;

  -- Reintento de la misma aceptación: devolver la orden ya creada (idempotente)
  select * into v_existing from public.remittance_orders where quote_id = v_q.id;
  if found then
    if v_existing.beneficiary_id <> p_beneficiary_id then
      raise exception 'Esta cotización ya se usó para otra operación.' using errcode = 'P0001';
    end if;
    return v_existing.id;
  end if;

  if v_q.status <> 'issued' then
    raise exception 'La cotización % no está vigente (%). Solicita una nueva.', v_q.reference, v_q.status
      using errcode = 'P0001';
  end if;
  if now() > v_q.expires_at then
    update public.quotes set status = 'expired' where id = v_q.id;
    raise exception 'QUOTE_EXPIRED: la cotización % ha vencido. Solicita una nueva.', v_q.reference
      using errcode = 'P0001';
  end if;

  select * into v_ben from public.beneficiaries where id = p_beneficiary_id;
  if not found or v_ben.user_id <> v_user.id or v_ben.is_archived then
    raise exception 'Beneficiario no válido.' using errcode = 'P0001';
  end if;
  select * into v_acc from public.beneficiary_accounts where beneficiary_id = v_ben.id and is_current;
  if not found then
    raise exception 'El beneficiario no tiene cuenta de cobro.' using errcode = 'P0001';
  end if;

  -- Controles de riesgo: órdenes abiertas y límite diario
  perform pg_advisory_xact_lock(hashtext('orders:' || v_user.id::text));
  select count(*) into v_open from public.remittance_orders
   where user_id = v_user.id and status in ('quote_accepted', 'pending_payment');
  if v_open >= app.setting_numeric('max_open_orders_per_client', 3) then
    raise exception 'Tienes demasiadas operaciones pendientes de pago. Págalas o cancélalas antes de crear otra.'
      using errcode = 'P0001';
  end if;
  v_limit := coalesce((select (value ->> v_q.source_currency::text)::numeric
                         from public.platform_settings where key = 'client_daily_limit'), 3000);
  select coalesce(sum(send_amount), 0) into v_daily from public.remittance_orders
   where user_id = v_user.id and source_currency = v_q.source_currency
     and created_at > now() - interval '24 hours'
     and status not in ('cancelled', 'payment_expired', 'refunded');
  if v_daily + v_q.send_amount > v_limit then
    raise exception 'LIMIT: superarías el límite de % % en 24 horas (llevas %).', v_limit, v_q.source_currency, v_daily
      using errcode = 'P0001';
  end if;

  select * into v_bank from public.bank_accounts
   where purpose = 'collection' and is_active and show_in_payment_instructions
     and currency::text = v_q.source_currency::text
   order by created_at limit 1;
  if not found then
    raise exception 'No hay una cuenta de cobro configurada para %. Contacta con soporte.', v_q.source_currency
      using errcode = 'P0001';
  end if;

  v_ref := app.generate_reference('AR');
  update public.quotes set status = 'accepted', accepted_at = now() where id = v_q.id;
  perform set_config('app.transition_reason', 'Cotización aceptada por el cliente', true);
  insert into public.remittance_orders (
    reference, user_id, quote_id, beneficiary_id, beneficiary_account_id, beneficiary_snapshot,
    source_currency, send_amount, fee_amount, net_amount, rate_applied, receive_amount_ves,
    status, payment_instructions, payment_due_at)
  values (
    v_ref, v_user.id, v_q.id, v_ben.id, v_acc.id,
    jsonb_build_object(
      'first_name', v_ben.first_name, 'last_name', v_ben.last_name,
      'document_type', v_ben.document_type, 'document_last4', v_ben.document_last4,
      'payout_method', v_acc.payout_method, 'bank_code', v_acc.bank_code,
      'bank_name', (select name from public.ve_banks where code = v_acc.bank_code),
      'account_type', v_acc.account_type, 'account_last4', v_acc.account_last4,
      'pago_movil_phone_masked', case when v_acc.pago_movil_phone is null then null
        else left(v_acc.pago_movil_phone, 6) || '•••' || right(v_acc.pago_movil_phone, 2) end,
      'account_version', v_acc.version),
    v_q.source_currency, v_q.send_amount, v_q.fee_amount, v_q.net_amount, v_q.rate_applied, v_q.receive_amount_ves,
    'quote_accepted',
    jsonb_build_object(
      'bank_account_id', v_bank.id, 'bank', v_bank.bank_name, 'holder', v_bank.holder_name,
      'details', v_bank.public_payment_details, 'amount', v_q.send_amount, 'currency', v_q.source_currency,
      'concept', v_ref),
    now() + make_interval(mins => v_window))
  returning id into v_id;
  perform set_config('app.transition_reason', '', true);
  update public.remittance_orders set status = 'pending_payment' where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Comprobante de pago del cliente
-- ---------------------------------------------------------------------------
create unique index payment_proofs_sha_order on public.payment_proofs (order_id, sha256);

create or replace function public.submit_payment_proof(
  p_order_id uuid, p_path text, p_filename text, p_mime text, p_size integer, p_sha256 text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_o public.remittance_orders;
  v_id uuid;
begin
  select * into v_o from public.remittance_orders where id = p_order_id for update;
  if not found or v_o.user_id <> v_user.id then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if v_o.status not in ('pending_payment', 'proof_uploaded', 'payment_not_found') then
    raise exception 'La operación % no admite comprobantes en su estado actual.', v_o.reference using errcode = 'P0001';
  end if;
  if v_o.status = 'pending_payment' and now() > v_o.payment_due_at then
    raise exception 'El plazo de pago ha vencido. Si ya pagaste, contacta con soporte.' using errcode = 'P0001';
  end if;
  if p_path !~ ('^' || v_user.id::text || '/orders/' || v_o.id::text || '/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$')
     or not exists (select 1 from storage.objects where bucket_id = 'payment-proofs' and name = p_path) then
    raise exception 'Fichero no válido.' using errcode = '22023';
  end if;
  if (select count(*) from public.payment_proofs where order_id = v_o.id)
       >= app.setting_numeric('max_proofs_per_order', 5) then
    raise exception 'Has alcanzado el máximo de comprobantes para esta operación.' using errcode = 'P0001';
  end if;
  -- El mismo justificante no puede servir para dos operaciones (fraude habitual).
  -- No se lanza excepción: así el evento de auditoría queda grabado (un raise lo revertiría).
  -- Devuelve NULL y el servidor muestra el aviso y elimina el fichero.
  if exists (select 1 from public.payment_proofs where sha256 = p_sha256 and order_id <> v_o.id) then
    perform app.log_event('proof.duplicate_hash', 'remittance_orders', v_o.id::text, jsonb_build_object('sha256', p_sha256));
    return null;
  end if;
  if exists (select 1 from public.payment_proofs where sha256 = p_sha256 and order_id = v_o.id) then
    raise exception 'Ya subiste este mismo comprobante.' using errcode = 'P0001';
  end if;

  insert into public.payment_proofs (order_id, uploaded_by, storage_path, original_filename, mime_type, size_bytes, sha256)
  values (v_o.id, v_user.id, p_path, left(p_filename, 255), p_mime, p_size, p_sha256)
  returning id into v_id;

  perform set_config('app.transition_reason', 'Comprobante subido por el cliente', true);
  if v_o.status = 'pending_payment' then
    update public.remittance_orders set status = 'proof_uploaded' where id = v_o.id;
  elsif v_o.status = 'payment_not_found' then
    update public.remittance_orders set status = 'payment_under_review' where id = v_o.id;
  end if;
  perform set_config('app.transition_reason', '', true);
  return v_id;
end $$;

create or replace function public.cancel_my_order(p_order_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_o public.remittance_orders;
begin
  select * into v_o from public.remittance_orders where id = p_order_id for update;
  if not found or v_o.user_id <> v_user.id then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if v_o.status <> 'pending_payment' then
    raise exception 'Solo puedes cancelar una operación antes de subir el comprobante. Contacta con soporte.'
      using errcode = 'P0001';
  end if;
  perform set_config('app.transition_reason', 'Cancelada por el cliente', true);
  update public.remittance_orders
     set status = 'cancelled', cancelled_at = now(), cancelled_by = v_user.id,
         cancel_reason = coalesce(nullif(trim(p_reason), ''), 'Cancelada por el cliente')
   where id = v_o.id;
  perform set_config('app.transition_reason', '', true);
end $$;

-- ---------------------------------------------------------------------------
-- Gestión manual de estados por el personal
-- ---------------------------------------------------------------------------
-- Permiso requerido para llegar a cada estado
create or replace function app.order_status_permission(p_to public.order_status)
returns text language sql immutable as $$
  select case p_to
    when 'pending_payout'   then 'orders.approve_payout'
    when 'payout_sent'      then 'orders.approve_payout'
    when 'beneficiary_paid' then 'orders.approve_payout'
    when 'refunded'         then 'orders.approve_payout'
    else 'orders.manage'
  end;
$$;

create or replace function public.admin_transition_order(
  p_order_id uuid, p_to public.order_status, p_reason text, p_expected_version integer
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_o public.remittance_orders;
  v_reason text := nullif(trim(p_reason), '');
  v_four_eyes boolean := coalesce((select (value #>> '{}')::boolean from public.platform_settings
                                    where key = 'require_four_eyes_payout'), false);
begin
  perform app.require_staff(app.order_status_permission(p_to));
  select * into v_o from public.remittance_orders where id = p_order_id for update;
  if not found then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  -- Concurrencia optimista: otro operador cambió la orden mientras se miraba
  if p_expected_version is distinct from v_o.row_version then
    raise exception 'STALE: la operación % ha cambiado (v% → v%). Recarga antes de continuar.',
      v_o.reference, p_expected_version, v_o.row_version using errcode = 'P0001';
  end if;
  if p_to = 'payout_sent' then
    raise exception 'Registra el pago en Venezuela con su justificante.' using errcode = 'P0001';
  end if;
  if not app.order_transition_allowed(v_o.status, p_to) then
    raise exception 'Transición no permitida: % → %.', v_o.status, p_to using errcode = 'P0001';
  end if;
  if p_to in ('cancelled', 'under_review', 'payment_rejected', 'payment_not_found', 'refund_pending')
     and coalesce(char_length(v_reason), 0) < 5 then
    raise exception 'Indica el motivo (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  if p_to = 'pending_payout' and v_four_eyes and v_o.funds_confirmed_by = auth.uid() then
    raise exception 'Control de cuatro ojos: otra persona debe aprobar el pago.' using errcode = '42501';
  end if;

  perform set_config('app.transition_reason', coalesce(v_reason, ''), true);
  update public.remittance_orders set
    status             = p_to,
    funds_confirmed_at = case when p_to = 'funds_confirmed' then now() else funds_confirmed_at end,
    funds_confirmed_by = case when p_to = 'funds_confirmed' then auth.uid() else funds_confirmed_by end,
    payout_approved_at = case when p_to = 'pending_payout' then now() else payout_approved_at end,
    payout_approved_by = case when p_to = 'pending_payout' then auth.uid() else payout_approved_by end,
    beneficiary_paid_at = case when p_to = 'beneficiary_paid' then now() else beneficiary_paid_at end,
    completed_at       = case when p_to = 'completed' then now() else completed_at end,
    completed_by       = case when p_to = 'completed' then auth.uid() else completed_by end,
    cancelled_at       = case when p_to = 'cancelled' then now() else cancelled_at end,
    cancelled_by       = case when p_to = 'cancelled' then auth.uid() else cancelled_by end,
    cancel_reason      = case when p_to = 'cancelled' then v_reason else cancel_reason end,
    review_reason      = case when p_to = 'under_review' then v_reason else review_reason end
  where id = v_o.id;
  perform set_config('app.transition_reason', '', true);

  -- Estado de los comprobantes según la decisión
  if p_to = 'funds_confirmed' then
    update public.payment_proofs set status = 'accepted', reviewed_by = auth.uid(), reviewed_at = now()
     where order_id = v_o.id and status = 'uploaded';
  elsif p_to in ('payment_rejected', 'payment_not_found') then
    update public.payment_proofs set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
           review_notes = v_reason
     where order_id = v_o.id and status = 'uploaded';
  end if;
  perform app.log_event('order.' || p_to::text, 'remittance_orders', v_o.id::text,
    jsonb_build_object('from', v_o.status, 'to', p_to, 'reason', v_reason));
  return v_o.row_version + 1;
end $$;

-- Pago en Venezuela: solo con justificante (fichero ya guardado en payout-proofs)
create or replace function public.admin_register_payout(
  p_order_id uuid, p_expected_version integer, p_path text, p_filename text, p_mime text, p_size integer,
  p_sha256 text, p_bank_reference text, p_paid_at timestamptz
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_o public.remittance_orders;
begin
  perform app.require_staff('orders.approve_payout');
  select * into v_o from public.remittance_orders where id = p_order_id for update;
  if not found then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if p_expected_version is distinct from v_o.row_version then
    raise exception 'STALE: la operación % ha cambiado. Recarga antes de continuar.', v_o.reference using errcode = 'P0001';
  end if;
  if v_o.status not in ('pending_payout', 'under_review') or v_o.payout_approved_at is null then
    raise exception 'El pago no está aprobado para esta operación.' using errcode = 'P0001';
  end if;
  if coalesce(char_length(trim(p_bank_reference)), 0) < 4 then
    raise exception 'Indica la referencia bancaria de la transferencia.' using errcode = 'P0001';
  end if;
  if p_paid_at is null or p_paid_at > now() + interval '5 minutes' or p_paid_at < v_o.payout_approved_at - interval '1 day' then
    raise exception 'Fecha de pago no válida.' using errcode = 'P0001';
  end if;
  if p_path !~ ('^' || v_o.user_id::text || '/orders/' || v_o.id::text || '/payout-[0-9a-f-]{36}\.(jpg|png|webp|pdf)$')
     or not exists (select 1 from storage.objects where bucket_id = 'payout-proofs' and name = p_path) then
    raise exception 'Justificante no válido.' using errcode = '22023';
  end if;
  insert into public.payout_proofs (order_id, uploaded_by, storage_path, original_filename, mime_type, size_bytes,
                                    sha256, bank_reference, paid_at)
  values (v_o.id, auth.uid(), p_path, left(p_filename, 255), p_mime, p_size, p_sha256, trim(p_bank_reference), p_paid_at);

  perform set_config('app.transition_reason', 'Pago en Venezuela registrado · ref. ' || trim(p_bank_reference), true);
  update public.remittance_orders set status = 'payout_sent', payout_sent_at = p_paid_at, payout_sent_by = auth.uid()
   where id = v_o.id;
  perform set_config('app.transition_reason', '', true);
  perform app.log_event('order.payout_sent', 'remittance_orders', v_o.id::text,
    jsonb_build_object('bank_reference', trim(p_bank_reference)));
end $$;

-- Acceso a los datos bancarios completos del beneficiario (para ejecutar el pago): auditado
create or replace function public.admin_payout_details(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_o public.remittance_orders;
  v_a public.beneficiary_accounts;
begin
  perform app.require_staff('orders.approve_payout');
  select * into v_o from public.remittance_orders where id = p_order_id;
  if not found then
    raise exception 'Operación inexistente.' using errcode = 'P0001';
  end if;
  if v_o.status not in ('pending_payout', 'under_review', 'payout_sent') then
    raise exception 'Los datos de pago solo se muestran con el pago aprobado.' using errcode = 'P0001';
  end if;
  select * into v_a from public.beneficiary_accounts where id = v_o.beneficiary_account_id;
  perform app.log_event('order.payout_details_viewed', 'remittance_orders', v_o.id::text, '{}'::jsonb);
  return jsonb_build_object(
    'payout_method', v_a.payout_method, 'bank_code', v_a.bank_code, 'account_type', v_a.account_type,
    'account_number_enc', v_a.account_number_enc, 'pago_movil_phone', v_a.pago_movil_phone,
    'holder_document_type', v_a.holder_document_type, 'holder_document_enc', v_a.holder_document_enc,
    'amount_ves', v_o.receive_amount_ves, 'reference', v_o.reference);
end $$;

-- ---------------------------------------------------------------------------
-- Procesos de sistema
-- ---------------------------------------------------------------------------
create or replace function app.expire_unpaid_orders()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  perform set_config('app.transition_reason', 'Plazo de pago vencido (automático)', true);
  update public.remittance_orders set status = 'payment_expired'
   where status = 'pending_payment' and payment_due_at < now();
  get diagnostics v_count = row_count;
  perform set_config('app.transition_reason', '', true);
  return v_count;
end $$;

create or replace function public.run_expire_unpaid_orders()
returns integer language sql security definer set search_path = '' as $$ select app.expire_unpaid_orders(); $$;

-- Marcar notificaciones como leídas (todas o una)
create or replace function public.mark_my_notifications_read(p_id uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sesión no válida.' using errcode = '42501';
  end if;
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and (p_id is null or id = p_id);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.create_order_from_quote(uuid, uuid)',
    'public.submit_payment_proof(uuid, text, text, text, integer, text)',
    'public.cancel_my_order(uuid, text)',
    'public.admin_transition_order(uuid, public.order_status, text, integer)',
    'public.admin_register_payout(uuid, integer, text, text, text, integer, text, text, timestamptz)',
    'public.admin_payout_details(uuid)',
    'public.mark_my_notifications_read(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function public.run_expire_unpaid_orders() from public, anon, authenticated;
grant execute on function public.run_expire_unpaid_orders() to service_role;
revoke all on function app.expire_unpaid_orders(), app.notify_order_status() from public;
-- La columna de datos públicos de cobro: lectura según la política existente de bank_accounts

-- ---------------------------------------------------------------------------
-- Corrección (detectada en E2E de la Fase 3): un evento de auditoría seguido de
-- RAISE se revierte con la transacción. Para que el intento de usar un documento de
-- otra cuenta quede registrado, la función devuelve false en lugar de lanzar error.
-- ---------------------------------------------------------------------------
drop function public.update_my_identity_document(text, text, text, text, text, date);
create function public.update_my_identity_document(
  p_document_type text, p_document_country text,
  p_document_number_enc text, p_document_number_hash text, p_document_last4 text,
  p_date_of_birth date
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_min_age integer := app.setting_numeric('min_client_age_years', 18)::integer;
begin
  if v_user.kyc_status in ('pending', 'in_review', 'approved') then
    raise exception 'Tus datos de identidad están en revisión o verificados y no pueden modificarse.'
      using errcode = 'P0001';
  end if;
  if not app.is_ciphertext(p_document_number_enc) or not app.is_hmac(p_document_number_hash)
     or p_document_last4 !~ '^[A-Z0-9]{1,4}$' then
    raise exception 'Datos de documento no válidos.' using errcode = '22023';
  end if;
  if p_date_of_birth is null or p_date_of_birth > (current_date - make_interval(years => v_min_age)) then
    raise exception 'Debes ser mayor de % años.', v_min_age using errcode = 'P0001';
  end if;
  -- Un documento solo puede pertenecer a una cuenta (prevención de cuentas duplicadas).
  if exists (select 1 from public.user_profiles
              where document_number_hash = p_document_number_hash and user_id <> v_user.id) then
    perform app.log_event('kyc.duplicate_document', 'user_profiles', v_user.id::text, '{}'::jsonb);
    return false;
  end if;
  update public.user_profiles set
    document_type        = p_document_type,
    document_country     = upper(p_document_country),
    document_number_enc  = p_document_number_enc,
    document_number_hash = p_document_number_hash,
    document_last4       = p_document_last4,
    date_of_birth        = p_date_of_birth
  where user_id = v_user.id;
  return true;
end $$;
revoke all on function public.update_my_identity_document(text, text, text, text, text, date) from public, anon;
grant execute on function public.update_my_identity_document(text, text, text, text, text, date) to authenticated, service_role;
