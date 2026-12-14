-- Contractual card rates and operation-level acquirer statements; no paid Open Finance provider.
begin;

create table if not exists public.card_machine_contract_rates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  machine_key text not null check (length(btrim(machine_key)) between 1 and 120),
  machine_name text not null check (length(btrim(machine_name)) between 1 and 120),
  payment_method text not null check (payment_method in ('debito','credito_vista','credito_parcelado')),
  installment_count smallint not null check (
    (payment_method in ('debito','credito_vista') and installment_count=1)
    or (payment_method='credito_parcelado' and installment_count between 2 and 12)
  ),
  contracted_rate_percent numeric(9,6) not null check (contracted_rate_percent between 0 and 100),
  fixed_fee_amount numeric(14,2) not null default 0 check (fixed_fee_amount between 0 and 999999999999.99),
  valid_from date not null,
  valid_until date,
  evidence_note text check (evidence_note is null or length(evidence_note)<=500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_until is null or valid_until>=valid_from),
  unique(id,user_id)
);

create index if not exists card_machine_contract_rates_lookup_idx
  on public.card_machine_contract_rates(user_id,machine_key,payment_method,installment_count,valid_from desc);
create unique index if not exists card_machine_contract_rates_version_uidx
  on public.card_machine_contract_rates(user_id,(lower(machine_key)),payment_method,installment_count,valid_from);

create table if not exists public.card_statement_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_hash char(64) not null check(source_hash ~ '^[0-9a-f]{64}$'),
  file_name text not null check(length(btrim(file_name)) between 1 and 255),
  rows_received integer not null check(rows_received between 1 and 1000),
  rows_inserted integer not null default 0 check(rows_inserted between 0 and 1000),
  duplicates_count integer not null default 0 check(duplicates_count between 0 and 1000),
  import_count integer not null default 1 check(import_count>=1),
  imported_at timestamptz not null default now(),
  unique(user_id,source_hash),
  unique(id,user_id)
);

create table if not exists public.card_statement_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  import_id uuid not null,
  fingerprint char(64) not null check(fingerprint ~ '^[0-9a-f]{64}$'),
  transaction_date date not null,
  machine_name text not null check(length(btrim(machine_name)) between 1 and 120),
  external_reference text not null check(length(btrim(external_reference)) between 1 and 120),
  payment_method text not null check(payment_method in ('debito','credito_vista','credito_parcelado')),
  installment_count smallint not null check (
    (payment_method in ('debito','credito_vista') and installment_count=1)
    or (payment_method='credito_parcelado' and installment_count between 2 and 12)
  ),
  gross_amount numeric(14,2) not null check(gross_amount>0),
  fee_amount numeric(14,2) not null check(fee_amount>=0),
  net_amount numeric(14,2) not null check(net_amount>=0),
  effective_rate_percent numeric(9,6) not null check(effective_rate_percent between 0 and 100),
  contract_rate_id uuid,
  contracted_rate_percent numeric(9,6),
  expected_fee_amount numeric(14,2),
  fee_difference numeric(14,2),
  comparison_status text not null default 'contract_missing' check(comparison_status in ('contract_missing','within_contract','overcharged','below_contract','manual_review')),
  created_at timestamptz not null default now(),
  unique(user_id,fingerprint),
  foreign key(import_id,user_id) references public.card_statement_imports(id,user_id) on delete cascade,
  foreign key(contract_rate_id,user_id) references public.card_machine_contract_rates(id,user_id),
  check(round(gross_amount-fee_amount,2)=net_amount)
);

create index if not exists card_statement_operations_user_date_idx
  on public.card_statement_operations(user_id,transaction_date desc);
create index if not exists card_statement_operations_contract_idx
  on public.card_statement_operations(user_id,comparison_status,transaction_date desc);
create index if not exists card_statement_operations_import_fk_idx
  on public.card_statement_operations(import_id,user_id);
create index if not exists card_statement_operations_contract_rate_fk_idx
  on public.card_statement_operations(contract_rate_id,user_id)
  where contract_rate_id is not null;

alter table public.card_machine_contract_rates enable row level security;
alter table public.card_statement_imports enable row level security;
alter table public.card_statement_operations enable row level security;

create policy card_machine_contract_rates_deny_clients on public.card_machine_contract_rates
  for all to anon,authenticated using(false) with check(false);
create policy card_statement_imports_deny_clients on public.card_statement_imports
  for all to anon,authenticated using(false) with check(false);
create policy card_statement_operations_deny_clients on public.card_statement_operations
  for all to anon,authenticated using(false) with check(false);

revoke all on public.card_machine_contract_rates,public.card_statement_imports,public.card_statement_operations from public,anon,authenticated;
grant select,insert,update,delete on public.card_machine_contract_rates,public.card_statement_imports,public.card_statement_operations to service_role;

