-- Re-run after correcting isolated fixture identities.
CREATE OR REPLACE FUNCTION public.p127_assert(p_ok boolean,p_label text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT COALESCE(p_ok,false) THEN
    RAISE EXCEPTION 'P127 ASSERTION FAILED: %',p_label;
  END IF;
END $$;

SELECT public.p127_assert(
  (SELECT count(*)=1 FROM pg_policies
   WHERE schemaname='public' AND tablename='p127_recovery_test_records'
     AND policyname='Legal acceptance required to read p127_recovery_test_records'
     AND cmd='SELECT' AND permissive='RESTRICTIVE'
     AND qual LIKE '%has_current_data_recovery_access%'),
  'migration replaced the intended restrictive SELECT policy'
);
SELECT public.p127_assert(
  (SELECT count(*)=3 FROM pg_policies
   WHERE schemaname='public' AND tablename='p127_recovery_test_records'
     AND cmd IN ('INSERT','UPDATE','DELETE')),
  'all financial write policies remain'
);
SELECT public.p127_assert(
  (SELECT count(*)=1 FROM pg_policies
   WHERE schemaname='public' AND tablename='p127_recovery_test_records'
     AND policyname='Users read own P127 recovery test records' AND cmd='SELECT'),
  'permissive own-user SELECT policy remains'
);
SELECT public.p127_assert(
  NOT EXISTS (
    SELECT 1 FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid='private.has_current_data_recovery_access()'::regprocedure
      AND a.grantee=0 AND a.privilege_type='EXECUTE'
  )
  AND NOT EXISTS (
    SELECT 1 FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid='private.has_current_data_recovery_access()'::regprocedure
      AND a.grantee=0 AND a.privilege_type='EXECUTE'
  )
  AND has_function_privilege('authenticated','private.has_current_data_recovery_access()','EXECUTE'),
  'helper is executable by authenticated but not anon/PUBLIC'
);

-- Each eligible state can read exactly its own preserved row.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='suspended' FROM public.p127_recovery_test_records),'suspended owner reads own data only');
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='expired' FROM public.p127_recovery_test_records),'expired owner reads own data only');
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='past_due' FROM public.p127_recovery_test_records),'past_due owner reads own data only');
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='trial' FROM public.p127_recovery_test_records),'trial owner reads own data only');
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='active' FROM public.p127_recovery_test_records),'active owner reads own data only');
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='admin-owner' FROM public.p127_recovery_test_records),'active administrative owner can read own data');
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',false);
SELECT public.p127_assert((SELECT count(*)=0 FROM public.p127_recovery_test_records),'missing legal acceptance blocks reads');

-- Suspended user may not perform financial writes despite recovery SELECT access.
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',false);
DO $$
BEGIN
  BEGIN
    INSERT INTO public.p127_recovery_test_records(id,user_id,payload)
    VALUES (99,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','must-not-write');
    RAISE EXCEPTION 'P127 ASSERTION FAILED: financial INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
RESET ROLE;

SELECT 'P127_RESTRICTED_RECOVERY_ASSERTIONS_PASS' AS result;
