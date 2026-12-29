-- P127 security regression setup against the real financial tables and policies.
-- This runs only in the disposable PostgreSQL 17 CI database, after the exact
-- prerequisite migrations that create the current schema and SELECT/WRITE gates.
\set ON_ERROR_STOP on

CREATE SCHEMA p127_test;
REVOKE ALL ON SCHEMA p127_test FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA p127_test TO authenticated;

CREATE TABLE p127_test.expected_tables (tablename text PRIMARY KEY);
INSERT INTO p127_test.expected_tables(tablename) VALUES
 ('card_machines'),
 ('collection_events'),
 ('collection_message_templates'),
 ('collection_schedules'),
 ('customers'),
 ('evidence_files'),
 ('expense_payment_reversals'),
 ('expense_payments'),
 ('expense_recurrences'),
 ('expenses'),
 ('fiado_limit_exceptions'),
 ('financial_audit_events'),
 ('financial_record_entries'),
 ('financial_records'),
 ('legacy_financial_snapshots'),
 ('legacy_record_mappings'),
 ('payment_machines'),
 ('payment_promises'),
 ('per_actions'),
 ('per_occurrence_results'),
 ('per_occurrences'),
 ('per_user_settings'),
 ('receivable_adjustments'),
 ('receivable_payment_reversals'),
 ('receivable_payments'),
 ('receivables'),
 ('sales');

-- Verify that the exact 27 original legal SELECT gates exist before P127.
DO $$
DECLARE
  v_count integer;
  v_missing text;
BEGIN
  SELECT count(*) INTO v_count
  FROM pg_policies p
  JOIN p127_test.expected_tables t ON t.tablename=p.tablename
  WHERE p.schemaname='public'
    AND p.policyname='Legal acceptance required to read ' || p.tablename
    AND p.cmd='SELECT'
    AND p.permissive='RESTRICTIVE';
  IF v_count <> 27 THEN
    RAISE EXCEPTION 'P127 TEST SETUP: expected 27 pre-existing legal SELECT gates, found %',v_count;
  END IF;

  SELECT string_agg(t.tablename,', ' ORDER BY t.tablename) INTO v_missing
  FROM p127_test.expected_tables t
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=t.tablename
      AND c.relkind IN ('r','p') AND c.relrowsecurity
  );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'P127 TEST SETUP: tables missing or RLS disabled: %',v_missing;
  END IF;
END $$;

-- Snapshot every policy and table ACL before P127. The assertions compare all
-- non-legal SELECT policies and every write policy byte-for-byte afterwards.
CREATE TABLE p127_test.policy_snapshot AS
SELECT p.schemaname,p.tablename,p.policyname,p.permissive,p.roles::text AS roles,
       p.cmd,p.qual,p.with_check
FROM pg_policies p
JOIN p127_test.expected_tables t ON t.tablename=p.tablename
WHERE p.schemaname='public';

CREATE TABLE p127_test.table_acl_snapshot AS
SELECT t.tablename,c.relrowsecurity,c.relforcerowsecurity,
       coalesce(c.relacl::text,'<default>') AS relacl
FROM p127_test.expected_tables t
JOIN pg_class c ON c.relname=t.tablename
JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public';

CREATE TABLE p127_test.financial_access_snapshot AS
SELECT pg_get_functiondef(p.oid) AS definition,
       coalesce(p.proacl::text,'<default>') AS acl
FROM pg_proc p
WHERE p.oid='private.has_current_financial_access()'::regprocedure;

GRANT EXECUTE ON FUNCTION p127_test.assert(boolean,text) TO authenticated;

-- Use isolated identities that do not overlap the other CI fixtures.
INSERT INTO auth.users(id) VALUES
 ('91000000-0000-4000-8000-000000000001'),
 ('91000000-0000-4000-8000-000000000002'),
 ('91000000-0000-4000-8000-000000000003'),
 ('91000000-0000-4000-8000-000000000004'),
 ('91000000-0000-4000-8000-000000000005'),
 ('91000000-0000-4000-8000-000000000006'),
 ('91000000-0000-4000-8000-000000000007');

