-- Account deletion request register and minimal retention for legal evidence.
-- Applied to Supabase homologation project eerqeimqzkgdpvutjfhm only.

alter table public.financial_audit_events
  drop constraint if exists financial_audit_events_actor_user_id_fkey;
alter table public.financial_audit_events
  add constraint financial_audit_events_actor_user_id_fkey
  foreign key (actor_user_id) references auth.users(id) on delete set null;

alter table public.receivable_adjustments
  drop constraint if exists receivable_adjustments_approved_by_fkey;
alter table public.receivable_adjustments
  add constraint receivable_adjustments_approved_by_fkey
  foreign key (approved_by) references auth.users(id) on delete set null;

alter table public.subscriptions alter column user_id drop not null;
alter table public.subscriptions
  drop constraint if exists subscriptions_user_id_fkey;
alter table public.subscriptions
  add constraint subscriptions_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

alter table public.payments alter column user_id drop not null;
alter table public.payments
  drop constraint if exists payments_user_id_fkey;
alter table public.payments
  add constraint payments_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

alter table public.contract_acceptances alter column user_id drop not null;
alter table public.contract_acceptances
  drop constraint if exists contract_acceptances_user_id_fkey;
alter table public.contract_acceptances
  add constraint contract_acceptances_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

create table if not exists public.privacy_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null references auth.users(id) on delete set null,
  status text not null default 'received'
    check (status in ('received','under_review','scheduled','completed','rejected','withdrawn')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  completed_at timestamptz,
  retained_categories text[] not null default '{}',
  retention_reason text,
  operator_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint privacy_deletion_requests_completion_consistency
    check ((status = 'completed') = (completed_at is not null))
);

create unique index if not exists privacy_deletion_requests_one_open_per_user
  on public.privacy_deletion_requests(user_id)
  where user_id is not null and status in ('received','under_review','scheduled');

create index if not exists privacy_deletion_requests_status_requested_idx
  on public.privacy_deletion_requests(status, requested_at);

alter table public.privacy_deletion_requests enable row level security;
revoke all on table public.privacy_deletion_requests from public, anon, authenticated;
grant select, insert, update on table public.privacy_deletion_requests to service_role;

comment on table public.privacy_deletion_requests is
  'Restricted operational register for privacy/account deletion requests. Contains no email or financial payload; user_id is nulled when the Auth account is removed.';
comment on column public.privacy_deletion_requests.retained_categories is
  'Categories retained after review only where a documented legal/regulatory basis or exercise of rights applies.';
comment on column public.privacy_deletion_requests.retention_reason is
  'Specific reason and legal basis for each retained category; must not contain unnecessary personal data.';
