-- Secure CSV/OFX import and manually confirmed reconciliation. No imported row is auto-posted.
begin;

create table if not exists public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_hash char(64) not null check (source_hash ~ '^[0-9a-f]{64}$'),
  source_format text not null check (source_format in ('csv','ofx')),
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  rows_received integer not null default 0 check (rows_received between 0 and 1000),
  rows_inserted integer not null default 0 check (rows_inserted between 0 and 1000),
  duplicates_count integer not null default 0 check (duplicates_count between 0 and 1000),
  import_count integer not null default 1 check (import_count >= 1),
  imported_at timestamptz not null default now(),
  unique(id,user_id),
  unique(user_id,source_hash)
);

create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  import_id uuid not null,
  fingerprint char(64) not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  transaction_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  direction text not null check (direction in ('credit','debit')),
  description text not null check (length(btrim(description)) between 1 and 500),
  external_reference text check (external_reference is null or length(external_reference)<=200),
  status text not null default 'pending' check (status in ('pending','matched','ignored')),
  matched_entity_type text check (matched_entity_type in ('receivable','expense')),
  matched_entity_id uuid,
  matched_payment_id uuid,
  matched_gross_amount numeric(14,2),
  matched_fee_withheld numeric(14,2),
  ignored_reason text check (ignored_reason is null or length(ignored_reason)<=300),
  created_at timestamptz not null default now(),
  unique(user_id,fingerprint),
  foreign key(import_id,user_id) references public.bank_statement_imports(id,user_id) on delete cascade,
  check (
    (status='pending' and matched_entity_type is null and matched_entity_id is null and matched_payment_id is null and matched_gross_amount is null and matched_fee_withheld is null and ignored_reason is null)
    or (status='matched' and matched_entity_type is not null and matched_entity_id is not null and matched_payment_id is not null and matched_gross_amount is not null and matched_fee_withheld is not null and ignored_reason is null)
    or (status='ignored' and matched_entity_type is null and matched_entity_id is null and matched_payment_id is null and matched_gross_amount is null and matched_fee_withheld is null and ignored_reason is not null)
  )
);

alter table public.bank_statement_imports enable row level security;
alter table public.bank_statement_lines enable row level security;
revoke all on table public.bank_statement_imports,public.bank_statement_lines from public,anon,authenticated;
grant select,insert,update,delete on table public.bank_statement_imports,public.bank_statement_lines to service_role;

drop policy if exists bank_statement_imports_deny_clients on public.bank_statement_imports;
create policy bank_statement_imports_deny_clients
  on public.bank_statement_imports for all to anon,authenticated
  using (false) with check (false);
drop policy if exists bank_statement_lines_deny_clients on public.bank_statement_lines;
create policy bank_statement_lines_deny_clients
  on public.bank_statement_lines for all to anon,authenticated
  using (false) with check (false);

create index if not exists bank_statement_imports_user_idx on public.bank_statement_imports(user_id,imported_at desc);
create index if not exists bank_statement_lines_import_user_idx on public.bank_statement_lines(import_id,user_id);
create index if not exists bank_statement_lines_user_date_status_idx on public.bank_statement_lines(user_id,transaction_date desc,status);

create or replace function public.finance_import_bank_statement(
 p_user_id uuid,p_source_hash text,p_source_format text,p_file_name text,p_lines jsonb
)
returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public
as $function$
declare
 v_import public.bank_statement_imports%rowtype;
 v_item jsonb;
 v_date date;
 v_amount numeric(14,2);
 v_inserted integer:=0;
 v_duplicates integer:=0;
 v_rows integer;
 v_description text;
 v_reference text;
 v_fingerprint text;
 v_direction text;
