-- =============================================================================
-- APRADA REMIT · 0007 · Notificaciones, informe diario, publicaciones e incidencias
-- =============================================================================

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id),
  channel    public.notification_channel not null default 'in_app',
  type       text not null,
  title      text not null,
  body       text not null,
  data       jsonb not null default '{}'::jsonb,
  order_id   uuid references public.remittance_orders (id),
  sent_at    timestamptz,
  read_at    timestamptz,
  error      text,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- Informe diario de divisas (08:00 Europe/Madrid). Una fila por fecha local.
create table public.daily_fx_reports (
  id                uuid primary key default gen_random_uuid(),
  report_date       date not null unique,
  timezone          text not null default 'Europe/Madrid',
  status            public.report_status not null default 'pending',
  generated_at      timestamptz,
  summary           jsonb,      -- estadísticas, antigüedad por fuente, escenarios
  proposed_rate_eur numeric(20, 8),
  proposed_rate_usd numeric(20, 8),
  pdf_storage_path  text,
  emailed_to        text[],
  emailed_at        timestamptz,
  error             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger daily_fx_reports_touch before update on public.daily_fx_reports
  for each row execute function app.touch_updated_at();

-- PUBLIC RATE SHARING: solo información autorizada
create table public.public_rate_publications (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique default encode(extensions.gen_random_bytes(9), 'hex'),
  title        text not null check (char_length(title) <= 120),
  content      jsonb not null,
  status       public.publication_status not null default 'draft',
  expires_at   timestamptz,
  created_by   uuid not null references public.users (id),
  created_at   timestamptz not null default now(),
  approved_by  uuid references public.users (id),
  approved_at  timestamptz,
  disabled_by  uuid references public.users (id),
  disabled_at  timestamptz,
  view_count   integer not null default 0,
  check (status not in ('approved', 'active') or (approved_by is not null and approved_at is not null)),
  -- Lista blanca de campos publicables: nada de márgenes, rentabilidad ni datos personales
  check (content ?& array['generated_at'] and
         not (content ?| array['margin', 'margin_percent', 'profit', 'cost', 'users', 'orders', 'bank_accounts']))
);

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
  if old is not null and old.status in ('approved', 'active') and new.content is distinct from old.content then
    raise exception 'Una publicación aprobada no se modifica: cree una nueva.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger public_rate_publications_guard before insert or update on public.public_rate_publications
  for each row execute function app.guard_publication_content();

create table public.public_rate_publication_views (
  id             bigint generated always as identity primary key,
  publication_id uuid not null references public.public_rate_publications (id),
  viewed_at      timestamptz not null default now(),
  ip_hash        text,            -- nunca la IP en claro
  user_agent     text check (char_length(user_agent) <= 300),
  referrer       text check (char_length(referrer) <= 300)
);
create index public_rate_publication_views_pub_idx on public.public_rate_publication_views (publication_id, viewed_at);

create table public.incidents (
  id          uuid primary key default gen_random_uuid(),
  reference   text not null unique default app.generate_reference('INC'),
  order_id    uuid references public.remittance_orders (id),
  user_id     uuid references public.users (id),
  severity    public.incident_severity not null default 'medium',
  status      public.incident_status not null default 'open',
  category    text not null check (category in ('payment', 'payout', 'kyc', 'fraud', 'fx', 'treasury', 'technical', 'other')),
  title       text not null,
  description text not null,
  opened_by   uuid references public.users (id),
  assigned_to uuid references public.users (id),
  resolution  text,
  resolved_by uuid references public.users (id),
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (status not in ('resolved', 'closed') or (resolution is not null and resolved_at is not null))
);
create index incidents_open_idx on public.incidents (status, severity) where status in ('open', 'investigating');
create trigger incidents_touch before update on public.incidents
  for each row execute function app.touch_updated_at();
