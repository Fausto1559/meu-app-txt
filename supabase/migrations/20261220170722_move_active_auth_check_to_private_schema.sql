-- Keep the private-evidence Auth check callable by RLS, but remove its public RPC surface.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_active_auth_user()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, auth
as $function$
  select exists (
    select 1
    from auth.users
    where id = auth.uid()
  );
$function$;

revoke all on function private.is_active_auth_user() from public, anon;
grant execute on function private.is_active_auth_user() to authenticated;

drop policy if exists copiloto_evidence_read_own on storage.objects;
drop policy if exists copiloto_evidence_insert_own on storage.objects;
drop policy if exists copiloto_evidence_delete_own on storage.objects;

create policy copiloto_evidence_read_own
on storage.objects for select to authenticated
using (
  bucket_id = 'copiloto-evidencias'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.is_active_auth_user())
);

create policy copiloto_evidence_insert_own
on storage.objects for insert to authenticated
with check (
  bucket_id = 'copiloto-evidencias'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.is_active_auth_user())
);

create policy copiloto_evidence_delete_own
on storage.objects for delete to authenticated
using (
  bucket_id = 'copiloto-evidencias'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.is_active_auth_user())
);

drop function if exists public.is_active_auth_user();

do $check$
begin
  if has_function_privilege('anon', 'private.is_active_auth_user()', 'EXECUTE') then
    raise exception 'anon must not execute private Auth helper';
  end if;
  if not has_function_privilege('authenticated', 'private.is_active_auth_user()', 'EXECUTE') then
    raise exception 'authenticated must execute private Auth helper for Storage RLS';
  end if;
  if to_regprocedure('public.is_active_auth_user()') is not null then
    raise exception 'public Auth helper must be removed';
  end if;
  if (select count(*) from pg_policies
      where schemaname='storage' and tablename='objects'
        and policyname in ('copiloto_evidence_read_own','copiloto_evidence_insert_own','copiloto_evidence_delete_own')
        and (coalesce(qual,'') || coalesce(with_check,'')) like '%private.is_active_auth_user%') <> 3 then
    raise exception 'all three evidence policies must use the private Auth helper';
  end if;
end;
$check$;