-- All except user 6 accepted the current legal versions. User 7 is an active
-- administrative owner without a billing row; user 1-6 exercise each state.
INSERT INTO public.initial_legal_acceptances(user_id,terms_version,privacy_version) VALUES
 ('91000000-0000-4000-8000-000000000001','2026-12-13','2026-12-13'),
 ('91000000-0000-4000-8000-000000000002','2026-12-13','2026-12-13'),
 ('91000000-0000-4000-8000-000000000003','2026-12-13','2026-12-13'),
 ('91000000-0000-4000-8000-000000000004','2026-12-13','2026-12-13'),
 ('91000000-0000-4000-8000-000000000005','2026-12-13','2026-12-13'),
 ('91000000-0000-4000-8000-000000000007','2026-12-13','2026-12-13');

INSERT INTO public.billing_accounts(user_id,trial_started_at,trial_ends_at,access_status)
VALUES
 ('91000000-0000-4000-8000-000000000001','2026-11-01T00:00:00Z','2026-12-01T00:00:00Z','suspended'),
 ('91000000-0000-4000-8000-000000000002','2026-11-01T00:00:00Z','2026-12-01T00:00:00Z','expired'),
 ('91000000-0000-4000-8000-000000000003','2026-11-01T00:00:00Z','2026-12-01T00:00:00Z','past_due'),
 ('91000000-0000-4000-8000-000000000004','2026-12-13T00:00:00Z','2027-01-12T00:00:00Z','trial'),
 ('91000000-0000-4000-8000-000000000005','2026-11-01T00:00:00Z','2026-12-01T00:00:00Z','active'),
 ('91000000-0000-4000-8000-000000000006','2026-11-01T00:00:00Z','2026-12-01T00:00:00Z','suspended');

INSERT INTO public.admin_memberships(user_id,role,is_active)
VALUES ('91000000-0000-4000-8000-000000000007','owner',true);

INSERT INTO public.per_user_settings(user_id)
SELECT id FROM auth.users
WHERE id BETWEEN '91000000-0000-4000-8000-000000000001'::uuid
             AND '91000000-0000-4000-8000-000000000007'::uuid
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.financial_records(user_id,records) VALUES
 ('91000000-0000-4000-8000-000000000001','[{"id":"p127-suspended"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000002','[{"id":"p127-expired"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000003','[{"id":"p127-past-due"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000004','[{"id":"p127-trial"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000005','[{"id":"p127-active"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000006','[{"id":"p127-no-consent"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000007','[{"id":"p127-owner"}]'::jsonb);

INSERT INTO public.card_machines(user_id,machines) VALUES
 ('91000000-0000-4000-8000-000000000001','[{"id":"p127-suspended-machine"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000002','[{"id":"p127-expired-machine"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000003','[{"id":"p127-past-due-machine"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000004','[{"id":"p127-trial-machine"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000005','[{"id":"p127-active-machine"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000006','[{"id":"p127-no-consent-machine"}]'::jsonb),
 ('91000000-0000-4000-8000-000000000007','[{"id":"p127-owner-machine"}]'::jsonb);

INSERT INTO public.financial_record_entries(user_id,record_id,record_type,record_data)
SELECT id,'p127-real-row','p127_test',jsonb_build_object('id','p127-real-row')
FROM auth.users
WHERE id BETWEEN '91000000-0000-4000-8000-000000000001'::uuid
             AND '91000000-0000-4000-8000-000000000007'::uuid;

INSERT INTO public.customers(id,user_id,name) VALUES
 ('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','P127 Titular 1'),
 ('92000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002','P127 Titular 2'),
 ('92000000-0000-4000-8000-000000000006','91000000-0000-4000-8000-000000000006','P127 Sem aceite');

INSERT INTO public.sales(id,user_id,customer_id,description,sale_date,total_amount) VALUES
 ('93000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','P127 venda titular 1',now(),25),
 ('93000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002','92000000-0000-4000-8000-000000000002','P127 venda titular 2',now(),35),
 ('93000000-0000-4000-8000-000000000006','91000000-0000-4000-8000-000000000006','92000000-0000-4000-8000-000000000006','P127 venda sem aceite',now(),45);

INSERT INTO public.receivables(id,user_id,sale_id,customer_id,receivable_type,payment_method,amount_due,due_date,origin_description) VALUES
 ('94000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','customer_credit','pix',25,current_date,'P127 recebível titular 1'),
 ('94000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002','93000000-0000-4000-8000-000000000002','92000000-0000-4000-8000-000000000002','customer_credit','pix',35,current_date,'P127 recebível titular 2'),
 ('94000000-0000-4000-8000-000000000006','91000000-0000-4000-8000-000000000006','93000000-0000-4000-8000-000000000006','92000000-0000-4000-8000-000000000006','customer_credit','pix',45,current_date,'P127 recebível sem aceite');
