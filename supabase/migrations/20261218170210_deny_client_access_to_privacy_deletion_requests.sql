drop policy if exists "deny client access to privacy deletion requests" on public.privacy_deletion_requests;
create policy "deny client access to privacy deletion requests"
  on public.privacy_deletion_requests
  for all to anon, authenticated
  using (false) with check (false);
revoke all privileges on table public.privacy_deletion_requests from public, anon, authenticated;
grant select, insert, update on table public.privacy_deletion_requests to service_role;