begin
 if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
 if p_source_hash is null or p_source_hash !~ '^[0-9a-f]{64}$' then raise exception 'BANK_STATEMENT_HASH_INVALID' using errcode='22023'; end if;
 if p_source_format is null or p_source_format not in ('csv','ofx') then raise exception 'BANK_STATEMENT_FORMAT_INVALID' using errcode='22023'; end if;
 if p_file_name is null or length(btrim(p_file_name)) not between 1 and 255 then raise exception 'BANK_STATEMENT_FILE_NAME_INVALID' using errcode='22023'; end if;
 if p_lines is null or jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'BANK_STATEMENT_LINES_INVALID' using errcode='22023'; end if;
 v_rows:=jsonb_array_length(p_lines);
 if v_rows<1 or v_rows>1000 then raise exception 'BANK_STATEMENT_ROW_LIMIT' using errcode='22023'; end if;

 insert into public.bank_statement_imports(user_id,source_hash,source_format,file_name,rows_received)
 values(p_user_id,p_source_hash,p_source_format,btrim(p_file_name),v_rows)
 on conflict(user_id,source_hash) do update
 set file_name=excluded.file_name,import_count=public.bank_statement_imports.import_count+1,imported_at=now()
 returning * into v_import;

 if v_import.source_format<>p_source_format then raise exception 'BANK_STATEMENT_HASH_REUSED_WITH_DIFFERENT_FORMAT' using errcode='23505'; end if;

 for v_item in select value from jsonb_array_elements(p_lines)
 loop
   begin
     v_date:=(v_item->>'transactionDate')::date;
     v_amount:=round((v_item->>'amount')::numeric,2);
   exception when others then
     raise exception 'BANK_STATEMENT_LINE_INVALID' using errcode='22023';
   end;
   v_direction:=v_item->>'direction';
   v_description:=nullif(btrim(v_item->>'description'),'');
   v_reference:=nullif(btrim(v_item->>'externalReference'),'');
   v_fingerprint:=v_item->>'fingerprint';
   if v_date is null or v_amount is null or v_amount<=0 or v_amount>999999999999.99
     or v_direction is null or v_direction not in ('credit','debit')
     or v_description is null or length(v_description)>500
     or (v_reference is not null and length(v_reference)>200)
     or v_fingerprint is null or v_fingerprint !~ '^[0-9a-f]{64}$' then
     raise exception 'BANK_STATEMENT_LINE_INVALID' using errcode='22023';
   end if;

   insert into public.bank_statement_lines(user_id,import_id,fingerprint,transaction_date,amount,direction,description,external_reference)
   values(p_user_id,v_import.id,v_fingerprint,v_date,v_amount,v_direction,v_description,v_reference)
   on conflict(user_id,fingerprint) do nothing;
   if found then v_inserted:=v_inserted+1; else v_duplicates:=v_duplicates+1; end if;
 end loop;

 update public.bank_statement_imports
 set rows_received=v_rows,rows_inserted=v_inserted,duplicates_count=v_duplicates,imported_at=now()
 where id=v_import.id and user_id=p_user_id;

 return jsonb_build_object('import_id',v_import.id,'rows_received',v_rows,
   'rows_inserted',v_inserted,'duplicates_count',v_duplicates,'idempotent',v_inserted=0);
end;
$function$;

create or replace function public.finance_reconcile_bank_statement_line(
 p_user_id uuid,p_line_id uuid,p_target_type text,p_target_id uuid,
 p_gross_amount_received numeric default null,p_fee_withheld numeric default 0
)
returns jsonb language plpgsql security invoker
set search_path=pg_catalog,public,app_private
as $function$
declare
 v_line public.bank_statement_lines%rowtype;
 v_payment jsonb;
 v_payment_id uuid;
 v_key text;
 v_gross numeric(14,2);
 v_fee numeric(14,2);
