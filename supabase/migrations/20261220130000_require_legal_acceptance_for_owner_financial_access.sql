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
      from public.initial_legal_acceptances la
      where la.user_id = (select auth.uid())
        and la.terms_version = '2026-12-13'
        and la.privacy_version = '2026-12-13'
    )
    and (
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
            (ba.access_status = 'trial' and ba.trial_ends_at > statement_timestamp())
            or (
              ba.access_status = 'active'
              and exists (
                select 1 from public.subscriptions s
                where s.id = ba.current_subscription_id
                  and s.user_id = ba.user_id
                  and s.status = 'active'
                  and s.current_period_end > statement_timestamp()
              )
            )
            or (
              ba.access_status = 'active'
              and exists (
                select 1 from public.subscriptions s
                where s.id = ba.current_subscription_id
                  and s.user_id = ba.user_id
                  and s.status = 'canceled'
                  and coalesce(nullif(s.metadata->>'accessEndsAt', '')::timestamptz,
                               s.current_period_end) > statement_timestamp()
              )
            )
          )
      )
    ),
    false
  );
$function$;
revoke all on function private.has_current_financial_access() from public, anon, authenticated;
grant execute on function private.has_current_financial_access() to authenticated;
