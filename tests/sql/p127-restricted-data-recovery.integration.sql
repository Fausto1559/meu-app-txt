-- P127 restricted data-recovery integration test.
-- Runs only in a disposable PostgreSQL 17 CI container. No Supabase project is used.
\set ON_ERROR_STOP on

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, service_role;
CREATE SCHEMA private;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE TABLE public.initial_legal_acceptances (
  user_id uuid NOT NULL REFERENCES auth.users(id),
  terms_version text NOT NULL,
  privacy_version text NOT NULL
);
CREATE TABLE public.admin_memberships (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  role text NOT NULL,
  is_active boolean NOT NULL
);
CREATE TABLE public.billing_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  access_status text NOT NULL
);

-- Existing financial entitlement helper is deliberately present and must remain unchanged.
CREATE FUNCTION private.has_current_financial_access()
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
DO $$
BEGIN
  EXECUTE 'CREATE TEMP TABLE p127_financial_helper_before AS
           SELECT pg_get_functiondef(''private.has_current_financial_access()''::regprocedure) AS definition';
END $$;

CREATE TABLE public.p127_recovery_records (
  id integer PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  payload text NOT NULL
);
ALTER TABLE public.p127_recovery_records ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.p127_recovery_records TO authenticated;
CREATE POLICY "Users read own recovery records"
  ON public.p127_recovery_records FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Legal acceptance required to read p127_recovery_records"
  ON public.p127_recovery_records AS RESTRICTIVE FOR SELECT TO authenticated
  USING (false);
CREATE POLICY "Financial writes require current financial access"
  ON public.p127_recovery_records FOR INSERT TO authenticated
  WITH CHECK (false);
CREATE POLICY "Financial updates require current financial access"
  ON public.p127_recovery_records FOR UPDATE TO authenticated
  USING (false) WITH CHECK (false);
CREATE POLICY "Financial deletes require current financial access"
  ON public.p127_recovery_records FOR DELETE TO authenticated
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
SELECT id, '2026-12-13', '2026-12-13' FROM auth.users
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

INSERT INTO public.p127_recovery_records(id,user_id,payload) VALUES
 (1,'10000000-0000-4000-8000-000000000001','user-1'),
 (2,'20000000-0000-4000-8000-000000000002','user-2'),
 (3,'30000000-0000-4000-8000-000000000003','user-3'),
 (4,'40000000-0000-4000-8000-000000000004','user-4'),
 (5,'50000000-0000-4000-8000-000000000005','user-5'),
 (6,'60000000-0000-4000-8000-000000000006','no-legal-acceptance'),
 (7,'70000000-0000-4000-8000-000000000007','admin-owner');

-- Migration is applied between setup and assertions by the workflow.

CREATE OR REPLACE FUNCTION public.p127_assert(p_ok boolean,p_label text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT COALESCE(p_ok,false) THEN
    RAISE EXCEPTION 'P127 ASSERTION FAILED: %',p_label;
  END IF;
END $$;

-- The migration must replace exactly the intended SELECT gate.
SELECT public.p127_assert(
  (SELECT count(*)=1 FROM pg_policies
   WHERE schemaname='public' AND tablename='p127_recovery_records'
     AND policyname='Legal acceptance required to read p127_recovery_records'
     AND cmd='SELECT' AND permissive='RESTRICTIVE'
     AND qual LIKE '%has_current_data_recovery_access%'),
  'the restrictive legal SELECT policy was replaced'
);
SELECT public.p127_assert(
  (SELECT count(*)=3 FROM pg_policies
   WHERE schemaname='public' AND tablename='p127_recovery_records'
     AND cmd IN ('INSERT','UPDATE','DELETE')),
  'all three existing financial write policies remain'
);
SELECT public.p127_assert(
  (SELECT count(*)=1 FROM pg_policies
   WHERE schemaname='public' AND tablename='p127_recovery_records'
     AND policyname='Users read own recovery records' AND cmd='SELECT'),
  'the permissive own-user SELECT policy remains'
);
SELECT public.p127_assert(
  pg_get_functiondef('private.has_current_financial_access()'::regprocedure)
  = (SELECT definition FROM p127_financial_helper_before),
  'financial mutation entitlement helper was not modified'
);
SELECT public.p127_assert(
  NOT has_function_privilege('anon','private.has_current_data_recovery_access()','EXECUTE')
  AND NOT has_function_privilege('public','private.has_current_data_recovery_access()','EXECUTE')
  AND has_function_privilege('authenticated','private.has_current_data_recovery_access()','EXECUTE'),
  'function execution grants are restricted'
);

-- Every paid/trial/suspended/expired state with legal acceptance can read only own rows.
DO $$
DECLARE
  v_user uuid;
  v_expected integer;
  v_seen integer;
BEGIN
  FOREACH v_user IN ARRAY ARRAY[
    '10000000-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000000002'::uuid,
    '30000000-0000-4000-8000-000000000003'::uuid,
    '40000000-0000-4000-8000-000000000004'::uuid,
    '50000000-0000-4000-8000-000000000005'::uuid,
    '70000000-0000-4000-8000-000000000007'::uuid
  ] LOOP
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
    SELECT count(*) INTO v_seen FROM public.p127_recovery_records;
    SELECT count(*) INTO v_expected FROM public.p127_recovery_records WHERE user_id=v_user;
    IF v_seen <> v_expected OR v_seen <> 1 THEN
      RAISE EXCEPTION 'P127 ASSERTION FAILED: tenant isolation for %; saw %, expected %',v_user,v_seen,v_expected;
    END IF;
    EXECUTE 'RESET ROLE';
  END LOOP;
END $$;

-- Missing legal acceptance blocks even an otherwise eligible suspended account.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000006',true);
SELECT public.p127_assert((SELECT count(*)=0 FROM public.p127_recovery_records),
  'missing legal acceptance blocks recovery reads');

-- Financial writes remain blocked for a suspended user with legal acceptance.
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
DO $$
BEGIN
  BEGIN
    INSERT INTO public.p127_recovery_records(id,user_id,payload)
    VALUES (99,'10000000-0000-4000-8000-000000000001','must-not-write');
    RAISE EXCEPTION 'P127 ASSERTION FAILED: financial INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
RESET ROLE;

-- Anonymous and PUBLIC must not execute the recovery helper.
SELECT public.p127_assert(
  NOT has_function_privilege('anon','private.has_current_data_recovery_access()','EXECUTE')
  AND NOT has_function_privilege('public','private.has_current_data_recovery_access()','EXECUTE'),
  'anon/PUBLIC cannot execute recovery helper'
);

SELECT 'P127_RESTRICTED_RECOVERY_ASSERTIONS_PASS' AS result;
