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

-- This CI harness intentionally omits the billing/legal baseline migrations.
-- Create only the three minimum source tables required by the recovery helper.
CREATE TABLE IF NOT EXISTS public.initial_legal_acceptances (
  user_id uuid NOT NULL REFERENCES auth.users(id),
  terms_version text NOT NULL,
  privacy_version text NOT NULL
);
CREATE TABLE IF NOT EXISTS public.admin_memberships (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  role text NOT NULL,
  is_active boolean NOT NULL
);
CREATE TABLE IF NOT EXISTS public.billing_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  access_status text NOT NULL
);

INSERT INTO auth.users(id) VALUES
 ('30000000-0000-4000-8000-000000000003'),
 ('40000000-0000-4000-8000-000000000004'),
 ('50000000-0000-4000-8000-000000000005'),
 ('60000000-0000-4000-8000-000000000006'),
 ('70000000-0000-4000-8000-000000000007'),
 ('80000000-0000-4000-8000-000000000008'),
 ('90000000-0000-4000-8000-000000000009')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.initial_legal_acceptances(user_id,terms_version,privacy_version)
SELECT id,'2026-12-13','2026-12-13' FROM auth.users
WHERE id <> '80000000-0000-4000-8000-000000000008';

INSERT INTO public.billing_accounts(user_id,access_status) VALUES
 ('90000000-0000-4000-8000-000000000009','suspended'),
 ('80000000-0000-4000-8000-000000000008','expired'),
 ('90000000-0000-4000-8000-000000000009','past_due'),
 ('80000000-0000-4000-8000-000000000008','trial'),
 ('90000000-0000-4000-8000-000000000009','active'),
 ('80000000-0000-4000-8000-000000000008','suspended');
INSERT INTO public.admin_memberships(user_id,role,is_active)
VALUES ('90000000-0000-4000-8000-000000000009','owner',true);

INSERT INTO public.p127_recovery_test_records(id,user_id,payload) VALUES
 (1,'90000000-0000-4000-8000-000000000009','suspended'),
 (2,'80000000-0000-4000-8000-000000000008','expired'),
 (3,'90000000-0000-4000-8000-000000000009','past_due'),
 (4,'80000000-0000-4000-8000-000000000008','trial'),
 (5,'90000000-0000-4000-8000-000000000009','active'),
 (6,'80000000-0000-4000-8000-000000000008','missing-consent'),
 (7,'90000000-0000-4000-8000-000000000009','admin-owner');

