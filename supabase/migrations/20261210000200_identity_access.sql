-- =============================================================================
-- APRADA REMIT · 0002 · Identidad, perfiles, KYC, roles y permisos
-- =============================================================================

-- Cuenta de aplicación (1:1 con auth.users). Nunca se borra: se cierra.
create table public.users (
  id            uuid primary key references auth.users (id) on delete restrict,
  email         text not null,
  account_type  public.account_type not null default 'client',
  status        public.account_status not null default 'active',
  kyc_status    public.kyc_status not null default 'not_started',
  last_login_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index users_email_key on public.users (lower(email));
create trigger users_touch before update on public.users
  for each row execute function app.touch_updated_at();

-- Datos personales. Los identificadores sensibles se guardan cifrados (AES-256-GCM, capa app)
-- con un hash HMAC para búsquedas y los 4 últimos caracteres para mostrar.
create table public.user_profiles (
  user_id              uuid primary key references public.users (id) on delete restrict,
  first_name           text not null check (char_length(first_name) between 1 and 80),
  last_name            text not null check (char_length(last_name) between 1 and 80),
  phone                text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  country_of_residence char(2) check (country_of_residence ~ '^[A-Z]{2}$'),
  address_line1        text check (char_length(address_line1) <= 160),
  address_line2        text check (char_length(address_line2) <= 160),
  city                 text check (char_length(city) <= 80),
  postal_code          text check (char_length(postal_code) <= 16),
  region               text check (char_length(region) <= 80),
  document_type        text check (document_type in ('passport', 'national_id', 'residence_permit', 'driver_license')),
  document_country     char(2) check (document_country ~ '^[A-Z]{2}$'),
  document_number_enc  text,
  document_number_hash text,
  document_last4       text check (char_length(document_last4) <= 4),
  date_of_birth        date check (date_of_birth > '1900-01-01' and date_of_birth < current_date),
  preferred_locale     text not null default 'es' check (preferred_locale in ('es', 'en')),
  terms_version        text,
  terms_accepted_at    timestamptz,
  privacy_accepted_at  timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index user_profiles_document_hash_idx on public.user_profiles (document_number_hash);
create trigger user_profiles_touch before update on public.user_profiles
  for each row execute function app.touch_updated_at();

-- Verificaciones de identidad: agnósticas del proveedor (manual hoy; KYC externo mañana)
create table public.identity_verifications (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.users (id) on delete restrict,
  provider           text not null default 'manual',
  provider_reference text,
  level              text not null default 'basic' check (level in ('basic', 'enhanced')),
  status             public.kyc_status not null default 'pending',
  document_type      text,
  document_country   char(2),
  submitted_at       timestamptz not null default now(),
  reviewed_at        timestamptz,
  reviewed_by        uuid references public.users (id),
  rejection_reason   text,
  expires_at         timestamptz,
  metadata           jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (provider, provider_reference)
);
create index identity_verifications_user_idx on public.identity_verifications (user_id, created_at desc);
create trigger identity_verifications_touch before update on public.identity_verifications
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Roles y permisos del personal
-- ---------------------------------------------------------------------------
create table public.admin_roles (
  id          smallint generated always as identity primary key,
  code        text not null unique check (code ~ '^[a-z_]+$'),
  name        text not null,
  description text,
  is_system   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.admin_permissions (
  id          smallint generated always as identity primary key,
  code        text not null unique check (code ~ '^[a-z_]+\.[a-z_]+$'),
  module      text not null,
  description text not null
);

create table public.admin_role_permissions (
  role_id       smallint not null references public.admin_roles (id) on delete cascade,
  permission_id smallint not null references public.admin_permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);

-- Asignación de roles al personal (histórica: se revoca, no se borra)
create table public.staff_role_assignments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id) on delete restrict,
  role_id    smallint not null references public.admin_roles (id),
  granted_by uuid references public.users (id),
  granted_at timestamptz not null default now(),
  revoked_by uuid references public.users (id),
  revoked_at timestamptz,
  check (revoked_at is null or revoked_at >= granted_at)
);
create unique index staff_role_assignments_active_key
  on public.staff_role_assignments (user_id, role_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- Funciones de autorización (SECURITY DEFINER para evitar recursión de RLS)
-- ---------------------------------------------------------------------------
create or replace function app.is_staff(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.users u
    join public.staff_role_assignments a on a.user_id = u.id and a.revoked_at is null
    where u.id = p_user and u.account_type = 'staff' and u.status = 'active'
  );
$$;

create or replace function app.has_permission(p_code text, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.users u
    join public.staff_role_assignments a on a.user_id = u.id and a.revoked_at is null
    join public.admin_role_permissions rp on rp.role_id = a.role_id
    join public.admin_permissions p on p.id = rp.permission_id
    where u.id = p_user and u.account_type = 'staff' and u.status = 'active' and p.code = p_code
  );
$$;

-- Sesión con MFA verificada (Authenticator Assurance Level 2)
create or replace function app.is_aal2()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

-- Permiso efectivo de personal: requiere permiso + MFA
create or replace function app.staff_can(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_aal2() and app.has_permission(p_code);
$$;

create or replace function app.my_permissions()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct p.code order by p.code), '{}')
  from public.users u
  join public.staff_role_assignments a on a.user_id = u.id and a.revoked_at is null
  join public.admin_role_permissions rp on rp.role_id = a.role_id
  join public.admin_permissions p on p.id = rp.permission_id
  where u.id = auth.uid() and u.account_type = 'staff' and u.status = 'active';
$$;

grant execute on function app.is_staff(uuid), app.has_permission(text, uuid), app.is_aal2(),
  app.staff_can(text), app.my_permissions() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Alta automática de la cuenta de aplicación al registrarse en Supabase Auth
-- Los datos de registro llegan en raw_user_meta_data (validados también en servidor).
-- ---------------------------------------------------------------------------
create or replace function app.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.users (id, email, account_type)
  values (new.id, new.email, 'client');

  insert into public.user_profiles (
    user_id, first_name, last_name, phone, country_of_residence, preferred_locale,
    terms_version, terms_accepted_at, privacy_accepted_at
  ) values (
    new.id,
    coalesce(nullif(trim(meta ->> 'first_name'), ''), '—'),
    coalesce(nullif(trim(meta ->> 'last_name'), ''), '—'),
    nullif(meta ->> 'phone', ''),
    nullif(upper(meta ->> 'country_of_residence'), ''),
    case when meta ->> 'locale' = 'en' then 'en' else 'es' end,
    nullif(meta ->> 'terms_version', ''),
    case when (meta ->> 'terms_accepted')::boolean then now() end,
    case when (meta ->> 'privacy_accepted')::boolean then now() end
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_auth_user();

-- Sincroniza el email si cambia en Auth
create or replace function app.handle_auth_user_email_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email then
    update public.users set email = new.email where id = new.id;
  end if;
  return new;
end $$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function app.handle_auth_user_email_change();
