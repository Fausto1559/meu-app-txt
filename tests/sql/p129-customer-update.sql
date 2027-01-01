-- P129 PostgreSQL 17 integration checks. Run only in the disposable CI database.
-- Use dedicated identities because an earlier private-evidence test deletes its own fixture user.
begin;

insert into auth.users(id) values
  ('30000000-0000-4000-8000-000000000003'),
  ('40000000-0000-4000-8000-000000000004');

insert into public.customers(id,user_id,name,phone,phone_normalized)
values
  ('a7100000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000003','Cliente A',null,null),
  ('a7200000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000003','Cliente A duplicado','11911112222','11911112222'),
  ('b8100000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000004','Cliente B',null,null);

insert into public.sales(id,user_id,customer_id,description,sale_date,total_amount) values
  ('a7300000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000003','a7100000-0000-4000-8000-000000000001','Venda A',now(),100),
  ('b8200000-0000-4000-8000-000000000004','40000000-0000-4000-8000-000000000004','b8100000-0000-4000-8000-000000000002','Venda B',now(),200);

insert into public.receivables(
  id,user_id,sale_id,customer_id,receivable_type,payment_method,
  amount_due,due_date,origin_description
) values
  ('a7400000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000003','a7300000-0000-4000-8000-000000000003','a7100000-0000-4000-8000-000000000001','customer_credit','pix',100,current_date,'Fiado teste A'),
  ('b8300000-0000-4000-8000-000000000006','40000000-0000-4000-8000-000000000004','b8200000-0000-4000-8000-000000000004','b8100000-0000-4000-8000-000000000002','customer_credit','pix',200,current_date,'Fiado teste B');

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
   where user_id='30000000-0000-4000-8000-000000000003';
  select count(*) into v_before_receivables from public.receivables
   where user_id='30000000-0000-4000-8000-000000000003';

  v_result := public.finance_update_customer(
    '30000000-0000-4000-8000-000000000003',
    'a7100000-0000-4000-8000-000000000001',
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
      '30000000-0000-4000-8000-000000000003',
      'b8100000-0000-4000-8000-000000000002',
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
      '30000000-0000-4000-8000-000000000003',
      'a7100000-0000-4000-8000-000000000001',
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
   where user_id='30000000-0000-4000-8000-000000000003'
     and entity_type='customer'
     and entity_id='a7100000-0000-4000-8000-000000000001'
     and event_type='customer_updated'
     and before_data->>'name'='Cliente A'
     and after_data->>'name'='Cliente A atualizado';
  if v_audit_count<>1 then
    raise exception 'P129 before/after audit event missing or incorrect';
  end if;

  select count(*) into v_after_sales from public.sales
   where user_id='30000000-0000-4000-8000-000000000003';
  select count(*) into v_after_receivables from public.receivables
   where user_id='30000000-0000-4000-8000-000000000003';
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
