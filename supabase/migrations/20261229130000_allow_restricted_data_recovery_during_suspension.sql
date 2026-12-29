-- P127 - Acesso restrito para cobrança, regularização e recuperação dos próprios dados.
-- Não concede acesso operacional nem permissão de escrita.
-- A função de mutação private.has_current_financial_access() permanece inalterada.

CREATE OR REPLACE FUNCTION private.has_current_data_recovery_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE(
    EXISTS (
      SELECT 1
      FROM public.initial_legal_acceptances la
      WHERE la.user_id = (SELECT auth.uid())
        AND la.terms_version = '2026-12-13'
        AND la.privacy_version = '2026-12-13'
    )
    AND (
      EXISTS (
        SELECT 1
        FROM public.admin_memberships m
        WHERE m.user_id = (SELECT auth.uid())
          AND m.role = 'owner'
          AND m.is_active = true
      )
      OR EXISTS (
        SELECT 1
        FROM public.billing_accounts ba
        WHERE ba.user_id = (SELECT auth.uid())
          AND ba.access_status IN ('trial','active','past_due','suspended','expired')
      )
    ),
    false
  );
$function$;

REVOKE ALL ON FUNCTION private.has_current_data_recovery_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.has_current_data_recovery_access() TO authenticated, service_role;

-- Replace only the restrictive SELECT/legal-acceptance gate. The existing
-- permissive own-user policies and all entitlement-gated write policies remain.
DO $migration$
DECLARE
  v_table text;
  v_policy text;
BEGIN
  FOR v_table IN
    SELECT DISTINCT tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND policyname LIKE 'Legal acceptance required to read %'
      AND cmd = 'SELECT'
  LOOP
    v_policy := 'Legal acceptance required to read ' || v_table;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_policy, v_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT private.has_current_data_recovery_access()))',
      v_policy, v_table
    );
  END LOOP;
END;
$migration$;

COMMENT ON FUNCTION private.has_current_data_recovery_access() IS
'Allows an authenticated account holder with current legal acceptance to read only their own retained data for billing regularization and data recovery in trial, active, past_due, suspended or expired states. Does not grant financial mutation access.';
