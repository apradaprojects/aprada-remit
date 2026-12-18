-- =============================================================================
-- Canal WhatsApp (asistente conversacional)
--
-- El cliente vincula su número desde la web (código de un solo uso que envía desde
-- WhatsApp: así demuestra que controla ese número). Después puede cotizar, enviar a
-- beneficiarios YA registrados, ver sus operaciones y recibir avisos de estado.
--
-- Reglas de seguridad:
--  * El número se guarda cifrado (capa app), con HMAC para buscarlo y los 4 últimos.
--  * Las operaciones del bot pasan por las MISMAS funciones que la web
--    (create_quote, create_order_from_quote, cancel_my_*): KYC, límites, riesgo y
--    auditoría se aplican igual. system_whatsapp_act solo actúa por usuarios vinculados
--    y solo la puede llamar el servidor (service_role).
--  * Por WhatsApp NO se crean ni cambian beneficiarios, ni se cambia el perfil: eso
--    sigue en la web (alta de cuentas de cobro = punto de mayor riesgo de fraude).
-- =============================================================================

create table public.whatsapp_links (
  user_id         uuid primary key references public.users (id) on delete cascade,
  phone_hash      text not null unique check (phone_hash ~ '^[0-9a-f]{64}$'),
  phone_enc       text not null check (phone_enc ~ '^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$'),
  phone_last4     text not null check (char_length(phone_last4) <= 4),
  is_simulator    boolean not null default false,
  notify_status   boolean not null default true,
  linked_at       timestamptz not null default now(),
  last_inbound_at timestamptz
);

