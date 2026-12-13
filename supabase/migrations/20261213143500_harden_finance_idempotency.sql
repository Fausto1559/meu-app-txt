-- Serializa chaves idempotentes e valida todos os campos da operação.
begin;
create or replace function public.finance_create_fiado_sale(
  p_user_id uuid,
  p_customer_id uuid,
  p_description text,
  p_amount numeric,
  p_due_date date,
  p_payment_method text,
  p_idempotency_key text,
  p_limit_override_reason text default null
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public,app_private
as $function$
declare
  v_settings public.per_user_settings%rowtype;
  v_customer public.customers%rowtype;
  v_existing_sale public.sales%rowtype;
  v_sale public.sales%rowtype;
  v_receivable public.receivables%rowtype;
  v_individual_exposure numeric(14,2) := 0;
  v_global_exposure numeric(14,2) := 0;
  v_individual_exceeded boolean := false;
  v_global_exceeded boolean := false;
  v_threshold_warning boolean := false;
  v_limit_warning boolean := false;
  v_limit_scope text;
  v_open_balance numeric(14,2) := 0;
  v_reason text := nullif(btrim(coalesce(p_limit_override_reason,'')),'');
  v_existing_request_reason text;
begin
  if p_user_id is null then
    raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501';
  end if;
  if p_amount is null or p_amount<=0 or p_amount>999999999999.99 then
    raise exception 'FIADO_AMOUNT_INVALID' using errcode='22023';
  end if;
  if p_due_date is null then
    raise exception 'FIADO_DUE_DATE_REQUIRED' using errcode='22023';
  end if;
  if length(btrim(coalesce(p_description,'')))<2 or length(p_description)>200 then
    raise exception 'FIADO_DESCRIPTION_INVALID' using errcode='22023';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then
    raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023';
  end if;

  -- Repetição da mesma requisição retorna o registro original; chave reutilizada
  -- com dados diferentes é recusada e nunca cria uma segunda venda.
  -- Serializa a mesma chave por usuário antes de procurar o registro existente.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_idempotency_key, 0));
  select * into v_existing_sale
  from public.sales
  where user_id=p_user_id and idempotency_key=p_idempotency_key
  for update;
  if found then
    if v_existing_sale.customer_id is distinct from p_customer_id
      or v_existing_sale.description is distinct from btrim(p_description)
      or v_existing_sale.total_amount is distinct from p_amount then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    select * into v_receivable
    from public.receivables
    where user_id=p_user_id and sale_id=v_existing_sale.id
    order by created_at asc limit 1;
    if not found then
      raise exception 'IDEMPOTENT_SALE_WITHOUT_RECEIVABLE' using errcode='XX000';
    end if;
    if v_receivable.due_date is distinct from p_due_date
      or v_receivable.payment_method is distinct from p_payment_method then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    select reason into v_existing_request_reason
    from public.financial_audit_events
    where user_id=p_user_id
      and entity_type='sale'
      and entity_id=v_existing_sale.id
      and event_type='fiado_created'
    order by created_at desc
    limit 1;
    if v_existing_request_reason is distinct from v_reason then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    select coalesce(open_balance,0) into v_open_balance
    from public.receivable_balances
    where user_id=p_user_id and receivable_id=v_receivable.id;
    return jsonb_build_object(
      'sale_id',v_existing_sale.id,
      'receivable_id',v_receivable.id,
      'open_balance',coalesce(v_open_balance,0),
      'idempotent',true
    );
  end if;

  -- Serializa todas as vendas fiado deste negócio no limite global.
  insert into public.per_user_settings(user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;
  select * into v_settings
  from public.per_user_settings
  where user_id=p_user_id
  for update;

  -- Serializa vendas fiado da mesma pessoa no limite individual.
  select * into v_customer
  from public.customers
  where id=p_customer_id and user_id=p_user_id and archived_at is null
  for update;
  if not found then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode='23503';
  end if;

  select coalesce(sum(exposure),0) into v_individual_exposure
  from public.fiado_customer_exposure
  where user_id=p_user_id and customer_id=p_customer_id;
  select coalesce(sum(exposure),0) into v_global_exposure
  from public.fiado_global_exposure
  where user_id=p_user_id;

  v_individual_exceeded :=
    v_customer.individual_credit_limit is not null
    and v_individual_exposure+p_amount>v_customer.individual_credit_limit;
  v_global_exceeded :=
    v_settings.fiado_global_limit is not null
    and v_global_exposure+p_amount>v_settings.fiado_global_limit;

  if v_customer.alert_threshold_percent is not null
    and v_customer.individual_credit_limit is not null
    and v_customer.individual_credit_limit>0
    and ((v_individual_exposure+p_amount)/v_customer.individual_credit_limit)*100
      >=v_customer.alert_threshold_percent then
    v_threshold_warning := true;
  end if;
  if v_settings.fiado_alert_threshold_percent is not null
    and v_settings.fiado_global_limit is not null
    and v_settings.fiado_global_limit>0
    and ((v_global_exposure+p_amount)/v_settings.fiado_global_limit)*100
      >=v_settings.fiado_alert_threshold_percent then
    v_threshold_warning := true;
  end if;

  v_limit_warning := v_individual_exceeded or v_global_exceeded or v_threshold_warning;
  if (v_individual_exceeded or v_global_exceeded)
    and v_settings.fiado_limit_policy='require_confirmation'
    and v_reason is null then
    raise exception 'FIADO_LIMIT_CONFIRMATION_REQUIRED' using errcode='P0001';
  end if;

  insert into public.sales(
    user_id,customer_id,description,sale_date,total_amount,idempotency_key
  ) values (
    p_user_id,p_customer_id,btrim(p_description),now(),p_amount,p_idempotency_key
  )
  returning * into v_sale;

  insert into public.receivables(
    user_id,sale_id,customer_id,receivable_type,payment_method,
    amount_due,due_date,status,origin_description
  ) values (
    p_user_id,v_sale.id,p_customer_id,'customer_credit',p_payment_method,
    p_amount,p_due_date,'open',btrim(p_description)
  )
  returning * into v_receivable;

  if (v_individual_exceeded or v_global_exceeded) and v_reason is not null then
    v_limit_scope := case
      when v_individual_exceeded and v_global_exceeded then 'both'
      when v_individual_exceeded then 'individual'
      else 'global'
    end;
    insert into public.fiado_limit_exceptions(
      user_id,sale_id,customer_id,limit_scope,
      individual_limit_at_decision,global_limit_at_decision,
      individual_exposure_before,global_exposure_before,
      requested_amount,reason,authorized_by
    ) values (
      p_user_id,v_sale.id,p_customer_id,v_limit_scope,
      v_customer.individual_credit_limit,v_settings.fiado_global_limit,
      v_individual_exposure,v_global_exposure,p_amount,v_reason,p_user_id
    );
  end if;

  insert into public.financial_audit_events(
    user_id,actor_user_id,entity_type,entity_id,event_type,after_data,reason
  ) values (
    p_user_id,p_user_id,'sale',v_sale.id,'fiado_created',
    jsonb_build_object(
      'customer_id',p_customer_id,
      'receivable_id',v_receivable.id,
      'amount',p_amount,
      'due_date',p_due_date,
      'individual_exposure_before',v_individual_exposure,
      'global_exposure_before',v_global_exposure,
      'limit_warning',v_limit_warning,
      'limit_exception',v_reason is not null
    ),v_reason
  );

  return jsonb_build_object(
    'sale_id',v_sale.id,
    'receivable_id',v_receivable.id,
    'open_balance',p_amount,
    'individual_exposure_after',v_individual_exposure+p_amount,
    'global_exposure_after',v_global_exposure+p_amount,
    'individual_limit',v_customer.individual_credit_limit,
    'global_limit',v_settings.fiado_global_limit,
    'limit_warning',v_limit_warning,
    'limit_exceeded',v_individual_exceeded or v_global_exceeded,
    'threshold_warning',v_threshold_warning,
    'idempotent',false
  );
end;
$function$;

revoke all on function public.finance_create_fiado_sale(uuid,uuid,text,numeric,date,text,text,text) from public,anon,authenticated;
grant execute on function public.finance_create_fiado_sale(uuid,uuid,text,numeric,date,text,text,text) to service_role;
create or replace function public.finance_confirm_receivable_payment(
  p_user_id uuid,
  p_receivable_id uuid,
  p_gross_amount_received numeric,
  p_fee_withheld numeric,
  p_received_at timestamptz,
  p_payment_method text,
  p_idempotency_key text,
  p_notes text default null
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public,app_private
as $function$
declare
  v_receivable public.receivables%rowtype;
  v_existing_payment public.receivable_payments%rowtype;
  v_payment public.receivable_payments%rowtype;
  v_open_before numeric(14,2);
  v_open_after numeric(14,2);
begin
  if p_user_id is null then
    raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501';
  end if;
  if p_gross_amount_received is null or p_gross_amount_received<=0
    or p_gross_amount_received>999999999999.99 then
    raise exception 'PAYMENT_AMOUNT_INVALID' using errcode='22023';
  end if;
  if p_fee_withheld is null or p_fee_withheld<0 or p_fee_withheld>p_gross_amount_received then
    raise exception 'PAYMENT_FEE_INVALID' using errcode='22023';
  end if;
  if p_received_at is null then
    raise exception 'PAYMENT_DATE_REQUIRED' using errcode='22023';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then
    raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023';
  end if;

  -- Serializa a mesma chave antes de procurar o pagamento já confirmado.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_idempotency_key, 0));
  select * into v_existing_payment
  from public.receivable_payments
  where user_id=p_user_id and idempotency_key=p_idempotency_key
  for update;
  if found then
    if v_existing_payment.receivable_id is distinct from p_receivable_id
      or v_existing_payment.gross_amount_received is distinct from p_gross_amount_received
      or v_existing_payment.fee_withheld is distinct from p_fee_withheld
      or v_existing_payment.payment_method is distinct from p_payment_method
      or v_existing_payment.received_at is distinct from p_received_at
      or v_existing_payment.notes is distinct from nullif(btrim(coalesce(p_notes,'')),'')
      or v_existing_payment.status<>'confirmed' then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    select coalesce(open_balance,0) into v_open_after
    from public.receivable_balances
    where user_id=p_user_id and receivable_id=p_receivable_id;
    return jsonb_build_object(
      'payment_id',v_existing_payment.id,
      'receivable_id',p_receivable_id,
      'open_balance',coalesce(v_open_after,0),
      'idempotent',true
    );
  end if;

  select * into v_receivable
  from public.receivables
  where id=p_receivable_id and user_id=p_user_id
  for update;
  if not found then
    raise exception 'RECEIVABLE_NOT_FOUND' using errcode='P0002';
  end if;
  if v_receivable.status<>'open' then
    raise exception 'RECEIVABLE_NOT_OPEN' using errcode='P0001';
  end if;

  select open_balance into v_open_before
  from public.receivable_balances
  where user_id=p_user_id and receivable_id=p_receivable_id;
  v_open_before := coalesce(v_open_before,0);
  if v_open_before<=0 then
    raise exception 'RECEIVABLE_ALREADY_SETTLED' using errcode='P0001';
  end if;
  if p_gross_amount_received>v_open_before then
    raise exception 'PAYMENT_EXCEEDS_OPEN_BALANCE' using errcode='P0001';
  end if;

  insert into public.receivable_payments(
    user_id,receivable_id,gross_amount_received,fee_withheld,
    net_amount_received,received_at,payment_method,status,
    idempotency_key,notes
  ) values (
    p_user_id,p_receivable_id,p_gross_amount_received,p_fee_withheld,
    p_gross_amount_received-p_fee_withheld,p_received_at,p_payment_method,
    'confirmed',p_idempotency_key,nullif(btrim(coalesce(p_notes,'')),'')
  )
  returning * into v_payment;

  select open_balance into v_open_after
  from public.receivable_balances
  where user_id=p_user_id and receivable_id=p_receivable_id;
  v_open_after := coalesce(v_open_after,0);

  insert into public.financial_audit_events(
    user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data
  ) values (
    p_user_id,p_user_id,'receivable',p_receivable_id,'payment_confirmed',
    jsonb_build_object('open_balance',v_open_before),
    jsonb_build_object(
      'payment_id',v_payment.id,
      'gross_received',p_gross_amount_received,
      'fee_withheld',p_fee_withheld,
      'net_received',p_gross_amount_received-p_fee_withheld,
      'open_balance',v_open_after
    )
  );

  return jsonb_build_object(
    'payment_id',v_payment.id,
    'receivable_id',p_receivable_id,
    'gross_received',p_gross_amount_received,
    'fee_withheld',p_fee_withheld,
    'net_received',p_gross_amount_received-p_fee_withheld,
    'open_balance',v_open_after,
    'balance_status',case when v_open_after<=0 then 'settled' else 'partially_paid' end,
    'idempotent',false
  );
end;
$function$;

revoke all on function public.finance_confirm_receivable_payment(uuid,uuid,numeric,numeric,timestamptz,text,text,text) from public,anon,authenticated;
grant execute on function public.finance_confirm_receivable_payment(uuid,uuid,numeric,numeric,timestamptz,text,text,text) to service_role;
commit;
