-- Permit authenticated users to clean up only their own private evidence uploads.
-- Additive homologation migration; no bucket is made public.
begin;

drop policy if exists copiloto_evidence_delete_own on storage.objects;
create policy copiloto_evidence_delete_own
on storage.objects
for delete
to authenticated
using (
  bucket_id='copiloto-evidencias'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

commit;
