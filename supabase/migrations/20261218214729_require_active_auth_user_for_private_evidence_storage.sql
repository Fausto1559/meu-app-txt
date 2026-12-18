-- Prevent stale access JWTs from using private evidence Storage after Auth deletion.
-- The Auth user must still exist for read, insert, or delete in this private bucket.
create or replace function public.is_active_auth_user()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, auth
as $$
  select exists (
    select 1
    from auth.users
    where id = auth.uid()
  );
$$;

revoke all on function public.is_active_auth_user() from public;
revoke all on function public.is_active_auth_user() from anon;
grant execute on function public.is_active_auth_user() to authenticated;

drop policy if exists copiloto_evidence_read_own on storage.objects;
drop policy if exists copiloto_evidence_insert_own on storage.objects;
drop policy if exists copiloto_evidence_delete_own on storage.objects;

create policy copiloto_evidence_read_own
on storage.objects
for select
to authenticated
using (
  bucket_id = 'copiloto-evidencias'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select public.is_active_auth_user())
);

create policy copiloto_evidence_insert_own
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'copiloto-evidencias'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select public.is_active_auth_user())
);

create policy copiloto_evidence_delete_own
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'copiloto-evidencias'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select public.is_active_auth_user())
);

do $$
begin
  if has_function_privilege('anon', 'public.is_active_auth_user()', 'EXECUTE') then
    raise exception 'anon must not execute is_active_auth_user';
  end if;
  if not has_function_privilege('authenticated', 'public.is_active_auth_user()', 'EXECUTE') then
    raise exception 'authenticated must execute is_active_auth_user';
  end if;
  if (select count(*) from pg_policies
      where schemaname='storage' and tablename='objects'
        and policyname in ('copiloto_evidence_read_own','copiloto_evidence_insert_own','copiloto_evidence_delete_own')
        and coalesce(qual,'') || coalesce(with_check,'') like '%is_active_auth_user%') <> 3 then
    raise exception 'all three evidence policies must check active Auth user';
  end if;
end;
$$;
