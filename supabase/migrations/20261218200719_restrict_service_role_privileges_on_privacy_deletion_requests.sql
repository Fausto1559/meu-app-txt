-- Restrict the service role to the operations required by the
-- server-side privacy deletion workflow. Client roles retain no access.
revoke all privileges on table public.privacy_deletion_requests
  from public, anon, authenticated, service_role;

grant select, insert, update on table public.privacy_deletion_requests
  to service_role;
