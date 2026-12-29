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

