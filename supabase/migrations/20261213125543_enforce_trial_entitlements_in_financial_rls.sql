-- Enforce the 30-day free period and paid entitlement at the database boundary.
-- Users keep read access to their own data after expiration, but mutations stop.
-- An active owner membership retains administrative access.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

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

drop policy if exists "Users manage own financial records" on public.financial_records;
drop policy if exists "Users read own financial records" on public.financial_records;
drop policy if exists "Entitled users insert own financial records" on public.financial_records;
drop policy if exists "Entitled users update own financial records" on public.financial_records;
drop policy if exists "Entitled users delete own financial records" on public.financial_records;

create policy "Users read own financial records"
  on public.financial_records for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Entitled users insert own financial records"
  on public.financial_records for insert to authenticated
  with check ((select auth.uid()) = user_id and (select private.has_current_financial_access()));
create policy "Entitled users update own financial records"
  on public.financial_records for update to authenticated
  using ((select auth.uid()) = user_id and (select private.has_current_financial_access()))
  with check ((select auth.uid()) = user_id and (select private.has_current_financial_access()));
create policy "Entitled users delete own financial records"
  on public.financial_records for delete to authenticated
  using ((select auth.uid()) = user_id and (select private.has_current_financial_access()));

drop policy if exists "Users manage own card machines" on public.card_machines;
drop policy if exists "Users read own card machines" on public.card_machines;
drop policy if exists "Entitled users insert own card machines" on public.card_machines;
drop policy if exists "Entitled users update own card machines" on public.card_machines;
drop policy if exists "Entitled users delete own card machines" on public.card_machines;

create policy "Users read own card machines"
  on public.card_machines for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Entitled users insert own card machines"
  on public.card_machines for insert to authenticated
  with check ((select auth.uid()) = user_id and (select private.has_current_financial_access()));
create policy "Entitled users update own card machines"
  on public.card_machines for update to authenticated
  using ((select auth.uid()) = user_id and (select private.has_current_financial_access()))
  with check ((select auth.uid()) = user_id and (select private.has_current_financial_access()));
create policy "Entitled users delete own card machines"
  on public.card_machines for delete to authenticated
  using ((select auth.uid()) = user_id and (select private.has_current_financial_access()));

drop policy if exists "Users manage their own PER settings" on public.per_user_settings;
drop policy if exists "Users read their own PER settings" on public.per_user_settings;
drop policy if exists "Entitled users insert their own PER settings" on public.per_user_settings;
drop policy if exists "Entitled users update their own PER settings" on public.per_user_settings;

create policy "Users read their own PER settings"
  on public.per_user_settings for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Entitled users insert their own PER settings"
  on public.per_user_settings for insert to authenticated
  with check ((select auth.uid()) = user_id and (select private.has_current_financial_access()));
create policy "Entitled users update their own PER settings"
  on public.per_user_settings for update to authenticated
  using ((select auth.uid()) = user_id and (select private.has_current_financial_access()))
  with check ((select auth.uid()) = user_id and (select private.has_current_financial_access()));

comment on function private.has_current_financial_access() is
  'Returns whether auth.uid() is an active owner or has a valid trial or paid subscription period. Used only by entitlement RLS policies.';
