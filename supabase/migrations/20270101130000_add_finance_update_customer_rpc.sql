-- P129: customer profile updates are server-managed and auditable.
-- This function never changes sales, receivables, payments, or their history.

create or replace function public.finance_update_customer(
  p_user_id uuid,
  p_customer_id uuid,
  p_name text,
  p_phone text default null,
  p_individual_credit_limit numeric default null,
  p_alert_threshold_percent numeric default null
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_name text := btrim(coalesce(p_name,''));
  v_phone text := nullif(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),'');
  v_customer public.customers%rowtype;
  v_updated public.customers%rowtype;
begin
  if p_user_id is null or p_customer_id is null then
    raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501';
  end if;
  if length(v_name)<2 or length(v_name)>120 then
    raise exception 'CUSTOMER_NAME_INVALID' using errcode='22023';
  end if;
  if v_phone is not null and length(v_phone) not between 8 and 15 then
    raise exception 'CUSTOMER_PHONE_INVALID' using errcode='22023';
  end if;
  if p_individual_credit_limit is not null and
     (p_individual_credit_limit<0 or p_individual_credit_limit>999999999999.99) then
    raise exception 'CUSTOMER_LIMIT_INVALID' using errcode='22023';
  end if;
  if p_alert_threshold_percent is not null and
     p_alert_threshold_percent not between 0 and 100 then
    raise exception 'CUSTOMER_ALERT_INVALID' using errcode='22023';
  end if;

  select * into v_customer
    from public.customers
   where id=p_customer_id
     and user_id=p_user_id
     and archived_at is null
   for update;
  if not found then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode='P0002';
  end if;

  if v_phone is not null and exists (
    select 1 from public.customers
     where user_id=p_user_id
       and phone_normalized=v_phone
       and archived_at is null
       and id<>p_customer_id
  ) then
    raise exception 'CUSTOMER_PHONE_ALREADY_EXISTS' using errcode='23505';
  end if;

  update public.customers
     set name=v_name,
         phone=nullif(btrim(coalesce(p_phone,'')),''),
         phone_normalized=v_phone,
         individual_credit_limit=p_individual_credit_limit,
         alert_threshold_percent=p_alert_threshold_percent,
         updated_at=now()
   where id=p_customer_id
     and user_id=p_user_id
     and archived_at is null
   returning * into v_updated;

  insert into public.financial_audit_events(
    user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data
  ) values (
    p_user_id,p_user_id,'customer',p_customer_id,'customer_updated',
    jsonb_build_object(
      'name',v_customer.name,
      'phone',v_customer.phone,
      'individual_credit_limit',v_customer.individual_credit_limit,
      'alert_threshold_percent',v_customer.alert_threshold_percent
    ),
    jsonb_build_object(
      'name',v_updated.name,
      'phone',v_updated.phone,
      'individual_credit_limit',v_updated.individual_credit_limit,
      'alert_threshold_percent',v_updated.alert_threshold_percent
    )
  );

  return jsonb_build_object(
    'id',v_updated.id,
    'name',v_updated.name,
    'phone',v_updated.phone,
    'individual_credit_limit',v_updated.individual_credit_limit,
    'alert_threshold_percent',v_updated.alert_threshold_percent
  );
end;
$function$;

revoke all on function public.finance_update_customer(uuid,uuid,text,text,numeric,numeric)
  from public,anon,authenticated;
grant execute on function public.finance_update_customer(uuid,uuid,text,text,numeric,numeric)
  to service_role;
