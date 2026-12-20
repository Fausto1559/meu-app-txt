-- Start the 30-day trial only after the authenticated user accepts the current legal documents.
-- Existing billing_accounts are deliberately left unchanged; this is a forward-only gate.

create table if not exists public.initial_legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  terms_version varchar(40) not null check (length(btrim(terms_version)) between 1 and 40),
  privacy_version varchar(40) not null check (length(btrim(privacy_version)) between 1 and 40),
  accepted_at timestamptz not null default now(),
  source varchar(40) not null default 'first_access_lgpd'
    check (source = 'first_access_lgpd'),
  constraint initial_legal_acceptances_user_versions_key
    unique (user_id, terms_version, privacy_version)
);

create index if not exists initial_legal_acceptances_user_accepted_at_idx
  on public.initial_legal_acceptances (user_id, accepted_at asc);

alter table public.initial_legal_acceptances enable row level security;
drop policy if exists "deny client access to initial legal acceptances"
  on public.initial_legal_acceptances;
create policy "deny client access to initial legal acceptances"
  on public.initial_legal_acceptances
  for all to anon, authenticated
  using (false) with check (false);
revoke all on table public.initial_legal_acceptances from public, anon, authenticated;
grant select, insert on table public.initial_legal_acceptances to service_role;

create or replace function public.register_initial_legal_acceptance(
  p_user_id uuid,
  p_terms_version text,
  p_privacy_version text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_acceptance public.initial_legal_acceptances%rowtype;
  v_account public.billing_accounts%rowtype;
  v_first_accepted_at timestamptz;
  v_acceptance_created boolean := false;
begin
  if p_user_id is null
     or p_terms_version is null or length(btrim(p_terms_version)) not between 1 and 40
     or p_privacy_version is null or length(btrim(p_privacy_version)) not between 1 and 40 then
    raise exception 'INITIAL_LEGAL_ACCEPTANCE_INVALID' using errcode = '22023';
  end if;

  insert into public.initial_legal_acceptances (
    user_id, terms_version, privacy_version, source
  )
  values (
    p_user_id, btrim(p_terms_version), btrim(p_privacy_version), 'first_access_lgpd'
  )
  on conflict (user_id, terms_version, privacy_version) do nothing;

  get diagnostics v_acceptance_created = row_count;

  select *
    into v_acceptance
  from public.initial_legal_acceptances
  where user_id = p_user_id
    and terms_version = btrim(p_terms_version)
    and privacy_version = btrim(p_privacy_version);

  if not found then
    raise exception 'INITIAL_LEGAL_ACCEPTANCE_NOT_PERSISTED' using errcode = 'P0001';
  end if;

  select min(accepted_at)
    into v_first_accepted_at
  from public.initial_legal_acceptances
  where user_id = p_user_id;

  -- The first verified legal acceptance is the only source for a new trial.
  -- ON CONFLICT preserves every existing trial, paid subscription and account status.
  insert into public.billing_accounts (
    user_id, trial_started_at, trial_ends_at, access_status, created_at, updated_at
  )
  values (
    p_user_id,
    v_first_accepted_at,
    v_first_accepted_at + interval '30 days',
    'trial',
    v_first_accepted_at,
    now()
  )
  on conflict (user_id) do nothing;

  select *
    into v_account
  from public.billing_accounts
  where user_id = p_user_id;

  if not found then
    raise exception 'BILLING_ACCOUNT_NOT_INITIALIZED' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'acceptanceCreated', v_acceptance_created,
    'acceptedAt', v_acceptance.accepted_at,
    'termsVersion', v_acceptance.terms_version,
    'privacyVersion', v_acceptance.privacy_version,
    'trialStartedAt', v_account.trial_started_at,
    'trialEndsAt', v_account.trial_ends_at,
    'accessStatus', v_account.access_status
  );
end;
$function$;

revoke all on function public.register_initial_legal_acceptance(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.register_initial_legal_acceptance(uuid, text, text)
  to service_role;

-- Apply the legal-acceptance gate at the database boundary, including RLS-protected
-- financial writes. The owner role remains an explicit administrative exception.
create or replace function private.has_current_financial_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    exists (
      select 1
      from public.admin_memberships m
      where m.user_id = (select auth.uid())
        and m.role = 'owner'
        and m.is_active = true
    )
    or exists (
      select 1
      from public.billing_accounts ba
      where ba.user_id = (select auth.uid())
        and exists (
          select 1
          from public.initial_legal_acceptances la
          where la.user_id = ba.user_id
            and la.terms_version = '2026-12-13'
            and la.privacy_version = '2026-12-13'
        )
        and (
          (
            ba.access_status = 'trial'
            and ba.trial_ends_at > statement_timestamp()
          )
          or
          (
            ba.access_status = 'active'
            and exists (
              select 1
              from public.subscriptions s
              where s.id = ba.current_subscription_id
                and s.user_id = ba.user_id
                and s.status = 'active'
                and s.current_period_end > statement_timestamp()
            )
          )
          or
          (
            ba.access_status = 'active'
            and exists (
              select 1
              from public.subscriptions s
              where s.id = ba.current_subscription_id
                and s.user_id = ba.user_id
                and s.status = 'canceled'
                and coalesce(
                  nullif(s.metadata->>'accessEndsAt', '')::timestamptz,
                  s.current_period_end
                ) > statement_timestamp()
            )
          )
        )
    ),
    false
  );
$function$;

revoke all on function private.has_current_financial_access() from public, anon, authenticated;
grant execute on function private.has_current_financial_access() to authenticated;

comment on table public.initial_legal_acceptances is
  'Server-side, versioned evidence of first-access legal acceptance. The first accepted_at anchors the one-time 30-day trial.';
comment on function public.register_initial_legal_acceptance(uuid, text, text) is
  'Idempotently records a versioned first-access legal acceptance and initializes a 30-day trial only when no billing account exists.';
