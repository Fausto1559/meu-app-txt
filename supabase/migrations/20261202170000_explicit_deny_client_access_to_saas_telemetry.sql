-- Explicitly document the intended deny-by-default boundary for SaaS telemetry.
-- These tables are written/read only by trusted server-side service_role code.
-- Do not add client policies here: consent and event ingestion are server-managed.

drop policy if exists "deny client access to saas usage events" on public.saas_usage_events;
create policy "deny client access to saas usage events"
on public.saas_usage_events
for all
to anon, authenticated
using (false)
with check (false);

drop policy if exists "deny client access to saas usage consents" on public.saas_usage_consents;
create policy "deny client access to saas usage consents"
on public.saas_usage_consents
for all
to anon, authenticated
using (false)
with check (false);

revoke all on table public.saas_usage_events from public, anon, authenticated;
grant select, insert on table public.saas_usage_events to service_role;

revoke all on table public.saas_usage_consents from public, anon, authenticated;
grant select, insert, update on table public.saas_usage_consents to service_role;
