-- P.E.R. break-even assumptions are private to each authenticated account.
create table if not exists public.per_user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  fixed_monthly_costs numeric(14,2) null
    check (fixed_monthly_costs is null or fixed_monthly_costs >= 0),
  contribution_per_sale numeric(14,2) null
    check (contribution_per_sale is null or contribution_per_sale >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.per_user_settings enable row level security;

create policy "Users manage their own PER settings"
  on public.per_user_settings
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on table public.per_user_settings from public, anon;
grant select, insert, update on table public.per_user_settings to authenticated;
