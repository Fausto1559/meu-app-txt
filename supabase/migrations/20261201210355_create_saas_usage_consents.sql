create table if not exists public.saas_usage_consents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  consent_version text not null check (length(btrim(consent_version)) between 1 and 40),
  accepted_at timestamptz not null default now(),
  revoked_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.saas_usage_consents enable row level security;
revoke all on table public.saas_usage_consents from public, anon, authenticated;
grant select, insert, update on table public.saas_usage_consents to service_role;
