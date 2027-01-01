-- P129 PostgreSQL 17 integration checks. Run only in the disposable CI database.
begin;

insert into public.customers(id,user_id,name,phone,phone_normalized)
values (
  'a7000000-0000-4000-8000-000000000007',
  '10000000-0000-4000-8000-000000000001',
  'Cliente A duplicado',
  '11911112222',
  '11911112222'
);

set role service_role;

do $p129$
declare
  v_before_sales bigint;
  v_after_sales bigint;
  v_before_receivables bigint;
  v_after_receivables bigint;
  v_audit_count bigint;
  v_result jsonb;
  v_cross_account_blocked boolean := false;
  v_duplicate_phone_blocked boolean := false;
begin
  select count(*) into v_before_sales from public.sales
   where user_id='10000000-0000-4000-8000-000000000001';
  select count(*) into v_before_receivables from public.receivables
   where user_id='10000000-0000-4000-8000-000000000001';

  v_result := public.finance_update_customer(
    '10000000-0000-4000-8000-000000000001',
    'a1000000-0000-4000-8000-000000000001',
    'Cliente A atualizado',
    '(11) 99999-0000',
    750,
    85
  );
  if v_result->>'name' is distinct from 'Cliente A atualizado'
     or v_result->>'phone' is distinct from '(11) 99999-0000'
     or (v_result->>'individual_credit_limit')::numeric is distinct from 750
     or (v_result->>'alert_threshold_percent')::numeric is distinct from 85 then
    raise exception 'P129 update returned incorrect customer data: %',v_result;
  end if;

  begin
    perform public.finance_update_customer(
      '10000000-0000-4000-8000-000000000001',
      'b2000000-0000-4000-8000-000000000002',
      'Tentativa cross-account',
      null,100,80
    );
  exception when sqlstate 'P0002' then
    v_cross_account_blocked := true;
  end;
  if not v_cross_account_blocked then
    raise exception 'P129 cross-account customer update was not blocked';
  end if;

  begin
    perform public.finance_update_customer(
      '10000000-0000-4000-8000-000000000001',
      'a1000000-0000-4000-8000-000000000001',
      'Cliente A atualizado',
      '11911112222',
      750,85
    );
  exception when unique_violation then
    v_duplicate_phone_blocked := true;
  end;
  if not v_duplicate_phone_blocked then
    raise exception 'P129 duplicate normalized phone was not blocked';
  end if;

  select count(*) into v_audit_count
    from public.financial_audit_events
   where user_id='10000000-0000-4000-8000-000000000001'
     and entity_type='customer'
     and entity_id='a1000000-0000-4000-8000-000000000001'
     and event_type='customer_updated'
     and before_data->>'name'='Cliente A'
     and after_data->>'name'='Cliente A atualizado';
  if v_audit_count<>1 then
    raise exception 'P129 before/after audit event missing or incorrect';
  end if;

  select count(*) into v_after_sales from public.sales
   where user_id='10000000-0000-4000-8000-000000000001';
  select count(*) into v_after_receivables from public.receivables
   where user_id='10000000-0000-4000-8000-000000000001';
  if v_before_sales<>v_after_sales or v_before_receivables<>v_after_receivables then
    raise exception 'P129 customer update changed sales or receivables';
  end if;
end
$p129$;

reset role;

do $p129_grants$
begin
  if not has_function_privilege('service_role',
    'public.finance_update_customer(uuid,uuid,text,text,numeric,numeric)','EXECUTE') then
    raise exception 'P129 service_role cannot execute customer update RPC';
  end if;
  if has_function_privilege('authenticated',
    'public.finance_update_customer(uuid,uuid,text,text,numeric,numeric)','EXECUTE')
     or has_function_privilege('anon',
    'public.finance_update_customer(uuid,uuid,text,text,numeric,numeric)','EXECUTE') then
    raise exception 'P129 customer update RPC is exposed to client roles';
  end if;
end
$p129_grants$;

rollback;
