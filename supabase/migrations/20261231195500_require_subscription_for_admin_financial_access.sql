-- P128: administrative role never substitutes for a customer financial entitlement.
-- Admin navigation is authorized separately; financial RLS writes require a valid trial or paid period.
CREATE OR REPLACE FUNCTION private.has_current_financial_access()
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
    AND EXISTS (
      SELECT 1
      FROM public.billing_accounts ba
      WHERE ba.user_id = (SELECT auth.uid())
        AND (
          (ba.access_status = 'trial' AND ba.trial_ends_at > statement_timestamp())
          OR (
            ba.access_status = 'active'
            AND EXISTS (
              SELECT 1 FROM public.subscriptions s
              WHERE s.id = ba.current_subscription_id
                AND s.user_id = ba.user_id
                AND s.status = 'active'
                AND s.current_period_end > statement_timestamp()
            )
          )
          OR (
            ba.access_status = 'active'
            AND EXISTS (
              SELECT 1 FROM public.subscriptions s
              WHERE s.id = ba.current_subscription_id
                AND s.user_id = ba.user_id
                AND s.status = 'canceled'
                AND COALESCE(
                  NULLIF(s.metadata->>'accessEndsAt', '')::timestamptz,
                  s.current_period_end
                ) > statement_timestamp()
            )
          )
        )
    ),
    false
  );
$function$;

REVOKE ALL ON FUNCTION private.has_current_financial_access() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.has_current_financial_access() TO authenticated;

COMMENT ON FUNCTION private.has_current_financial_access() IS
  'Financial write entitlement requires current legal acceptance and a valid trial or paid subscription period. Administrative membership never grants customer financial access.';
