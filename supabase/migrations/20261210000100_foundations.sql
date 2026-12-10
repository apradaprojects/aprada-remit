-- =============================================================================
-- APRADA REMIT · 0001 · Fundamentos: extensiones, esquemas, tipos y utilidades
-- Entorno DEMO. Sin movimiento de dinero real.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- Esquema interno para funciones auxiliares (no expuesto por la API REST)
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Tipos enumerados
-- ---------------------------------------------------------------------------
create type public.account_type as enum ('client', 'staff');
create type public.account_status as enum ('active', 'suspended', 'closed');

create type public.kyc_status as enum ('not_started', 'pending', 'in_review', 'approved', 'rejected', 'expired');

create type public.source_currency as enum ('EUR', 'USD');
create type public.currency_code as enum ('EUR', 'USD', 'VES', 'USDT');

create type public.ve_account_type as enum ('corriente', 'ahorro', 'pago_movil');

create type public.fx_source_status as enum ('available', 'stale', 'disconnected', 'error', 'manual');
create type public.fx_fetch_method as enum ('official_api', 'documented_api', 'manual', 'licensed_feed');

create type public.commercial_rate_status as enum ('draft', 'scheduled', 'active', 'inactive', 'superseded');

create type public.quote_status as enum ('issued', 'accepted', 'expired', 'cancelled');

-- Estados de la operación (punto 4 del encargo)
create type public.order_status as enum (
  'quote_accepted',        -- Cotización aceptada (orden creada)
  'pending_payment',       -- Pendiente de pago
  'proof_uploaded',        -- Comprobante adjuntado
  'payment_under_review',  -- Pago recibido en comprobación
  'funds_confirmed',       -- Fondos confirmados
  'pending_payout',        -- Pendiente de ejecución en Venezuela
  'payout_sent',           -- Transferencia venezolana realizada
  'beneficiary_paid',      -- Beneficiario pagado
  'completed',             -- Operación completada
  -- Estados adicionales
  'payment_expired',       -- Plazo de pago vencido sin fondos
  'payment_not_found',     -- Pago no localizado
  'payment_rejected',      -- Pago rechazado
  'cancelled',             -- Operación cancelada
  'under_review',          -- Operación en revisión
  'refund_pending',        -- Reembolso pendiente
  'refunded'               -- Operación reembolsada
);

create type public.proof_status as enum ('uploaded', 'accepted', 'rejected');
create type public.reservation_status as enum ('active', 'consumed', 'released');
create type public.movement_direction as enum ('in', 'out');
create type public.movement_kind as enum (
  'opening_balance', 'client_funds_in', 'payout_out', 'refund_out', 'bank_fee',
  'liquidity_purchase', 'liquidity_sale', 'internal_transfer', 'adjustment', 'reversal'
);
create type public.ledger_side as enum ('debit', 'credit');
create type public.incident_status as enum ('open', 'investigating', 'resolved', 'closed');
create type public.incident_severity as enum ('low', 'medium', 'high', 'critical');
create type public.publication_status as enum ('draft', 'approved', 'active', 'disabled', 'expired');
create type public.report_status as enum ('pending', 'generated', 'failed', 'sent');
create type public.notification_channel as enum ('in_app', 'email', 'whatsapp', 'sms');

-- ---------------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------------

-- Mantiene updated_at
create or replace function app.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Bloquea UPDATE y DELETE en tablas inmutables (libro mayor, auditoría, historiales)
create or replace function app.forbid_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'La tabla % es inmutable: % no está permitido. Registre un asiento de corrección.',
    tg_table_name, tg_op
    using errcode = 'P0001';
end $$;

-- Referencia legible para operaciones: AR-YYMMDD-XXXXXX
create or replace function app.generate_reference(prefix text)
returns text language sql volatile as $$
  select prefix || '-' || to_char(now() at time zone 'Europe/Madrid', 'YYMMDD') || '-' ||
         upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6));
$$;

-- Ajustes globales de la plataforma (validez de cotización, plazos, límites)
create table public.platform_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
create trigger platform_settings_touch before update on public.platform_settings
  for each row execute function app.touch_updated_at();
