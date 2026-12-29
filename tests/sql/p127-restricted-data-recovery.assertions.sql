-- P127 assertions against the real 27 legal-gated financial tables.
\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION p127_test.assert(p_ok boolean,p_label text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $
BEGIN
  IF NOT COALESCE(p_ok,false) THEN
    RAISE EXCEPTION 'P127 ASSERTION FAILED: %',p_label;
  END IF;
END $;
REVOKE ALL ON FUNCTION p127_test.assert(boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION p127_test.assert(boolean,text) TO authenticated;

-- Every one of the 27 original restrictive SELECT gates is now routed through
-- the P127 recovery helper, and no extra or missing target is accepted.
SELECT p127_test.assert(
  (SELECT count(*)=27
   FROM pg_policies p
   JOIN p127_test.expected_tables t ON t.tablename=p.tablename
   WHERE p.schemaname='public'
     AND p.policyname='Legal acceptance required to read ' || p.tablename
     AND p.cmd='SELECT' AND p.permissive='RESTRICTIVE'
     AND p.qual LIKE '%has_current_data_recovery_access%'),
  'all 27 actual restrictive legal SELECT gates were replaced by P127'
);

SELECT p127_test.assert(
  NOT EXISTS (
    SELECT 1 FROM p127_test.expected_tables t
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname='public' AND p.tablename=t.tablename
        AND p.policyname='Legal acceptance required to read ' || t.tablename
        AND p.cmd='SELECT' AND p.permissive='RESTRICTIVE'
        AND p.qual LIKE '%has_current_data_recovery_access%'
    )
  ),
  'each expected real table has its P127 restrictive gate'
);

-- Compare all original non-legal policies exactly. This includes every
-- permissive tenant ownership policy and every INSERT/UPDATE/DELETE policy.
SELECT p127_test.assert(
  NOT EXISTS (
    (SELECT tablename,policyname,permissive,roles,cmd,qual,with_check
     FROM p127_test.policy_snapshot
     WHERE policyname NOT LIKE 'Legal acceptance required to read %')
    EXCEPT
    (SELECT tablename,policyname,permissive,roles::text,cmd,qual,with_check
     FROM pg_policies
     WHERE schemaname='public'
       AND tablename IN (SELECT tablename FROM p127_test.expected_tables)
       AND policyname NOT LIKE 'Legal acceptance required to read %')
  )
  AND NOT EXISTS (
    (SELECT tablename,policyname,permissive,roles::text,cmd,qual,with_check
     FROM pg_policies
     WHERE schemaname='public'
       AND tablename IN (SELECT tablename FROM p127_test.expected_tables)
       AND policyname NOT LIKE 'Legal acceptance required to read %')
    EXCEPT
    (SELECT tablename,policyname,permissive,roles,cmd,qual,with_check
     FROM p127_test.policy_snapshot
     WHERE policyname NOT LIKE 'Legal acceptance required to read %')
  ),
  'all non-legal policies, tenant predicates and write policies are unchanged'
);

SELECT p127_test.assert(
  NOT EXISTS (
    SELECT 1
    FROM p127_test.table_acl_snapshot s
    JOIN pg_class c ON c.relname=s.tablename
    JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public'
    WHERE s.relrowsecurity IS DISTINCT FROM c.relrowsecurity
       OR s.relforcerowsecurity IS DISTINCT FROM c.relforcerowsecurity
       OR s.relacl IS DISTINCT FROM coalesce(c.relacl::text,'<default>')
  ),
  'RLS enabled/forced flags and table ACLs are unchanged'
);

SELECT p127_test.assert(
  (SELECT count(*)=1
   FROM p127_test.financial_access_snapshot s
   JOIN pg_proc p ON p.oid='private.has_current_financial_access()'::regprocedure
   WHERE s.definition=pg_get_functiondef(p.oid)
     AND s.acl=coalesce(p.proacl::text,'<default>')),
  'financial write-entitlement helper definition and ACL are unchanged'
);

SELECT p127_test.assert(
  NOT has_function_privilege('anon','private.has_current_data_recovery_access()','EXECUTE')
  AND NOT EXISTS (
    SELECT 1 FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
    WHERE p.oid='private.has_current_data_recovery_access()'::regprocedure
      AND acl.grantee=0 AND acl.privilege_type='EXECUTE'
  )
  AND has_function_privilege('authenticated','private.has_current_data_recovery_access()','EXECUTE'),
  'P127 helper is executable by authenticated but not anon or PUBLIC'
);

-- The real financial schema is exercised under authenticated RLS. The user
-- in each state sees their own records in every populated target table only.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',false);
SELECT p127_test.assert((SELECT count(*)=1 FROM public.financial_records),'suspended user reads own financial snapshot');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.card_machines),'suspended user reads own card-machine data');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.per_user_settings),'suspended user reads own PER settings');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.customers),'suspended user reads own customer');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.sales),'suspended user reads own sale');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.receivables),'suspended user reads own receivable');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.financial_record_entries),'suspended user reads own ledger entry');

