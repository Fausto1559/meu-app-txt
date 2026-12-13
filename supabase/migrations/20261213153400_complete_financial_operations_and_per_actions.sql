-- Operações transacionais do Radar de Recebimentos e Central de Ações P.E.R.
-- Homologação P127: aditivo, RLS existente preservado, execução privilegiada somente no backend.
begin;

alter table public.receivables add column if not exists idempotency_key text;
alter table public.expenses add column if not exists idempotency_key text;
alter table public.receivable_adjustments add column if not exists idempotency_key text;
alter table public.per_occurrence_results add column if not exists idempotency_key text;
create unique index if not exists receivables_user_idempotency_uidx
  on public.receivables(user_id,idempotency_key) where idempotency_key is not null;
create unique index if not exists receivable_payment_reversals_user_idempotency_uidx
  on public.receivable_payment_reversals(user_id,idempotency_key);

create unique index if not exists expenses_user_idempotency_uidx
  on public.expenses(user_id,idempotency_key) where idempotency_key is not null;
create unique index if not exists expense_payment_reversals_user_idempotency_uidx
  on public.expense_payment_reversals(user_id,idempotency_key);
create unique index if not exists receivable_adjustments_user_idempotency_uidx
  on public.receivable_adjustments(user_id,idempotency_key) where idempotency_key is not null;
create unique index if not exists per_occurrence_results_user_idempotency_uidx
  on public.per_occurrence_results(user_id,idempotency_key) where idempotency_key is not null;

alter table public.payment_promises add column if not exists idempotency_key text;
create unique index if not exists payment_promises_user_idempotency_uidx
  on public.payment_promises(user_id,idempotency_key) where idempotency_key is not null;

alter table public.collection_schedules add column if not exists idempotency_key text;
create unique index if not exists collection_schedules_user_idempotency_uidx
  on public.collection_schedules(user_id,idempotency_key) where idempotency_key is not null;

alter table public.per_occurrences add column if not exists idempotency_key text;
create unique index if not exists per_occurrences_user_idempotency_uidx
  on public.per_occurrences(user_id,idempotency_key) where idempotency_key is not null;

alter table public.per_actions add column if not exists idempotency_key text;
create unique index if not exists per_actions_user_idempotency_uidx
  on public.per_actions(user_id,idempotency_key) where idempotency_key is not null;

-- Bucket privado para comprovantes. O caminho sempre começa pelo UUID do titular.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'copiloto-evidencias','copiloto-evidencias',false,10485760,
  array['application/pdf','image/jpeg','image/png','image/webp']
)
on conflict(id) do update set
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists copiloto_evidence_insert_own on storage.objects;
create policy copiloto_evidence_insert_own on storage.objects
for insert to authenticated
with check (
  bucket_id='copiloto-evidencias'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);
