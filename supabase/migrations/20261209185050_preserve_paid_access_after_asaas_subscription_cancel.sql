-- Preserve access through the already-paid billing period or remaining free trial
-- when Asaas reports SUBSCRIPTION_INACTIVATED / SUBSCRIPTION_DELETED.
-- The SQL is recorded as applied in Supabase homologation under version 20261209185050.
-- Remote function definition and execute grants were verified read-only on 2026-12-09.
create or replace function public.apply_asaas_subscription_event(
  p_provider_subscription_id text,
  p_provider_customer_id text,
  p_next_due_date date,
  p_event_time timestamptz,
  p_event_id text,
  p_event_name text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_subscription public.subscriptions%rowtype;
  v_previous_event_time timestamptz;
  v_next_status text;
  v_access_ends_at timestamptz;
  v_trial_ends_at timestamptz;
  v_access_status text;
begin
  if p_provider_subscription_id is null or btrim(p_provider_subscription_id) = ''
     or p_event_time is null or p_event_id is null or btrim(p_event_id) = ''
     or p_event_name is null or btrim(p_event_name) = ''
     or p_event_name not in ('SUBSCRIPTION_CREATED','SUBSCRIPTION_UPDATED','SUBSCRIPTION_INACTIVATED','SUBSCRIPTION_DELETED') then
    raise exception 'Invalid Asaas subscription event arguments';
  end if;

  select * into v_subscription
    from public.subscriptions
   where provider = 'asaas'
     and provider_subscription_id = p_provider_subscription_id
   for update;

  if not found then
    raise exception 'Local Asaas subscription not found';
  end if;

  if p_provider_customer_id is not null
     and v_subscription.provider_customer_id is not null
     and p_provider_customer_id <> v_subscription.provider_customer_id then
    raise exception 'Asaas customer does not match local subscription';
  end if;

  begin
    v_previous_event_time := nullif(v_subscription.metadata->>'lastEventDate','')::timestamptz;
  exception when others then
    v_previous_event_time := null;
  end;

  if v_previous_event_time is not null and p_event_time < v_previous_event_time then
    return 'ignored';
  end if;

  if p_event_name in ('SUBSCRIPTION_INACTIVATED','SUBSCRIPTION_DELETED') then
    v_next_status := 'canceled';
  elsif v_subscription.status in ('canceled','suspended','expired') then
    v_next_status := v_subscription.status;
  elsif v_subscription.status = 'active' then
    v_next_status := 'active';
  else
    v_next_status := 'pending';
  end if;

  if v_next_status = 'canceled' then
    select trial_ends_at, access_status
      into v_trial_ends_at, v_access_status
      from public.billing_accounts
     where user_id = v_subscription.user_id
       and current_subscription_id = v_subscription.id
     for update;

    if v_subscription.current_period_end is not null
       and v_subscription.current_period_end > p_event_time then
      v_access_ends_at := v_subscription.current_period_end;
    elsif v_trial_ends_at is not null and v_trial_ends_at > p_event_time then
      v_access_ends_at := v_trial_ends_at;
    else
      v_access_ends_at := p_event_time;
    end if;
  end if;

  update public.subscriptions
     set status = v_next_status,
         next_due_date = coalesce(p_next_due_date, next_due_date),
         metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object(
           'lastEvent', p_event_name,
           'lastEventDate', p_event_time,
           'asaasEventId', p_event_id
         ) || case
           when v_next_status = 'canceled'
             then jsonb_build_object('accessEndsAt', v_access_ends_at)
           else '{}'::jsonb
         end,
         updated_at = now()
   where id = v_subscription.id;

  if v_next_status = 'canceled' then
    update public.billing_accounts
       set access_status = case
             when v_access_ends_at <= p_event_time then 'suspended'
             else access_status
           end,
           updated_at = now()
     where user_id = v_subscription.user_id
       and current_subscription_id = v_subscription.id;
  end if;

  return 'applied';
end;
$$;

revoke all on function public.apply_asaas_subscription_event(
  text, text, date, timestamptz, text, text
) from public, anon, authenticated;
grant execute on function public.apply_asaas_subscription_event(
  text, text, date, timestamptz, text, text
) to service_role;