-- Cross-tenant isolation: user 1 must not see user 2's rows, then user 2
-- must not see user 1's rows.
SELECT p127_test.assert((SELECT count(*)=0 FROM public.customers WHERE user_id='91000000-0000-4000-8000-000000000002'),'tenant 1 cannot read tenant 2 customer');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.sales WHERE user_id='91000000-0000-4000-8000-000000000002'),'tenant 1 cannot read tenant 2 sale');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.receivables WHERE user_id='91000000-0000-4000-8000-000000000002'),'tenant 1 cannot read tenant 2 receivable');

SELECT set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',false);
SELECT p127_test.assert((SELECT count(*)=1 FROM public.financial_records),'expired user reads own snapshot');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.card_machines),'expired user reads own card machines');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.customers),'expired user reads own customer');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.sales),'expired user reads own sale');
SELECT p127_test.assert((SELECT count(*)=1 FROM public.receivables),'expired user reads own receivable');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.customers WHERE user_id='91000000-0000-4000-8000-000000000001'),'tenant 2 cannot read tenant 1 customer');

-- Remaining access states: past_due, trial, active, admin owner.
SELECT set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000003',false);
SELECT p127_test.assert((SELECT count(*)=1 FROM public.financial_records),'past_due user reads own data');
SELECT set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000004',false);
SELECT p127_test.assert((SELECT count(*)=1 FROM public.financial_records),'trial user reads own data');
SELECT set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000005',false);
SELECT p127_test.assert((SELECT count(*)=1 FROM public.financial_records),'active user reads own data');
SELECT set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000007',false);
SELECT p127_test.assert((SELECT count(*)=1 FROM public.financial_records),'active admin owner reads own data');

-- Missing current legal acceptance blocks all 27 restrictive gates even though
-- billing_accounts contains suspended status and a real financial row exists.
SELECT set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000006',false);
SELECT p127_test.assert((SELECT count(*)=0 FROM public.financial_records),'no-consent user cannot read snapshot');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.card_machines),'no-consent user cannot read card machines');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.per_user_settings),'no-consent user cannot read PER settings');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.customers),'no-consent user cannot read customer');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.sales),'no-consent user cannot read sale');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.receivables),'no-consent user cannot read receivable');
SELECT p127_test.assert((SELECT count(*)=0 FROM public.financial_record_entries),'no-consent user cannot read ledger entry');

-- A suspended account may read retained financial data but cannot mutate it.
SELECT set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',false);
DO $$
DECLARE
  v_rows integer;
BEGIN
  BEGIN
    INSERT INTO public.financial_records(user_id,records)
    VALUES ('91000000-0000-4000-8000-000000000001','[{"id":"write-must-fail"}]');
    RAISE EXCEPTION 'P127 ASSERTION FAILED: suspended financial INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE public.financial_records SET records='[]'::jsonb
  WHERE user_id='91000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  IF v_rows<>0 THEN RAISE EXCEPTION 'P127 ASSERTION FAILED: suspended financial UPDATE changed % rows',v_rows; END IF;

  DELETE FROM public.financial_records
  WHERE user_id='91000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  IF v_rows<>0 THEN RAISE EXCEPTION 'P127 ASSERTION FAILED: suspended financial DELETE changed % rows',v_rows; END IF;

  BEGIN
    INSERT INTO public.card_machines(user_id,machines)
    VALUES ('91000000-0000-4000-8000-000000000001','[{"id":"write-must-fail"}]');
    RAISE EXCEPTION 'P127 ASSERTION FAILED: suspended card-machine INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE public.card_machines SET machines='[]'::jsonb
  WHERE user_id='91000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  IF v_rows<>0 THEN RAISE EXCEPTION 'P127 ASSERTION FAILED: suspended card-machine UPDATE changed % rows',v_rows; END IF;

  UPDATE public.per_user_settings SET fixed_monthly_costs=99
  WHERE user_id='91000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  IF v_rows<>0 THEN RAISE EXCEPTION 'P127 ASSERTION FAILED: suspended PER settings UPDATE changed % rows',v_rows; END IF;
END $$;
RESET ROLE;

SELECT 'P127_REAL_SCHEMA_27_POLICY_RECOVERY_ASSERTIONS_PASS' AS result;
