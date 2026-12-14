-- Explicitly deny direct Data API access to the internal service-managed limiter.
-- service_role retains its existing grants and bypasses RLS; anon/authenticated remain denied.
begin;

drop policy if exists api_user_rate_limits_deny_clients on public.api_user_rate_limits;
create policy api_user_rate_limits_deny_clients
on public.api_user_rate_limits
for all
to anon, authenticated
using (false)
with check (false);

commit;
