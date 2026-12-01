create table if not exists public.saas_usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  event_name text not null
    check (event_name in (
      'session_started',
      'financial_record_created',
      'voice_command_used',
      'calculator_used',
      'demo_video_played',
      'trial_paywall_viewed'
    )),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  occurred_at timestamptz not null default now()
);

create index if not exists saas_usage_events_occurred_at_idx
  on public.saas_usage_events (occurred_at desc);
create index if not exists saas_usage_events_user_occurred_idx
  on public.saas_usage_events (user_id, occurred_at desc);
create index if not exists saas_usage_events_name_occurred_idx
  on public.saas_usage_events (event_name, occurred_at desc);
create index if not exists saas_usage_events_session_idx
  on public.saas_usage_events (session_id, occurred_at desc);

alter table public.saas_usage_events enable row level security;
revoke all on table public.saas_usage_events from public, anon, authenticated;
grant select, insert on table public.saas_usage_events to service_role;