create or replace function public.finance_upsert_card_contract_rate(
 p_user_id uuid,p_machine_key text,p_machine_name text,p_payment_method text,p_installment_count integer,
 p_contracted_rate_percent numeric,p_fixed_fee_amount numeric,p_valid_from date,p_valid_until date,p_evidence_note text
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public
as $function$
declare v_row public.card_machine_contract_rates%rowtype;
begin
 if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
 if p_machine_key is null or length(btrim(p_machine_key)) not between 1 and 120
  or p_machine_name is null or length(btrim(p_machine_name)) not between 1 and 120
  or p_payment_method not in ('debito','credito_vista','credito_parcelado')
  or p_installment_count is null
  or (p_payment_method in ('debito','credito_vista') and p_installment_count<>1)
  or (p_payment_method='credito_parcelado' and p_installment_count not between 2 and 12)
  or p_contracted_rate_percent is null or p_contracted_rate_percent not between 0 and 100
  or p_fixed_fee_amount is null or p_fixed_fee_amount<0
  or p_valid_from is null or (p_valid_until is not null and p_valid_until<p_valid_from)
  or length(coalesce(p_evidence_note,''))>500 then
  raise exception 'CARD_CONTRACT_RATE_INVALID' using errcode='22023';
 end if;
 insert into public.card_machine_contract_rates(
  user_id,machine_key,machine_name,payment_method,installment_count,contracted_rate_percent,
  fixed_fee_amount,valid_from,valid_until,evidence_note
 ) values (
  p_user_id,btrim(p_machine_key),btrim(p_machine_name),p_payment_method,p_installment_count,
  p_contracted_rate_percent,p_fixed_fee_amount,p_valid_from,p_valid_until,nullif(btrim(p_evidence_note),'')
 )
 on conflict (user_id,(lower(machine_key)),payment_method,installment_count,valid_from)
 do update set machine_name=excluded.machine_name,
  contracted_rate_percent=excluded.contracted_rate_percent,
  fixed_fee_amount=excluded.fixed_fee_amount,
  valid_until=excluded.valid_until,
  evidence_note=excluded.evidence_note,
  updated_at=now()
 returning * into v_row;

 -- Re-evaluate prior operations when a contract is first entered or corrected.
 -- Statement facts remain immutable; only the contractual comparison changes.
 with evaluated as (
  select o.id,
   c.id as contract_id,
   c.contracted_rate_percent,
   case when c.id is null then null
    else round(o.gross_amount*c.contracted_rate_percent/100+c.fixed_fee_amount,2) end as expected_fee
  from public.card_statement_operations o
  left join lateral (
   select rate.id,rate.contracted_rate_percent,rate.fixed_fee_amount
   from public.card_machine_contract_rates rate
   where rate.user_id=o.user_id
    and lower(rate.machine_key)=lower(o.machine_name)
    and rate.payment_method=o.payment_method
    and rate.installment_count=o.installment_count
    and rate.valid_from<=o.transaction_date
    and (rate.valid_until is null or rate.valid_until>=o.transaction_date)
   order by rate.valid_from desc,rate.created_at desc,rate.id desc
   limit 1
  ) c on true
  where o.user_id=p_user_id
 )
 update public.card_statement_operations o
 set contract_rate_id=e.contract_id,
  contracted_rate_percent=e.contracted_rate_percent,
  expected_fee_amount=e.expected_fee,
  fee_difference=case when e.contract_id is null then null
   else round(o.fee_amount-e.expected_fee,2) end,
  comparison_status=case when e.contract_id is null then 'contract_missing'
   when abs(round(o.fee_amount-e.expected_fee,2))<=0.01 then 'within_contract'
   when round(o.fee_amount-e.expected_fee,2)>0.01 then 'overcharged'
   else 'below_contract' end
 from evaluated e
 where e.id=o.id;

 return jsonb_build_object('contract_rate_id',v_row.id,'machine_key',v_row.machine_key,
  'payment_method',v_row.payment_method,'installment_count',v_row.installment_count,
  'contracted_rate_percent',v_row.contracted_rate_percent,'valid_from',v_row.valid_from);
end;
$function$;

create or replace function public.finance_import_card_statement(
 p_user_id uuid,p_source_hash text,p_file_name text,p_operations jsonb
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public
as $function$
declare
 v_import public.card_statement_imports%rowtype;
 v_item jsonb;
 v_rows integer;
 v_inserted integer:=0;
 v_duplicates integer:=0;
 v_date date;
 v_machine text;
 v_reference text;
 v_method text;
 v_installments integer;
 v_gross numeric(14,2);
 v_fee numeric(14,2);
 v_net numeric(14,2);
 v_rate numeric(9,6);
 v_contract public.card_machine_contract_rates%rowtype;
 v_expected numeric(14,2);
 v_difference numeric(14,2);
 v_status text;
 v_fingerprint text;
 v_has_contract boolean:=false;
 v_rows_affected integer:=0;
begin
 if p_user_id is null then raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501'; end if;
 if p_source_hash is null or p_source_hash !~ '^[0-9a-f]{64}$' then raise exception 'CARD_STATEMENT_HASH_INVALID' using errcode='22023'; end if;
 if p_file_name is null or length(btrim(p_file_name)) not between 1 and 255 then raise exception 'CARD_STATEMENT_FILE_NAME_INVALID' using errcode='22023'; end if;
 if jsonb_typeof(p_operations) is distinct from 'array' then raise exception 'CARD_STATEMENT_OPERATIONS_INVALID' using errcode='22023'; end if;
 v_rows:=jsonb_array_length(p_operations);
 if v_rows<1 or v_rows>1000 then raise exception 'CARD_STATEMENT_ROW_LIMIT' using errcode='22023'; end if;
 insert into public.card_statement_imports(user_id,source_hash,file_name,rows_received)
 values(p_user_id,p_source_hash,btrim(p_file_name),v_rows)
 on conflict(user_id,source_hash) do update set file_name=excluded.file_name,
 import_count=public.card_statement_imports.import_count+1,imported_at=now()
 returning * into v_import;

 for v_item in select value from jsonb_array_elements(p_operations) loop
  begin
   v_date:=(v_item->>'transactionDate')::date;
   v_installments:=(v_item->>'installmentCount')::integer;
   v_gross:=round((v_item->>'grossAmount')::numeric,2);
   v_fee:=round((v_item->>'feeAmount')::numeric,2);
   v_net:=round((v_item->>'netAmount')::numeric,2);
  exception when others then raise exception 'CARD_STATEMENT_OPERATION_INVALID' using errcode='22023'; end;
  v_machine:=nullif(btrim(v_item->>'machineName'),'');
  v_reference:=nullif(btrim(v_item->>'externalReference'),'');
  v_method:=v_item->>'paymentMethod';
  v_fingerprint:=v_item->>'fingerprint';
  if v_date is null or v_machine is null or length(v_machine)>120
   or v_reference is null or length(v_reference)>120
   or v_method not in ('debito','credito_vista','credito_parcelado')
   or (v_method in ('debito','credito_vista') and v_installments<>1)
   or (v_method='credito_parcelado' and v_installments not between 2 and 12)
   or v_gross<=0 or v_fee<0 or v_net<0 or round(v_gross-v_fee,2)<>v_net
   or v_fingerprint is null or v_fingerprint !~ '^[0-9a-f]{64}$' then
   raise exception 'CARD_STATEMENT_OPERATION_INVALID' using errcode='22023';
  end if;

  select * into v_contract from public.card_machine_contract_rates c
   where c.user_id=p_user_id and lower(c.machine_key)=lower(v_machine)
    and c.payment_method=v_method and c.installment_count=v_installments
    and c.valid_from<=v_date and (c.valid_until is null or c.valid_until>=v_date)
   order by c.valid_from desc,c.created_at desc,c.id desc limit 1;
  v_has_contract:=found;
  v_rate:=round(v_fee/v_gross*100,6);

  v_expected:=null;v_difference:=null;v_status:='contract_missing';
  if v_has_contract then
   v_expected:=round(v_gross*v_contract.contracted_rate_percent/100+v_contract.fixed_fee_amount,2);
   v_difference:=round(v_fee-v_expected,2);
   v_status:=case when abs(v_difference)<=0.01 then 'within_contract'
    when v_difference>0.01 then 'overcharged' else 'below_contract' end;
  end if;

  insert into public.card_statement_operations(
   user_id,import_id,fingerprint,transaction_date,machine_name,external_reference,
   payment_method,installment_count,gross_amount,fee_amount,net_amount,effective_rate_percent,
   contract_rate_id,contracted_rate_percent,expected_fee_amount,fee_difference,comparison_status
  ) values (
   p_user_id,v_import.id,v_fingerprint,v_date,v_machine,v_reference,v_method,v_installments,
   v_gross,v_fee,v_net,v_rate,case when v_has_contract then v_contract.id else null end,
   case when v_has_contract then v_contract.contracted_rate_percent else null end,
   v_expected,v_difference,v_status
  ) on conflict(user_id,fingerprint) do nothing;
  get diagnostics v_rows_affected = row_count;
  if v_rows_affected=1 then v_inserted:=v_inserted+1; else v_duplicates:=v_duplicates+1; end if;
 end loop;
 update public.card_statement_imports set rows_received=v_rows,rows_inserted=v_inserted,
  duplicates_count=v_duplicates,imported_at=now() where id=v_import.id and user_id=p_user_id;
 return jsonb_build_object('import_id',v_import.id,'rows_received',v_rows,'rows_inserted',v_inserted,
  'duplicates_count',v_duplicates,'idempotent',v_inserted=0);
end;
$function$;

revoke all on function public.finance_upsert_card_contract_rate(uuid,text,text,text,integer,numeric,numeric,date,date,text) from public,anon,authenticated;
revoke all on function public.finance_import_card_statement(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.finance_upsert_card_contract_rate(uuid,text,text,text,integer,numeric,numeric,date,date,text) to service_role;
grant execute on function public.finance_import_card_statement(uuid,text,text,jsonb) to service_role;

commit;