create table public.whatsapp_link_codes (
  user_id    uuid primary key references public.users (id) on delete cascade,
  code_hash  text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Estado de la conversación (paso del flujo). Caduca a los 15 minutos sin actividad.
create table public.whatsapp_sessions (
  phone_hash text primary key check (phone_hash ~ '^[0-9a-f]{64}$'),
  state      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Las comprobaciones de formato usan expresiones en línea (no funciones del esquema app):
-- el servidor escribe estas tablas con service_role, que no ejecuta funciones de app.

-- Registro de mensajes (entrada y salida). Se purga a los 180 días: los registros
-- legales de cada operación viven en sus tablas, no aquí.
create table public.whatsapp_messages (
  id                  bigint generated always as identity primary key,
  phone_hash          text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  phone_last4         text check (char_length(phone_last4) <= 4),
  user_id             uuid references public.users (id) on delete set null,
  direction           text not null check (direction in ('in', 'out')),
  transport           text not null check (transport in ('simulator', 'cloud')),
  kind                text not null default 'chat' check (kind in ('chat', 'notification')),
  body                text not null check (char_length(body) <= 4096),
  options             jsonb,
  provider_message_id text unique,
  delivery            text not null default 'ok' check (delivery in ('ok', 'failed', 'skipped')),
  error               text,
  created_at          timestamptz not null default now()
);
create index whatsapp_messages_phone_idx on public.whatsapp_messages (phone_hash, id desc);
create index whatsapp_messages_created_idx on public.whatsapp_messages (created_at desc);

-- Avisos pendientes de enviar por WhatsApp (los genera el trigger de notificaciones)
create table public.whatsapp_outbox (
  notification_id uuid primary key references public.notifications (id) on delete cascade,
  user_id         uuid not null references public.users (id) on delete cascade,
  created_at      timestamptz not null default now(),
  processed_at    timestamptz,
  result          text
);
create index whatsapp_outbox_pending_idx on public.whatsapp_outbox (created_at) where processed_at is null;

alter table public.whatsapp_links enable row level security;
alter table public.whatsapp_link_codes enable row level security;
alter table public.whatsapp_sessions enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.whatsapp_outbox enable row level security;
alter table public.whatsapp_links force row level security;
alter table public.whatsapp_link_codes force row level security;
alter table public.whatsapp_sessions force row level security;
alter table public.whatsapp_messages force row level security;
alter table public.whatsapp_outbox force row level security;

-- El cliente ve su vínculo (sin el número cifrado) y sus mensajes; el personal con clients.read ve todo.
create policy whatsapp_links_read on public.whatsapp_links for select to authenticated
  using (user_id = auth.uid() or app.staff_can('clients.read'));
create policy whatsapp_messages_read on public.whatsapp_messages for select to authenticated
  using (user_id = auth.uid() or app.staff_can('clients.read'));

revoke all on public.whatsapp_links, public.whatsapp_link_codes, public.whatsapp_sessions,
  public.whatsapp_messages, public.whatsapp_outbox from anon, authenticated;
grant select (user_id, phone_last4, is_simulator, notify_status, linked_at, last_inbound_at)
  on public.whatsapp_links to authenticated;
grant select on public.whatsapp_messages to authenticated;
grant all on public.whatsapp_links, public.whatsapp_link_codes, public.whatsapp_sessions,
  public.whatsapp_messages, public.whatsapp_outbox to service_role;

create trigger whatsapp_links_audit after insert or update or delete on public.whatsapp_links
  for each row execute function app.log_change();

-- -----------------------------------------------------------------------------
-- Funciones del cliente (sesión web)
-- -----------------------------------------------------------------------------

-- El servidor genera el código y envía solo su HMAC. Válido 10 minutos; uno por cliente.
create or replace function public.set_my_whatsapp_link_code(p_code_hash text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_expires timestamptz := now() + interval '10 minutes';
begin
  if not app.is_hmac(p_code_hash) then
    raise exception 'Código no válido.' using errcode = '22023';
  end if;
  insert into public.whatsapp_link_codes (user_id, code_hash, expires_at)
  values (v_user.id, p_code_hash, v_expires)
  on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at,
                                      created_at = now();
  return v_expires;
end $$;

create or replace function public.unlink_my_whatsapp()
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
  v_hash text;
begin
  delete from public.whatsapp_links where user_id = v_user.id returning phone_hash into v_hash;
  if v_hash is not null then
    delete from public.whatsapp_sessions where phone_hash = v_hash;
  end if;
  delete from public.whatsapp_link_codes where user_id = v_user.id;
  return v_hash is not null;
end $$;

create or replace function public.set_my_whatsapp_notifications(p_enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users := app.require_client();
begin
  update public.whatsapp_links set notify_status = coalesce(p_enabled, true) where user_id = v_user.id;
  return found;
end $$;

-- -----------------------------------------------------------------------------
-- Funciones de sistema (solo servidor, service_role)
-- -----------------------------------------------------------------------------

-- Vincula el número que escribe con el cliente dueño del código.
-- p_expected_user: en el simulador, el código solo vale para la propia sesión web.
create or replace function public.system_whatsapp_link(p_code_hash text, p_phone_hash text, p_phone_enc text,
  p_phone_last4 text, p_is_simulator boolean default false, p_expected_user uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code public.whatsapp_link_codes;
  v_user public.users;
  v_name text;
begin
  select * into v_code from public.whatsapp_link_codes
   where code_hash = p_code_hash and expires_at > now() for update;
  if not found or (p_expected_user is not null and v_code.user_id <> p_expected_user) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  select * into v_user from public.users where id = v_code.user_id;
  if v_user.account_type <> 'client' or v_user.status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'inactive');
  end if;
  if exists (select 1 from public.whatsapp_links where phone_hash = p_phone_hash and user_id <> v_user.id) then
    return jsonb_build_object('ok', false, 'reason', 'phone_in_use');
  end if;
  delete from public.whatsapp_link_codes where user_id = v_user.id;
  perform set_config('app.actor_id', v_user.id::text, true);
  insert into public.whatsapp_links (user_id, phone_hash, phone_enc, phone_last4, is_simulator, last_inbound_at)
  values (v_user.id, p_phone_hash, p_phone_enc, p_phone_last4, coalesce(p_is_simulator, false), now())
  on conflict (user_id) do update set phone_hash = excluded.phone_hash, phone_enc = excluded.phone_enc,
    phone_last4 = excluded.phone_last4, is_simulator = excluded.is_simulator, linked_at = now(),
    last_inbound_at = now();
  delete from public.whatsapp_sessions where phone_hash = p_phone_hash;
  select first_name into v_name from public.user_profiles where user_id = v_user.id;
  return jsonb_build_object('ok', true, 'user_id', v_user.id, 'first_name', v_name);
end $$;

-- Ejecuta una acción del cliente vinculado a ese número, con su identidad.
-- Fija auth.uid() solo durante esta transacción y llama a las mismas funciones que la web.
create or replace function public.system_whatsapp_act(p_phone_hash text, p_action text, p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_link public.whatsapp_links;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_result jsonb;
begin
  select * into v_link from public.whatsapp_links where phone_hash = p_phone_hash;
  if not found then
    raise exception 'Número no vinculado.' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_link.user_id, 'role', 'authenticated', 'aal', 'aal1', 'channel', 'whatsapp')::text, true);
  perform set_config('request.jwt.claim.sub', v_link.user_id::text, true);

  case p_action
    when 'quote' then
      select to_jsonb(q) into v_result from public.create_quote(
        (p_args ->> 'currency')::public.source_currency, (p_args ->> 'amount')::numeric,
        p_args ->> 'idempotency_key', coalesce(p_args ->> 'payout', 'VES')::public.currency_code) q;
    when 'order' then
      v_result := to_jsonb(public.create_order_from_quote((p_args ->> 'quote_id')::uuid,
        (p_args ->> 'beneficiary_id')::uuid, coalesce(p_args ->> 'payment_method', 'bank_transfer')));
      perform app.log_event('whatsapp_order', 'remittance_orders', v_result #>> '{}', jsonb_build_object('channel', 'whatsapp'));
    when 'cancel_quote' then
      perform public.cancel_my_quote((p_args ->> 'quote_id')::uuid);
      v_result := 'true'::jsonb;
    when 'cancel_order' then
      perform public.cancel_my_order((p_args ->> 'order_id')::uuid, 'Cancelada por el cliente desde WhatsApp');
      v_result := 'true'::jsonb;
    else
      raise exception 'Acción no válida.' using errcode = '22023';
  end case;

  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  return v_result;
end $$;

-- Encola avisos de estado para clientes con WhatsApp vinculado y avisos activados
create or replace function app.enqueue_whatsapp_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.order_id is not null and exists (
       select 1 from public.whatsapp_links where user_id = new.user_id and notify_status) then
    insert into public.whatsapp_outbox (notification_id, user_id) values (new.id, new.user_id)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger notifications_whatsapp after insert on public.notifications
  for each row execute function app.enqueue_whatsapp_notification();

-- Limpieza periódica: sesiones caducadas, códigos vencidos y mensajes de más de 180 días
create or replace function public.run_whatsapp_cleanup()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  delete from public.whatsapp_sessions where updated_at < now() - interval '1 day';
  delete from public.whatsapp_link_codes where expires_at < now() - interval '1 hour';
  delete from public.whatsapp_outbox where processed_at < now() - interval '30 days';
  delete from public.whatsapp_messages where created_at < now() - interval '180 days';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.set_my_whatsapp_link_code(text), public.unlink_my_whatsapp(),
  public.set_my_whatsapp_notifications(boolean) from public, anon;
grant execute on function public.set_my_whatsapp_link_code(text), public.unlink_my_whatsapp(),
  public.set_my_whatsapp_notifications(boolean) to authenticated;
revoke all on function public.system_whatsapp_link(text, text, text, text, boolean, uuid),
  public.system_whatsapp_act(text, text, jsonb), public.run_whatsapp_cleanup()
  from public, anon, authenticated;
grant execute on function public.system_whatsapp_link(text, text, text, text, boolean, uuid),
  public.system_whatsapp_act(text, text, jsonb), public.run_whatsapp_cleanup() to service_role;
revoke all on function app.enqueue_whatsapp_notification() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Paso a una persona del equipo (Back Office)
-- Mientras la conversación está abierta, el asistente no responde: los mensajes
-- los ve el equipo en /admin/whatsapp. El cliente vuelve al asistente con «MENU».
-- -----------------------------------------------------------------------------
create table public.whatsapp_handoffs (
  id          uuid primary key default gen_random_uuid(),
  phone_hash  text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  phone_last4 text check (char_length(phone_last4) <= 4),
  phone_enc   text not null check (phone_enc ~ '^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$'),
  transport   text not null check (transport in ('simulator', 'cloud')),
  user_id     uuid references public.users (id) on delete set null,
  status      text not null default 'open' check (status in ('open', 'closed')),
  reason      text check (char_length(reason) <= 300),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz,
  closed_by   uuid references public.users (id)
);
create unique index whatsapp_handoffs_open_key on public.whatsapp_handoffs (phone_hash) where status = 'open';
alter table public.whatsapp_handoffs enable row level security;
alter table public.whatsapp_handoffs force row level security;
create policy whatsapp_handoffs_read on public.whatsapp_handoffs for select to authenticated
  using (app.staff_can('clients.read'));
revoke all on public.whatsapp_handoffs from anon, authenticated;
grant select on public.whatsapp_handoffs to authenticated;
grant all on public.whatsapp_handoffs to service_role;

-- Respuesta del equipo: queda registrada con su autor; el servidor la entrega por el canal.
create or replace function public.admin_whatsapp_reply(p_handoff_id uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_h public.whatsapp_handoffs;
  v_id bigint;
  v_body text := btrim(coalesce(p_body, ''));
begin
  perform app.require_staff('clients.manage');
  if char_length(v_body) not between 1 and 1000 then
    raise exception 'Escribe un mensaje (máximo 1.000 caracteres).' using errcode = '22023';
  end if;
  select * into v_h from public.whatsapp_handoffs where id = p_handoff_id and status = 'open';
  if not found then
    raise exception 'La conversación ya está cerrada.' using errcode = 'P0001';
  end if;
  insert into public.whatsapp_messages (phone_hash, phone_last4, user_id, direction, transport, kind, body, delivery, options)
  values (v_h.phone_hash, v_h.phone_last4, v_h.user_id, 'out', v_h.transport, 'chat', '👤 ' || v_body,
          case when v_h.transport = 'cloud' then 'skipped' else 'ok' end, jsonb_build_object('agent', auth.uid()))
  returning id into v_id;
  perform app.log_event('whatsapp_agent_reply', 'whatsapp_handoffs', p_handoff_id::text,
    jsonb_build_object('message_id', v_id));
  return jsonb_build_object('message_id', v_id, 'transport', v_h.transport);
end $$;

create or replace function public.admin_whatsapp_close(p_handoff_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('clients.manage');
  update public.whatsapp_handoffs set status = 'closed', closed_at = now(), closed_by = auth.uid()
   where id = p_handoff_id and status = 'open';
  if found then
    perform app.log_event('whatsapp_handoff_closed', 'whatsapp_handoffs', p_handoff_id::text, '{}'::jsonb);
  end if;
  return found;
end $$;

revoke all on function public.admin_whatsapp_reply(uuid, text), public.admin_whatsapp_close(uuid) from public, anon;
grant execute on function public.admin_whatsapp_reply(uuid, text), public.admin_whatsapp_close(uuid) to authenticated;
