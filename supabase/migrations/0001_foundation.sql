-- MONEVA AI — Supabase (Postgres) foundation schema, Phase 1.
-- Apply in the Supabase SQL editor or with the Supabase CLI. Free tier is enough.
--
-- Access model: the MONEVA API connects with the service role key and enforces
-- organisation scoping and RBAC in application code, so RLS is enabled with no
-- permissive policies to block accidental anon access.

create extension if not exists "pgcrypto";

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text,
  auth_provider text not null default 'local',
  provider_user_id text,
  name text not null,
  avatar_url text,
  country text,
  locale text not null default 'en',
  timezone text,
  platform_role text not null default 'user' check (platform_role in ('user','moderator','admin')),
  status text not null default 'active' check (status in ('active','suspended','deleted')),
  email_verified_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists idx_users_provider on public.users (auth_provider, provider_user_id)
  where provider_user_id is not null;

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  token_hash text not null unique,
  active_org_id uuid,
  user_agent text,
  ip_hash text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_sessions_user on public.sessions (user_id, expires_at);

create table if not exists public.profiles (
  user_id uuid primary key references public.users (id) on delete cascade,
  headline text,
  bio text,
  experience_level text,
  goals_json jsonb not null default '[]'::jsonb,
  skills_json jsonb not null default '[]'::jsonb,
  interests_json jsonb not null default '[]'::jsonb,
  onboarding_step integer not null default 0,
  onboarding_completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  owner_id uuid not null references public.users (id),
  plan_code text not null default 'free',
  country text,
  currency text not null default 'GBP',
  status text not null default 'active' check (status in ('active','suspended','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.org_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role text not null check (role in ('owner','admin','editor','viewer')),
  status text not null default 'active' check (status in ('invited','active','removed')),
  invited_by uuid,
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);
create index if not exists idx_org_members_user on public.org_members (user_id, status);

create table if not exists public.plans (
  code text primary key,
  name text not null,
  price_month_minor integer not null default 0,
  price_year_minor integer not null default 0,
  currency text not null default 'GBP',
  tagline text,
  features_json jsonb not null default '[]'::jsonb,
  quotas_json jsonb not null default '{}'::jsonb,
  is_public boolean not null default true,
  sort_order integer not null default 0
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  plan_code text not null references public.plans (code),
  status text not null default 'active' check (status in ('trialing','active','past_due','canceled')),
  provider text not null default 'internal',
  provider_ref text,
  period_start timestamptz,
  period_end timestamptz,
  cancel_at timestamptz,
  seats integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_subscriptions_org on public.subscriptions (org_id, status);

create table if not exists public.entitlements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  feature_key text not null,
  limit_value integer not null,
  used_value integer not null default 0,
  period_start timestamptz not null,
  period_end timestamptz not null,
  updated_at timestamptz not null default now(),
  unique (org_id, feature_key, period_start)
);

create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid,
  feature_key text not null,
  quantity integer not null default 1,
  model text,
  tokens_in integer,
  tokens_out integer,
  ref_type text,
  ref_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists idx_usage_org on public.usage_events (org_id, created_at);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid,
  actor_id uuid,
  action text not null,
  entity_type text,
  entity_id text,
  meta_json jsonb,
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_org on public.audit_logs (org_id, created_at desc);

-- Deny-by-default: the API uses the service role, browser clients never query directly.
alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.profiles enable row level security;
alter table public.orgs enable row level security;
alter table public.org_members enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.entitlements enable row level security;
alter table public.usage_events enable row level security;
alter table public.audit_logs enable row level security;

-- Public read-only catalogue for pricing pages rendered with the anon key.
create policy "plans are publicly readable" on public.plans for select using (is_public);

-- Phase 2+ tables (ai_threads, ai_runs, businesses, sites, products, listings,
-- orders, automations, events) ship with their own migrations.