drop policy if exists copiloto_evidence_read_own on storage.objects;
create policy copiloto_evidence_read_own on storage.objects
for select to authenticated
using (
  bucket_id='copiloto-evidencias'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

create or replace function public.finance_create_nonfiado_receivable(
  p_user_id uuid,
  p_receivable_type text,
  p_payer_label text,
  p_payment_method text,
  p_machine_id uuid,
  p_amount_due numeric,
  p_fee_estimated numeric,
  p_due_date date,
  p_description text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_row public.receivables%rowtype;
  v_existing public.receivables%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_receivable_type not in ('card_settlement','pix_pending','other') then raise exception 'RECEIVABLE_TYPE_INVALID' using errcode='22023'; end if;
  if p_payment_method not in ('pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia') then raise exception 'PAYMENT_METHOD_INVALID' using errcode='22023'; end if;
  if p_amount_due is null or p_amount_due<=0 or p_amount_due>999999999999.99 then raise exception 'RECEIVABLE_AMOUNT_INVALID' using errcode='22023'; end if;
  if p_fee_estimated is null or p_fee_estimated<0 or p_fee_estimated>p_amount_due then raise exception 'RECEIVABLE_FEE_INVALID' using errcode='22023'; end if;
  if p_due_date is null or length(btrim(coalesce(p_description,''))) not between 2 and 200 then raise exception 'RECEIVABLE_DETAILS_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;

  select * into v_existing from public.receivables
   where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.receivable_type is distinct from p_receivable_type
       or v_existing.amount_due is distinct from p_amount_due
       or v_existing.due_date is distinct from p_due_date
       or v_existing.origin_description is distinct from btrim(p_description)
       or v_existing.payer_label is distinct from nullif(btrim(coalesce(p_payer_label,'')),'')
       or v_existing.payment_method is distinct from p_payment_method
       or v_existing.machine_id is distinct from p_machine_id
       or v_existing.fee_estimated is distinct from p_fee_estimated
       or v_existing.net_estimated is distinct from p_amount_due-p_fee_estimated then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('receivable_id',v_existing.id,'idempotent',true);
  end if;

  insert into public.receivables(
    user_id,receivable_type,payer_label,payment_method,machine_id,amount_due,
    fee_estimated,net_estimated,due_date,origin_description,idempotency_key
  ) values (
    p_user_id,p_receivable_type,nullif(btrim(coalesce(p_payer_label,'')),''),
    p_payment_method,p_machine_id,p_amount_due,p_fee_estimated,
    p_amount_due-p_fee_estimated,p_due_date,btrim(p_description),p_idempotency_key
  ) returning * into v_row;

  insert into public.financial_audit_events(
    user_id,actor_user_id,entity_type,entity_id,event_type,after_data
  ) values (
    p_user_id,p_user_id,'receivable',v_row.id,'expected_receivable_created',
    jsonb_build_object('type',p_receivable_type,'amount_due',p_amount_due,
      'fee_estimated',p_fee_estimated,'net_estimated',p_amount_due-p_fee_estimated,
      'due_date',p_due_date,'payment_method',p_payment_method)
  );
  return jsonb_build_object('receivable_id',v_row.id,'idempotent',false);
end;
$function$;

create or replace function public.finance_reverse_receivable_payment(
  p_user_id uuid,
  p_payment_id uuid,
  p_gross_amount_reversed numeric,
  p_fee_reversed numeric,
  p_reason text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_payment public.receivable_payments%rowtype;
  v_existing public.receivable_payment_reversals%rowtype;
  v_reversed_gross numeric(14,2);
  v_reversed_fee numeric(14,2);
  v_row public.receivable_payment_reversals%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_gross_amount_reversed is null or p_gross_amount_reversed<=0 then raise exception 'REVERSAL_AMOUNT_INVALID' using errcode='22023'; end if;
  if p_fee_reversed is null or p_fee_reversed<0 or p_fee_reversed>p_gross_amount_reversed then raise exception 'REVERSAL_FEE_INVALID' using errcode='22023'; end if;
  if length(btrim(coalesce(p_reason,'')))<3 or length(p_reason)>500 then raise exception 'REVERSAL_REASON_REQUIRED' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;

  select * into v_existing from public.receivable_payment_reversals
   where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.payment_id is distinct from p_payment_id
       or v_existing.gross_amount_reversed is distinct from p_gross_amount_reversed
       or v_existing.fee_reversed is distinct from p_fee_reversed
       or v_existing.reason is distinct from btrim(p_reason) then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('reversal_id',v_existing.id,'idempotent',true);
  end if;

  select * into v_payment from public.receivable_payments
   where id=p_payment_id and user_id=p_user_id for update;
  if not found or v_payment.status<>'confirmed' then raise exception 'CONFIRMED_PAYMENT_NOT_FOUND' using errcode='P0002'; end if;

  select coalesce(sum(gross_amount_reversed),0),coalesce(sum(fee_reversed),0)
    into v_reversed_gross,v_reversed_fee
  from public.receivable_payment_reversals
  where user_id=p_user_id and payment_id=p_payment_id;

  if v_reversed_gross+p_gross_amount_reversed>v_payment.gross_amount_received
     or v_reversed_fee+p_fee_reversed>v_payment.fee_withheld then
    raise exception 'REVERSAL_EXCEEDS_REMAINING_PAYMENT' using errcode='P0001';
  end if;

  insert into public.receivable_payment_reversals(
    user_id,payment_id,gross_amount_reversed,fee_reversed,net_amount_reversed,
    reversed_at,reason,authorized_by,idempotency_key
  ) values (
    p_user_id,p_payment_id,p_gross_amount_reversed,p_fee_reversed,
    p_gross_amount_reversed-p_fee_reversed,now(),btrim(p_reason),p_user_id,p_idempotency_key
  ) returning * into v_row;

  insert into public.financial_audit_events(
    user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data,reason
  ) values (
    p_user_id,p_user_id,'receivable_payment',p_payment_id,'payment_reversed',
    jsonb_build_object('gross_amount_received',v_payment.gross_amount_received,
      'fee_withheld',v_payment.fee_withheld,'previously_reversed',v_reversed_gross),
    jsonb_build_object('reversal_id',v_row.id,'gross_amount_reversed',p_gross_amount_reversed,
      'fee_reversed',p_fee_reversed,'net_amount_reversed',v_row.net_amount_reversed),
    btrim(p_reason)
  );
  return jsonb_build_object('reversal_id',v_row.id,'idempotent',false);
end;
$function$;

create or replace function public.finance_create_payment_promise(
  p_user_id uuid,
  p_receivable_id uuid,
  p_promised_amount numeric,
  p_promised_date date,
  p_source_channel text,
  p_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_receivable public.receivables%rowtype;
  v_existing public.payment_promises%rowtype;
  v_balance numeric(14,2);
  v_promised_total numeric(14,2);
  v_row public.payment_promises%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_promised_amount is null or p_promised_amount<=0 or p_promised_date is null then raise exception 'PROMISE_DETAILS_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;

  select * into v_existing from public.payment_promises where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.receivable_id is distinct from p_receivable_id
       or v_existing.promised_amount is distinct from p_promised_amount
       or v_existing.promised_date is distinct from p_promised_date
       or v_existing.source_channel is distinct from nullif(btrim(coalesce(p_source_channel,'')),'')
       or v_existing.notes is distinct from nullif(btrim(coalesce(p_notes,'')),'') then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('promise_id',v_existing.id,'idempotent',true);
  end if;

  select * into v_receivable from public.receivables
   where id=p_receivable_id and user_id=p_user_id for update;
  if not found or v_receivable.customer_id is null or v_receivable.status<>'open' then
    raise exception 'CUSTOMER_RECEIVABLE_NOT_FOUND' using errcode='P0002';
  end if;
  select open_balance into v_balance from public.receivable_balances
   where receivable_id=p_receivable_id and user_id=p_user_id;
  select coalesce(sum(promised_amount),0) into v_promised_total
    from public.payment_promises
   where user_id=p_user_id and receivable_id=p_receivable_id
     and status in ('registered','overdue');
  if coalesce(v_promised_total,0)+p_promised_amount>coalesce(v_balance,0) then
    raise exception 'PROMISE_EXCEEDS_OPEN_BALANCE' using errcode='P0001';
  end if;

  insert into public.payment_promises(
    user_id,receivable_id,customer_id,promised_amount,promised_date,status,source_channel,notes,idempotency_key
  ) values (
    p_user_id,p_receivable_id,v_receivable.customer_id,p_promised_amount,p_promised_date,
    'registered',nullif(btrim(coalesce(p_source_channel,'')),''),nullif(btrim(coalesce(p_notes,'')),''),p_idempotency_key
  ) returning * into v_row;

  insert into public.collection_events(
    user_id,receivable_id,customer_id,event_type,channel,message_snapshot,result_details
  ) values (
    p_user_id,p_receivable_id,v_receivable.customer_id,'promise_recorded',
    nullif(btrim(coalesce(p_source_channel,'')),''),nullif(btrim(coalesce(p_notes,'')),''),
    jsonb_build_object('promise_id',v_row.id,'promised_amount',p_promised_amount,'promised_date',p_promised_date)
  );
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data)
  values (p_user_id,p_user_id,'payment_promise',v_row.id,'promise_registered',
    jsonb_build_object('receivable_id',p_receivable_id,'amount',p_promised_amount,'date',p_promised_date));
  return jsonb_build_object('promise_id',v_row.id,'idempotent',false);
end;
$function$;

create or replace function public.finance_schedule_collection(
  p_user_id uuid,
  p_receivable_id uuid,
  p_scheduled_at timestamptz,
  p_channel text,
  p_message_preview text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_receivable public.receivables%rowtype;
  v_existing public.collection_schedules%rowtype;
  v_row public.collection_schedules%rowtype;
  v_balance numeric(14,2);
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_scheduled_at is null or p_scheduled_at<=now() then raise exception 'COLLECTION_DATE_INVALID' using errcode='22023'; end if;
  if p_channel not in ('whatsapp_manual','sms','email','phone','other') then raise exception 'COLLECTION_CHANNEL_INVALID' using errcode='22023'; end if;
  if length(btrim(coalesce(p_message_preview,'')))<3 or length(p_message_preview)>2000 then raise exception 'COLLECTION_MESSAGE_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;

  select * into v_existing from public.collection_schedules
   where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.receivable_id is distinct from p_receivable_id
       or v_existing.scheduled_at is distinct from p_scheduled_at
       or v_existing.channel is distinct from p_channel
       or v_existing.message_preview is distinct from btrim(p_message_preview) then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('schedule_id',v_existing.id,'idempotent',true);
  end if;

  select * into v_receivable from public.receivables
   where id=p_receivable_id and user_id=p_user_id for update;
  if not found or v_receivable.customer_id is null or v_receivable.status<>'open' then
    raise exception 'CUSTOMER_RECEIVABLE_NOT_FOUND' using errcode='P0002';
  end if;
  select open_balance into v_balance from public.receivable_balances
   where receivable_id=p_receivable_id and user_id=p_user_id;
  if coalesce(v_balance,0)<=0 then raise exception 'RECEIVABLE_ALREADY_SETTLED' using errcode='P0001'; end if;

  insert into public.collection_schedules(
    user_id,receivable_id,customer_id,scheduled_at,channel,message_preview,status,idempotency_key
  ) values (
    p_user_id,p_receivable_id,v_receivable.customer_id,p_scheduled_at,p_channel,
    btrim(p_message_preview),'scheduled',p_idempotency_key
  ) returning * into v_row;

  insert into public.collection_events(
    user_id,collection_schedule_id,receivable_id,customer_id,event_type,channel,
    recipient_snapshot,message_snapshot,result_details
  ) values (
    p_user_id,v_row.id,p_receivable_id,v_receivable.customer_id,'collection_scheduled',
    p_channel,v_receivable.payer_label,v_row.message_preview,
    jsonb_build_object('scheduled_at',p_scheduled_at,'delivery','manual_not_sent')
  );
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data)
  values (p_user_id,p_user_id,'collection_schedule',v_row.id,'collection_scheduled',
    jsonb_build_object('receivable_id',p_receivable_id,'channel',p_channel,'scheduled_at',p_scheduled_at));
  return jsonb_build_object('schedule_id',v_row.id,'idempotent',false);
end;
$function$;

create or replace function public.finance_create_per_action(
  p_user_id uuid,
  p_category text,
  p_source_type text,
  p_source_id uuid,
  p_title text,
  p_limitation text,
  p_estimated_amount numeric,
  p_action_title text,
  p_action_description text,
  p_due_at timestamptz,
  p_next_step text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_existing public.per_actions%rowtype;
  v_occurrence public.per_occurrences%rowtype;
  v_action public.per_actions%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_category not in ('inadimplencia','descontos_excessivos','taxas_cartao','tarifas_bancarias','juros_encargos','gastos_desnecessarios','desperdicios_financeiros') then
    raise exception 'PER_CATEGORY_INVALID' using errcode='22023';
  end if;
  if length(btrim(coalesce(p_title,'')))<2 or length(btrim(coalesce(p_action_title,'')))<2 then raise exception 'PER_ACTION_TITLE_REQUIRED' using errcode='22023'; end if;
  if p_estimated_amount is not null and p_estimated_amount<0 then raise exception 'PER_AMOUNT_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;

  select * into v_existing from public.per_actions
   where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.title is distinct from btrim(p_action_title)
       or v_existing.description is distinct from nullif(btrim(coalesce(p_action_description,'')),'')
       or v_existing.due_at is distinct from p_due_at
       or v_existing.next_step is distinct from nullif(btrim(coalesce(p_next_step,'')),'') then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    select * into v_occurrence from public.per_occurrences
     where id=v_existing.occurrence_id and user_id=p_user_id;
    if v_occurrence.category is distinct from p_category
       or v_occurrence.title is distinct from btrim(p_title)
       or v_occurrence.source_type is distinct from nullif(btrim(coalesce(p_source_type,'')),'')
       or v_occurrence.source_id is distinct from p_source_id
       or v_occurrence.estimated_amount is distinct from p_estimated_amount then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('occurrence_id',v_existing.occurrence_id,'action_id',v_existing.id,'idempotent',true);
  end if;

  insert into public.per_occurrences(
    user_id,category,title,source_type,source_id,estimated_amount,status,
    calculation_version,calculation_inputs,certainty,limitations,idempotency_key
  ) values (
    p_user_id,p_category,btrim(p_title),nullif(btrim(coalesce(p_source_type,'')),''),p_source_id,
    p_estimated_amount,'open','detector-v1',
    jsonb_build_object('source_type',p_source_type,'source_id',p_source_id),
    'requires_user_review',nullif(btrim(coalesce(p_limitation,'')),''),p_idempotency_key
  ) returning * into v_occurrence;

  insert into public.per_actions(
    user_id,occurrence_id,title,description,responsible_user_id,due_at,status,next_step,idempotency_key
  ) values (
    p_user_id,v_occurrence.id,btrim(p_action_title),
    nullif(btrim(coalesce(p_action_description,'')),''),p_user_id,p_due_at,'to_do',
    nullif(btrim(coalesce(p_next_step,'')),''),p_idempotency_key
  ) returning * into v_action;

  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data)
  values (p_user_id,p_user_id,'per_action',v_action.id,'action_created',
    jsonb_build_object('occurrence_id',v_occurrence.id,'category',p_category,'due_at',p_due_at,'estimated_amount',p_estimated_amount));
  return jsonb_build_object('occurrence_id',v_occurrence.id,'action_id',v_action.id,'idempotent',false);
end;
$function$;

create or replace function public.finance_update_per_action(
  p_user_id uuid,
  p_action_id uuid,
  p_status text,
  p_due_at timestamptz,
  p_next_step text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_before public.per_actions%rowtype;
  v_after public.per_actions%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_status not in ('to_do','in_progress','waiting_third_party','waiting_confirmation','completed','canceled','not_executable') then
    raise exception 'PER_ACTION_STATUS_INVALID' using errcode='22023';
  end if;
  select * into v_before from public.per_actions where id=p_action_id and user_id=p_user_id for update;
  if not found then raise exception 'PER_ACTION_NOT_FOUND' using errcode='P0002'; end if;
  if p_status='completed' and not exists (
    select 1 from public.per_occurrences o
     where o.id=v_before.occurrence_id and o.user_id=p_user_id and o.status='resolved'
  ) then
    raise exception 'PER_ACTION_RESULT_REQUIRED' using errcode='P0001';
  end if;
  update public.per_actions set status=p_status,due_at=p_due_at,
    next_step=nullif(btrim(coalesce(p_next_step,'')),''),updated_at=now()
  where id=p_action_id and user_id=p_user_id returning * into v_after;
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data)
  values(p_user_id,p_user_id,'per_action',p_action_id,'action_updated',
    jsonb_build_object('status',v_before.status,'due_at',v_before.due_at,'next_step',v_before.next_step),
    jsonb_build_object('status',v_after.status,'due_at',v_after.due_at,'next_step',v_after.next_step));
  return jsonb_build_object('action_id',v_after.id,'status',v_after.status);
end;
$function$;

create or replace function public.finance_record_per_result(
  p_user_id uuid,
  p_occurrence_id uuid,
  p_action_id uuid,
  p_result_type text,
  p_amount numeric,
  p_evidence_file_id uuid,
  p_confirmation_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_occurrence public.per_occurrences%rowtype;
  v_action public.per_actions%rowtype;
  v_existing public.per_occurrence_results%rowtype;
  v_row public.per_occurrence_results%rowtype;
  v_total numeric(14,2);
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_result_type not in ('recovered_value','confirmed_saving','avoided_loss_with_evidence','non_financial') then raise exception 'PER_RESULT_TYPE_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;

  select * into v_existing from public.per_occurrence_results
   where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.occurrence_id is distinct from p_occurrence_id
       or v_existing.action_id is distinct from p_action_id
       or v_existing.result_type is distinct from p_result_type
       or v_existing.amount is distinct from p_amount
       or v_existing.evidence_file_id is distinct from p_evidence_file_id then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('result_id',v_existing.id,'confirmed_at',v_existing.confirmed_at,'idempotent',true);
  end if;

  select * into v_occurrence from public.per_occurrences
   where id=p_occurrence_id and user_id=p_user_id for update;
  if not found then raise exception 'PER_OCCURRENCE_NOT_FOUND' using errcode='P0002'; end if;

  if p_action_id is not null then
    select * into v_action from public.per_actions
     where id=p_action_id and user_id=p_user_id and occurrence_id=p_occurrence_id for update;
    if not found then raise exception 'PER_ACTION_OCCURRENCE_MISMATCH' using errcode='23503'; end if;
  end if;

  if p_result_type='non_financial' then
    if p_amount is not null or p_evidence_file_id is not null then raise exception 'NON_FINANCIAL_RESULT_MUST_NOT_HAVE_AMOUNT_OR_FILE' using errcode='22023'; end if;
  else
    if p_amount is null or p_amount<=0 or p_evidence_file_id is null then raise exception 'FINANCIAL_RESULT_REQUIRES_AMOUNT_AND_EVIDENCE' using errcode='22023'; end if;
    perform 1 from public.evidence_files
     where id=p_evidence_file_id and user_id=p_user_id
       and related_entity_type='per_occurrence'
       and related_entity_id=p_occurrence_id;
    if not found then raise exception 'EVIDENCE_FILE_NOT_FOUND' using errcode='P0002'; end if;
  end if;

  insert into public.per_occurrence_results(
    user_id,occurrence_id,action_id,result_type,amount,evidence_file_id,confirmation_notes,idempotency_key
  ) values (
    p_user_id,p_occurrence_id,p_action_id,p_result_type,p_amount,p_evidence_file_id,
    nullif(btrim(coalesce(p_confirmation_notes,'')),''),p_idempotency_key
  ) returning * into v_row;

  select coalesce(sum(amount) filter(where result_type<>'non_financial'),0)
    into v_total
  from public.per_occurrence_results
  where user_id=p_user_id and occurrence_id=p_occurrence_id;

  update public.per_occurrences set
    confirmed_amount=v_total,
    status=case when estimated_amount is not null and v_total>=estimated_amount then 'resolved' else 'confirmed' end,
    updated_at=now()
  where id=p_occurrence_id and user_id=p_user_id;

  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data)
  values(p_user_id,p_user_id,'per_occurrence',p_occurrence_id,'result_confirmed',
    jsonb_build_object('result_id',v_row.id,'action_id',p_action_id,'result_type',p_result_type,'amount',p_amount,'evidence_file_id',p_evidence_file_id));

  if p_action_id is not null then
    update public.per_actions set
      status=case when v_total>=coalesce(v_occurrence.estimated_amount,-1) and v_occurrence.estimated_amount is not null
        then 'completed' else 'waiting_confirmation' end,
      updated_at=now()
    where id=p_action_id and user_id=p_user_id;
  end if;

  return jsonb_build_object('result_id',v_row.id,'confirmed_at',v_row.confirmed_at,'idempotent',false);
end;
$function$;


create or replace function public.finance_confirm_receivable_discount(
  p_user_id uuid,
  p_receivable_id uuid,
  p_amount numeric,
  p_reason text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_balance numeric(14,2);
  v_row public.receivable_adjustments%rowtype;
  v_existing public.receivable_adjustments%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_amount is null or p_amount<=0 or length(btrim(coalesce(p_reason,'')))<3 then raise exception 'DISCOUNT_DETAILS_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;

  select * into v_existing from public.receivable_adjustments
   where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.receivable_id is distinct from p_receivable_id
       or v_existing.amount is distinct from p_amount
       or v_existing.reason is distinct from btrim(p_reason)
       or v_existing.adjustment_type is distinct from 'discount' then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('adjustment_id',v_existing.id,'amount',v_existing.amount,'idempotent',true);
  end if;

  perform 1 from public.receivables where id=p_receivable_id and user_id=p_user_id and status='open' for update;
  if not found then raise exception 'RECEIVABLE_NOT_FOUND' using errcode='P0002'; end if;

  select open_balance into v_balance from public.receivable_balances
   where receivable_id=p_receivable_id and user_id=p_user_id;
  if p_amount>coalesce(v_balance,0) then raise exception 'DISCOUNT_EXCEEDS_OPEN_BALANCE' using errcode='P0001'; end if;

  insert into public.receivable_adjustments(
    user_id,receivable_id,adjustment_type,effect,amount,reason,status,approved_by,idempotency_key
  ) values (
    p_user_id,p_receivable_id,'discount','reduce',p_amount,btrim(p_reason),'confirmed',p_user_id,p_idempotency_key
  ) returning * into v_row;
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data,reason)
  values(p_user_id,p_user_id,'receivable',p_receivable_id,'discount_confirmed',
    jsonb_build_object('adjustment_id',v_row.id,'amount',p_amount),btrim(p_reason));
  return jsonb_build_object('adjustment_id',v_row.id,'amount',p_amount,'idempotent',false);
end;
$function$;


create or replace function public.finance_update_collection_schedule(
  p_user_id uuid,
  p_schedule_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_row public.collection_schedules%rowtype;
  v_event text;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_status not in ('canceled','completed','failed') then raise exception 'COLLECTION_STATUS_INVALID' using errcode='22023'; end if;
  select * into v_row from public.collection_schedules
   where id=p_schedule_id and user_id=p_user_id for update;
  if not found then raise exception 'COLLECTION_SCHEDULE_NOT_FOUND' using errcode='P0002'; end if;
  update public.collection_schedules set status=p_status,updated_at=now()
  where id=p_schedule_id and user_id=p_user_id;
  v_event := case when p_status='canceled' then 'canceled' when p_status='completed' then 'user_confirmed_sent' else 'send_failed' end;
  insert into public.collection_events(
    user_id,collection_schedule_id,receivable_id,customer_id,event_type,channel,
    recipient_snapshot,message_snapshot,result_details
  ) values (
    p_user_id,v_row.id,v_row.receivable_id,v_row.customer_id,v_event,v_row.channel,
    null,v_row.message_preview,jsonb_build_object('user_confirmed',true,'status',p_status)
  );
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data)
  values(p_user_id,p_user_id,'collection_schedule',p_schedule_id,'collection_status_updated',jsonb_build_object('status',p_status));
  return jsonb_build_object('schedule_id',p_schedule_id,'status',p_status);
end;
$function$;

 
create or replace function public.finance_create_expense(
  p_user_id uuid,
  p_description text,
  p_category text,
  p_supplier_name text,
  p_amount numeric,
  p_competence_date date,
  p_due_date date,
  p_status text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_existing public.expenses%rowtype;
  v_row public.expenses%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if length(btrim(coalesce(p_description,''))) not between 2 and 200 then raise exception 'EXPENSE_DESCRIPTION_INVALID' using errcode='22023'; end if;
  if p_amount is null or p_amount<=0 or p_amount>999999999999.99 then raise exception 'EXPENSE_AMOUNT_INVALID' using errcode='22023'; end if;
  if p_status not in ('planned','open') then raise exception 'EXPENSE_STATUS_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;
  select * into v_existing from public.expenses where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.description is distinct from btrim(p_description)
       or v_existing.amount is distinct from p_amount
       or v_existing.competence_date is distinct from p_competence_date
       or v_existing.due_date is distinct from p_due_date
       or v_existing.category is distinct from nullif(btrim(coalesce(p_category,'')),'')
       or v_existing.supplier_name is distinct from nullif(btrim(coalesce(p_supplier_name,'')),'')
       or v_existing.status is distinct from p_status then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('expense_id',v_existing.id,'idempotent',true);
  end if;
  insert into public.expenses(user_id,description,category,supplier_name,amount,competence_date,due_date,status,idempotency_key)
  values(p_user_id,btrim(p_description),nullif(btrim(coalesce(p_category,'')),''),nullif(btrim(coalesce(p_supplier_name,'')),''),p_amount,p_competence_date,p_due_date,p_status,p_idempotency_key)
  returning * into v_row;
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data)
  values(p_user_id,p_user_id,'expense',v_row.id,'expense_created',jsonb_build_object('description',v_row.description,'amount',v_row.amount,'category',v_row.category,'due_date',v_row.due_date,'status',v_row.status));
  return jsonb_build_object('expense_id',v_row.id,'idempotent',false);
end;
$function$;

create or replace function public.finance_confirm_expense_payment(
  p_user_id uuid,
  p_expense_id uuid,
  p_amount_paid numeric,
  p_paid_at timestamptz,
  p_payment_method text,
  p_external_reference text,
  p_evidence_file_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_expense public.expenses%rowtype;
  v_existing public.expense_payments%rowtype;
  v_row public.expense_payments%rowtype;
  v_balance numeric(14,2);
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_amount_paid is null or p_amount_paid<=0 or p_paid_at is null then raise exception 'EXPENSE_PAYMENT_INVALID' using errcode='22023'; end if;
  if p_payment_method is not null and p_payment_method not in ('pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia') then raise exception 'PAYMENT_METHOD_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;
  select * into v_existing from public.expense_payments where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.expense_id is distinct from p_expense_id
       or v_existing.amount_paid is distinct from p_amount_paid
       or v_existing.paid_at is distinct from p_paid_at
       or v_existing.payment_method is distinct from p_payment_method
       or v_existing.external_reference is distinct from nullif(btrim(coalesce(p_external_reference,'')),'')
       or v_existing.evidence_file_id is distinct from p_evidence_file_id
       or v_existing.status<>'confirmed' then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('expense_payment_id',v_existing.id,'idempotent',true);
  end if;
  select * into v_expense from public.expenses where id=p_expense_id and user_id=p_user_id and status<>'canceled' for update;
  if not found then raise exception 'EXPENSE_NOT_FOUND' using errcode='P0002'; end if;
  select open_balance into v_balance from public.expense_balances where expense_id=p_expense_id and user_id=p_user_id;
  if coalesce(v_balance,v_expense.amount)<=0 then raise exception 'EXPENSE_ALREADY_PAID' using errcode='P0001'; end if;
  if p_amount_paid>coalesce(v_balance,v_expense.amount) then raise exception 'EXPENSE_PAYMENT_EXCEEDS_BALANCE' using errcode='P0001'; end if;
  if p_evidence_file_id is not null then
    perform 1 from public.evidence_files
     where id=p_evidence_file_id and user_id=p_user_id
       and related_entity_type='expense'
       and related_entity_id=p_expense_id;
    if not found then raise exception 'EVIDENCE_FILE_NOT_FOUND' using errcode='P0002'; end if;
  end if;
  insert into public.expense_payments(user_id,expense_id,amount_paid,paid_at,payment_method,status,idempotency_key,external_reference,evidence_file_id)
  values(p_user_id,p_expense_id,p_amount_paid,p_paid_at,p_payment_method,'confirmed',p_idempotency_key,nullif(btrim(coalesce(p_external_reference,'')),''),p_evidence_file_id)
  returning * into v_row;
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data)
  values(p_user_id,p_user_id,'expense',p_expense_id,'expense_payment_confirmed',jsonb_build_object('payment_id',v_row.id,'amount_paid',p_amount_paid,'paid_at',p_paid_at,'evidence_file_id',p_evidence_file_id));
  return jsonb_build_object('expense_payment_id',v_row.id,'idempotent',false);
end;
$function$;

create or replace function public.finance_reverse_expense_payment(
  p_user_id uuid,
  p_payment_id uuid,
  p_amount_reversed numeric,
  p_reason text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_payment public.expense_payments%rowtype;
  v_existing public.expense_payment_reversals%rowtype;
  v_reversed numeric(14,2);
  v_row public.expense_payment_reversals%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_amount_reversed is null or p_amount_reversed<=0 or length(btrim(coalesce(p_reason,'')))<3 then raise exception 'EXPENSE_REVERSAL_INVALID' using errcode='22023'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'IDEMPOTENCY_KEY_INVALID' using errcode='22023'; end if;
  select * into v_existing from public.expense_payment_reversals where user_id=p_user_id and idempotency_key=p_idempotency_key for update;
  if found then
    if v_existing.expense_payment_id is distinct from p_payment_id or v_existing.amount_reversed is distinct from p_amount_reversed or v_existing.reason is distinct from btrim(p_reason) then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('reversal_id',v_existing.id,'idempotent',true);
  end if;
  select * into v_payment from public.expense_payments where id=p_payment_id and user_id=p_user_id and status='confirmed' for update;
  if not found then raise exception 'EXPENSE_PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  select coalesce(sum(amount_reversed),0) into v_reversed from public.expense_payment_reversals where user_id=p_user_id and expense_payment_id=p_payment_id;
  if v_reversed+p_amount_reversed>v_payment.amount_paid then raise exception 'EXPENSE_REVERSAL_EXCEEDS_PAYMENT' using errcode='P0001'; end if;
  insert into public.expense_payment_reversals(user_id,expense_payment_id,amount_reversed,reversed_at,reason,authorized_by,idempotency_key)
  values(p_user_id,p_payment_id,p_amount_reversed,now(),btrim(p_reason),p_user_id,p_idempotency_key)
  returning * into v_row;
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,after_data,reason)
  values(p_user_id,p_user_id,'expense_payment',p_payment_id,'expense_payment_reversed',jsonb_build_object('reversal_id',v_row.id,'amount_reversed',p_amount_reversed),btrim(p_reason));
  return jsonb_build_object('reversal_id',v_row.id,'idempotent',false);
end;
$function$;

create or replace function public.finance_update_payment_promise(
  p_user_id uuid,
  p_promise_id uuid,
  p_status text,
  p_notes text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_before public.payment_promises%rowtype;
  v_after public.payment_promises%rowtype;
begin
  if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
  if p_status not in ('fulfilled','overdue','renegotiated','canceled') then raise exception 'PROMISE_STATUS_INVALID' using errcode='22023'; end if;
  select * into v_before from public.payment_promises where id=p_promise_id and user_id=p_user_id for update;
  if not found then raise exception 'PAYMENT_PROMISE_NOT_FOUND' using errcode='P0002'; end if;
  if p_status='fulfilled' then
    perform 1 from public.receivable_balances
     where receivable_id=v_before.receivable_id
       and user_id=p_user_id
       and balance_status='settled';
    if not found then raise exception 'PROMISE_NOT_FULFILLED_BY_RECEIPT' using errcode='P0001'; end if;
  end if;
  update public.payment_promises set status=p_status,notes=coalesce(nullif(btrim(coalesce(p_notes,'')),''),notes),updated_at=now()
  where id=p_promise_id and user_id=p_user_id returning * into v_after;
  insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data)
  values(p_user_id,p_user_id,'payment_promise',p_promise_id,'promise_status_updated',
    jsonb_build_object('status',v_before.status),jsonb_build_object('status',v_after.status,'notes',v_after.notes));
  return jsonb_build_object('promise_id',v_after.id,'status',v_after.status);
end;
$function$;


revoke all on function public.finance_create_nonfiado_receivable(uuid,text,text,text,uuid,numeric,numeric,date,text,text) from public,anon,authenticated;
revoke all on function public.finance_reverse_receivable_payment(uuid,uuid,numeric,numeric,text,text) from public,anon,authenticated;
revoke all on function public.finance_create_payment_promise(uuid,uuid,numeric,date,text,text,text) from public,anon,authenticated;
revoke all on function public.finance_schedule_collection(uuid,uuid,timestamptz,text,text,text) from public,anon,authenticated;
revoke all on function public.finance_create_per_action(uuid,text,text,uuid,text,text,numeric,text,text,timestamptz,text,text) from public,anon,authenticated;
revoke all on function public.finance_update_per_action(uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
revoke all on function public.finance_record_per_result(uuid,uuid,uuid,text,numeric,uuid,text,text) from public,anon,authenticated;
revoke all on function public.finance_confirm_receivable_discount(uuid,uuid,numeric,text,text) from public,anon,authenticated;
revoke all on function public.finance_update_collection_schedule(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.finance_create_expense(uuid,text,text,text,numeric,date,date,text,text) from public,anon,authenticated;
revoke all on function public.finance_confirm_expense_payment(uuid,uuid,numeric,timestamptz,text,text,uuid,text) from public,anon,authenticated;
revoke all on function public.finance_reverse_expense_payment(uuid,uuid,numeric,text,text) from public,anon,authenticated;
revoke all on function public.finance_update_payment_promise(uuid,uuid,text,text) from public,anon,authenticated;

grant execute on function public.finance_create_nonfiado_receivable(uuid,text,text,text,uuid,numeric,numeric,date,text,text) to service_role;
grant execute on function public.finance_reverse_receivable_payment(uuid,uuid,numeric,numeric,text,text) to service_role;
grant execute on function public.finance_create_payment_promise(uuid,uuid,numeric,date,text,text,text) to service_role;
grant execute on function public.finance_schedule_collection(uuid,uuid,timestamptz,text,text,text) to service_role;
grant execute on function public.finance_create_per_action(uuid,text,text,uuid,text,text,numeric,text,text,timestamptz,text,text) to service_role;
grant execute on function public.finance_update_per_action(uuid,uuid,text,timestamptz,text) to service_role;
grant execute on function public.finance_record_per_result(uuid,uuid,uuid,text,numeric,uuid,text,text) to service_role;
grant execute on function public.finance_confirm_receivable_discount(uuid,uuid,numeric,text,text) to service_role;
grant execute on function public.finance_update_collection_schedule(uuid,uuid,text) to service_role;
grant execute on function public.finance_create_expense(uuid,text,text,text,numeric,date,date,text,text) to service_role;
grant execute on function public.finance_confirm_expense_payment(uuid,uuid,numeric,timestamptz,text,text,uuid,text) to service_role;
grant execute on function public.finance_reverse_expense_payment(uuid,uuid,numeric,text,text) to service_role;
grant execute on function public.finance_update_payment_promise(uuid,uuid,text,text) to service_role;


-- Promessas só são cumpridas por valores efetivamente recebidos e confirmados.
-- Um estorno compensatório reabre a promessa quando o recebido líquido deixa de cobri-la.
create or replace function app_private.sync_payment_promises()
returns trigger
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_receivable_id uuid;
  v_promise record;
  v_received numeric(14,2);
  v_open_balance numeric(14,2);
  v_next_status text;
begin
  if tg_table_name='receivable_payments' then
    v_receivable_id:=new.receivable_id;
  else
    select receivable_id into v_receivable_id
      from public.receivable_payments
     where id=new.payment_id and user_id=new.user_id;
  end if;
  if v_receivable_id is null then return new; end if;

  select coalesce(confirmed_gross_received,0),coalesce(open_balance,0)
    into v_received,v_open_balance
    from public.receivable_balances
   where receivable_id=v_receivable_id and user_id=new.user_id;
  v_received:=coalesce(v_received,0);
  v_open_balance:=coalesce(v_open_balance,0);

  for v_promise in
    select id,promised_amount,promised_date,status
      from public.payment_promises
     where user_id=new.user_id and receivable_id=v_receivable_id
       and status in ('registered','overdue','fulfilled')
     for update
  loop
    v_next_status:=case
      -- A promise is marked fulfilled only after the entire receivable is settled.
      -- Payments are not allocated to individual promises, so partial totals cannot
      -- safely prove which commitment was met.
      when exists (
        select 1 from public.receivable_balances rb
         where rb.receivable_id=v_receivable_id
           and rb.user_id=new.user_id
           and rb.balance_status='settled'
      ) then 'fulfilled'
      when v_promise.promised_date<timezone('America/Sao_Paulo',now())::date then 'overdue'
      else 'registered'
    end;
    if v_next_status is distinct from v_promise.status then
      update public.payment_promises set status=v_next_status,updated_at=now()
       where id=v_promise.id and user_id=new.user_id;
      insert into public.financial_audit_events(
        user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data
      ) values(
        new.user_id,new.user_id,'payment_promise',v_promise.id,'promise_auto_reconciled',
        jsonb_build_object('status',v_promise.status),
        jsonb_build_object('status',v_next_status,'confirmed_gross_received',v_received,'open_balance',v_open_balance)
      );
    end if;
  end loop;
  return new;
end;
$function$;
revoke all on function app_private.sync_payment_promises() from public,anon,authenticated;
grant execute on function app_private.sync_payment_promises() to service_role;

drop trigger if exists receivable_payments_sync_promises on public.receivable_payments;
create trigger receivable_payments_sync_promises
after insert on public.receivable_payments
for each row when (new.status='confirmed')
execute function app_private.sync_payment_promises();

drop trigger if exists receivable_payment_reversals_sync_promises on public.receivable_payment_reversals;
create trigger receivable_payment_reversals_sync_promises
after insert on public.receivable_payment_reversals
for each row execute function app_private.sync_payment_promises();

commit;
