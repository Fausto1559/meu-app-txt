-- P127 restricted data-recovery integration test.
-- Executed only against the disposable PostgreSQL 17 database created by CI.
\set ON_ERROR_STOP on

-- The workflow has already applied the approved baseline migrations and created
-- Supabase-compatible anon/authenticated/service_role, auth.uid(), and private.
CREATE TABLE public.p127_recovery_test_records (
  id integer PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  payload text NOT NULL
);
ALTER TABLE public.p127_recovery_test_records ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.p127_recovery_test_records TO authenticated;
CREATE POLICY "Users read own P127 recovery test records"
  ON public.p127_recovery_test_records FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Legal acceptance required to read p127_recovery_test_records"
  ON public.p127_recovery_test_records AS RESTRICTIVE FOR SELECT TO authenticated
  USING (false);
CREATE POLICY "P127 financial writes require current entitlement"
  ON public.p127_recovery_test_records FOR INSERT TO authenticated
  WITH CHECK (false);
CREATE POLICY "P127 financial updates require current entitlement"
  ON public.p127_recovery_test_records FOR UPDATE TO authenticated
  USING (false) WITH CHECK (false);
CREATE POLICY "P127 financial deletes require current entitlement"
  ON public.p127_recovery_test_records FOR DELETE TO authenticated
  USING (false);

INSERT INTO auth.users(id) VALUES
 ('10000000-0000-4000-8000-000000000001'),
 ('20000000-0000-4000-8000-000000000002'),
 ('30000000-0000-4000-8000-000000000003'),
 ('40000000-0000-4000-8000-000000000004'),
 ('50000000-0000-4000-8000-000000000005'),
 ('60000000-0000-4000-8000-000000000006'),
 ('70000000-0000-4000-8000-000000000007');

INSERT INTO public.initial_legal_acceptances(user_id,terms_version,privacy_version)
SELECT id,'2026-12-13','2026-12-13' FROM auth.users
WHERE id <> '60000000-0000-4000-8000-000000000006';

INSERT INTO public.billing_accounts(user_id,access_status) VALUES
 ('10000000-0000-4000-8000-000000000001','suspended'),
 ('20000000-0000-4000-8000-000000000002','expired'),
 ('30000000-0000-4000-8000-000000000003','past_due'),
 ('40000000-0000-4000-8000-000000000004','trial'),
 ('50000000-0000-4000-8000-000000000005','active'),
 ('60000000-0000-4000-8000-000000000006','suspended');
INSERT INTO public.admin_memberships(user_id,role,is_active)
VALUES ('70000000-0000-4000-8000-000000000007','owner',true);

INSERT INTO public.p127_recovery_test_records(id,user_id,payload) VALUES
 (1,'10000000-0000-4000-8000-000000000001','suspended'),
 (2,'20000000-0000-4000-8000-000000000002','expired'),
 (3,'30000000-0000-4000-8000-000000000003','past_due'),
 (4,'40000000-0000-4000-8000-000000000004','trial'),
 (5,'50000000-0000-4000-8000-000000000005','active'),
 (6,'60000000-0000-4000-8000-000000000006','missing-consent'),
 (7,'70000000-0000-4000-8000-000000000007','admin-owner');

-- Execute the exact migration under review, not a copied approximation.
\ir ../../supabase/migrations/20261229130000_allow_restricted_data_recovery_during_suspension.sql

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
  NOT has_function_privilege('anon','private.has_current_data_recovery_access()','EXECUTE')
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
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='suspended' FROM public.p127_recovery_test_records),'suspended owner reads own data only');
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='expired' FROM public.p127_recovery_test_records),'expired owner reads own data only');
SELECT set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='past_due' FROM public.p127_recovery_test_records),'past_due owner reads own data only');
SELECT set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000004',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='trial' FROM public.p127_recovery_test_records),'trial owner reads own data only');
SELECT set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000005',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='active' FROM public.p127_recovery_test_records),'active owner reads own data only');
SELECT set_config('request.jwt.claim.sub','70000000-0000-4000-8000-000000000007',false);
SELECT public.p127_assert((SELECT count(*)=1 AND min(payload)='admin-owner' FROM public.p127_recovery_test_records),'active administrative owner can read own data');
SELECT set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000006',false);
SELECT public.p127_assert((SELECT count(*)=0 FROM public.p127_recovery_test_records),'missing legal acceptance blocks reads');

-- Suspended user may not perform financial writes despite recovery SELECT access.
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
DO $$
BEGIN
  BEGIN
    INSERT INTO public.p127_recovery_test_records(id,user_id,payload)
    VALUES (99,'10000000-0000-4000-8000-000000000001','must-not-write');
    RAISE EXCEPTION 'P127 ASSERTION FAILED: financial INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
RESET ROLE;

SELECT 'P127_RESTRICTED_RECOVERY_ASSERTIONS_PASS' AS result;
