create table if not exists public.contract_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  terms_version varchar(40) not null,
  privacy_version varchar(40) not null,
  plan_key varchar(40) not null check (plan_key in ('essencial','profissional','pro')),
  monthly_value numeric(10,2) not null check (monthly_value > 0),
  billing_type varchar(16) not null check (billing_type in ('PIX','BOLETO')),
  source varchar(40) not null default 'web_checkout' check (source = 'web_checkout'),
  accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists contract_acceptances_user_accepted_at_idx
  on public.contract_acceptances (user_id, accepted_at desc);
alter table public.contract_acceptances enable row level security;
create policy "deny client access to contract acceptances"
  on public.contract_acceptances for all to anon, authenticated using (false) with check (false);
revoke all on table public.contract_acceptances from public, anon, authenticated;
grant insert on table public.contract_acceptances to service_role;