begin
 if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
 if p_target_type is null or p_target_type not in ('receivable','expense') or p_target_id is null then
   raise exception 'BANK_STATEMENT_TARGET_INVALID' using errcode='22023';
 end if;
 select * into v_line from public.bank_statement_lines where id=p_line_id and user_id=p_user_id for update;
 if not found then raise exception 'BANK_STATEMENT_LINE_NOT_FOUND' using errcode='P0002'; end if;

 v_key:='bank-statement:'||v_line.id::text;
 if v_line.status='matched' then
   if v_line.matched_entity_type=p_target_type and v_line.matched_entity_id=p_target_id
     and v_line.matched_gross_amount is not distinct from coalesce(p_gross_amount_received,v_line.amount)
     and v_line.matched_fee_withheld is not distinct from coalesce(p_fee_withheld,0) then
     return jsonb_build_object('line_id',v_line.id,'payment_id',v_line.matched_payment_id,'idempotent',true);
   end if;
   raise exception 'BANK_STATEMENT_LINE_ALREADY_MATCHED' using errcode='23505';
 end if;
 if v_line.status<>'pending' then raise exception 'BANK_STATEMENT_LINE_NOT_PENDING' using errcode='P0001'; end if;
 if (p_target_type='receivable' and v_line.direction<>'credit')
   or (p_target_type='expense' and v_line.direction<>'debit') then
   raise exception 'BANK_STATEMENT_DIRECTION_MISMATCH' using errcode='22023';
 end if;

 if p_target_type='receivable' then
   v_gross:=coalesce(p_gross_amount_received,v_line.amount);
   v_fee:=coalesce(p_fee_withheld,0);
   if v_gross<=0 or v_fee<0 or v_fee>=v_gross or round(v_gross-v_fee,2)<>v_line.amount then
     raise exception 'BANK_STATEMENT_NET_AMOUNT_MISMATCH' using errcode='22023';
   end if;
   v_payment:=public.finance_confirm_receivable_payment(
     p_user_id,p_target_id,v_gross,v_fee,
     v_line.transaction_date::timestamp at time zone 'America/Sao_Paulo',
     'transferencia',v_key,'Conciliação manual de extrato: '||v_line.description
   );
   v_payment_id:=(v_payment->>'payment_id')::uuid;
 else
   if p_gross_amount_received is not null and round(p_gross_amount_received,2)<>v_line.amount then
     raise exception 'BANK_STATEMENT_NET_AMOUNT_MISMATCH' using errcode='22023';
   end if;
   if coalesce(p_fee_withheld,0)<>0 then raise exception 'BANK_STATEMENT_EXPENSE_FEE_NOT_SUPPORTED' using errcode='22023'; end if;
   v_gross:=v_line.amount; v_fee:=0;
   v_payment:=public.finance_confirm_expense_payment(
     p_user_id,p_target_id,v_line.amount,
     v_line.transaction_date::timestamp at time zone 'America/Sao_Paulo',
     'transferencia',coalesce(v_line.external_reference,'bank-statement:'||v_line.fingerprint),
     null,v_key
   );
   v_payment_id:=(v_payment->>'expense_payment_id')::uuid;
 end if;

 update public.bank_statement_lines set status='matched',matched_entity_type=p_target_type,
 matched_entity_id=p_target_id,matched_payment_id=v_payment_id,matched_gross_amount=v_gross,matched_fee_withheld=v_fee
 where id=p_line_id and user_id=p_user_id;

 insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data)
 values(p_user_id,p_user_id,'bank_statement_line',p_line_id,'statement_line_reconciled',
 jsonb_build_object('status','pending','amount',v_line.amount,'direction',v_line.direction),
 jsonb_build_object('status','matched','target_type',p_target_type,'target_id',p_target_id,
 'gross_amount',v_gross,'fee_withheld',v_fee,'net_amount',v_line.amount,'payment_id',v_payment_id));

 return jsonb_build_object('line_id',p_line_id,'payment_id',v_payment_id,'payment',v_payment,'idempotent',false);
end;
$function$;

create or replace function public.finance_ignore_bank_statement_line(p_user_id uuid,p_line_id uuid,p_reason text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public
as $function$
declare
 v_line public.bank_statement_lines%rowtype;
 v_reason text:=nullif(btrim(coalesce(p_reason,'')),'');
begin
 if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
 if v_reason is null or length(v_reason)>300 then raise exception 'BANK_STATEMENT_REASON_INVALID' using errcode='22023'; end if;
 select * into v_line from public.bank_statement_lines where id=p_line_id and user_id=p_user_id for update;
 if not found then raise exception 'BANK_STATEMENT_LINE_NOT_FOUND' using errcode='P0002'; end if;
 if v_line.status='ignored' then return jsonb_build_object('line_id',p_line_id,'status','ignored','idempotent',true); end if;
 if v_line.status<>'pending' then raise exception 'BANK_STATEMENT_LINE_NOT_PENDING' using errcode='P0001'; end if;

 update public.bank_statement_lines set status='ignored',ignored_reason=v_reason where id=p_line_id and user_id=p_user_id;
 insert into public.financial_audit_events(user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data,reason)
 values(p_user_id,p_user_id,'bank_statement_line',p_line_id,'statement_line_ignored',
 jsonb_build_object('status','pending'),jsonb_build_object('status','ignored'),v_reason);
 return jsonb_build_object('line_id',p_line_id,'status','ignored','idempotent',false);
end;
$function$;

revoke all on function public.finance_import_bank_statement(uuid,text,text,text,jsonb) from public,anon,authenticated;
revoke all on function public.finance_reconcile_bank_statement_line(uuid,uuid,text,uuid,numeric,numeric) from public,anon,authenticated;
revoke all on function public.finance_ignore_bank_statement_line(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finance_import_bank_statement(uuid,text,text,text,jsonb) to service_role;
grant execute on function public.finance_reconcile_bank_statement_line(uuid,uuid,text,uuid,numeric,numeric) to service_role;
grant execute on function public.finance_ignore_bank_statement_line(uuid,uuid,text) to service_role;

commit;
