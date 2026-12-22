-- Preserve canceled/expired as terminal subscription states, but revoke
-- paid-through access after a completed refund or chargeback.
-- Fail closed if the live function body no longer matches the reviewed branch.
do $p127_migration$
declare
  v_definition text;
  v_old text := $old$
  elsif p_payment_status in ('refunded','partially_refunded','chargeback') then
    if v_subscription.status in ('canceled','expired') then
      update public.subscriptions
         set metadata = coalesce(metadata, '{}'::jsonb) || v_event_metadata,
             updated_at = now()
       where id = p_subscription_id;
    else
$old$;
  v_new text := $new$
  elsif p_payment_status in ('refunded','partially_refunded','chargeback') then
    if v_subscription.status in ('canceled','expired') then
      -- Keep the terminal subscription status, but a completed refund/chargeback
      -- must revoke entitlement even when cancellation had preserved paid-through access.
      update public.subscriptions
         set metadata = coalesce(metadata, '{}'::jsonb) || v_event_metadata,
             updated_at = now()
       where id = p_subscription_id;

      update public.billing_accounts
         set access_status = 'suspended',
             updated_at = now()
       where user_id = p_user_id
         and current_subscription_id = p_subscription_id;
    else
$new$;
  v_replaced text;
begin
  select pg_get_functiondef(
    'public.apply_asaas_payment_event(jsonb,uuid,uuid,text,text,timestamptz,timestamptz,timestamptz,text,text)'::regprocedure
  )
    into v_definition;

  v_replaced := replace(v_definition, v_old, v_new);

  if v_definition is null or v_replaced = v_definition
     or length(v_definition) - length(v_replaced) <> length(v_old) - length(v_new) then
    raise exception 'Unexpected apply_asaas_payment_event definition; migration aborted.';
  end if;

  execute v_replaced;
end;
$p127_migration$;
