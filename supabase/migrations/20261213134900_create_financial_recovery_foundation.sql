-- Fundação financeira P.E.R.: clientes, fiado, recebíveis, pagamentos parciais e trilha de auditoria.
-- Migration aditiva exclusiva para homologação P127; produção permanece fora do escopo.

begin;

-- Aditivo à tabela já existente; nulo significa limite não configurado.
alter table public.per_user_settings
  add column if not exists fiado_global_limit numeric(14,2),
  add column if not exists fiado_alert_threshold_percent numeric(5,2),
  add column if not exists fiado_limit_policy text not null default 'alert_only',
  add column if not exists business_timezone text not null default 'America/Sao_Paulo',
  add column if not exists currency text not null default 'BRL';

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.per_user_settings'::regclass and conname='per_user_settings_fiado_global_limit_nonnegative') then
    alter table public.per_user_settings add constraint per_user_settings_fiado_global_limit_nonnegative check (fiado_global_limit is null or fiado_global_limit >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.per_user_settings'::regclass and conname='per_user_settings_fiado_alert_percent_range') then
    alter table public.per_user_settings add constraint per_user_settings_fiado_alert_percent_range check (fiado_alert_threshold_percent is null or fiado_alert_threshold_percent between 0 and 100);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.per_user_settings'::regclass and conname='per_user_settings_fiado_limit_policy_allowed') then
    alter table public.per_user_settings add constraint per_user_settings_fiado_limit_policy_allowed check (fiado_limit_policy in ('alert_only','require_confirmation'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.per_user_settings'::regclass and conname='per_user_settings_currency_brl') then
    alter table public.per_user_settings add constraint per_user_settings_currency_brl check (currency='BRL');
  end if;
end $$;

create table public.payment_machines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_machine_id text,
  name text not null,
  brand text not null,
  debit_rate numeric(9,6) check(debit_rate is null or debit_rate between 0 and 100),
  credit_sight_rate numeric(9,6) check(credit_sight_rate is null or credit_sight_rate between 0 and 100),
  credit_installment_rate numeric(9,6) check(credit_installment_rate is null or credit_installment_rate between 0 and 100),
  pix_rate numeric(9,6) check(pix_rate is null or pix_rate between 0 and 100),
  settlement_days integer check(settlement_days is null or settlement_days >= 0),
  legacy_connected_flag boolean,
  connection_status text not null default 'not_verified'
    check(connection_status in ('not_verified','manual_only','connected_verified','disconnected')),
  last_sync_raw text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  unique(user_id,legacy_machine_id)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(btrim(name))>0),
  phone text,
  phone_normalized text,
  email text,
  preferred_contact_channel text check(preferred_contact_channel is null or preferred_contact_channel in ('whatsapp','sms','email','phone','none')),
  individual_credit_limit numeric(14,2) check(individual_credit_limit is null or individual_credit_limit>=0),
  alert_threshold_percent numeric(5,2) check(alert_threshold_percent is null or alert_threshold_percent between 0 and 100),
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id)
);
create index customers_user_name_idx on public.customers(user_id,name);
create index customers_user_phone_idx on public.customers(user_id,phone_normalized) where phone_normalized is not null;

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid,
  description text not null,
  sale_date timestamptz not null,
  total_amount numeric(14,2) not null check(total_amount>0),
  currency text not null default 'BRL' check(currency='BRL'),
  status text not null default 'registered' check(status in ('registered','canceled')),
  cancellation_reason text,
  idempotency_key text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  unique(id,user_id,customer_id),
  foreign key(customer_id,user_id) references public.customers(id,user_id),
  check((status='registered' and cancellation_reason is null) or (status='canceled' and nullif(btrim(cancellation_reason),'') is not null))
);
create unique index sales_user_idempotency_uidx on public.sales(user_id,idempotency_key) where idempotency_key is not null;
create index sales_user_date_idx on public.sales(user_id,sale_date desc);
create index sales_user_customer_date_idx on public.sales(user_id,customer_id,sale_date desc);

create table public.receivables (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sale_id uuid,
  customer_id uuid,
  receivable_type text not null check(receivable_type in ('customer_credit','card_settlement','pix_pending','other')),
  payer_label text,
  payment_method text not null check(payment_method in ('pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia')),
  machine_id uuid,
  installment_number integer,
  installment_count integer,
  amount_due numeric(14,2) not null check(amount_due>0),
  fee_estimated numeric(14,2) check(fee_estimated is null or fee_estimated>=0),
  net_estimated numeric(14,2),
  due_date date not null,
  status text not null default 'open' check(status in ('open','canceled','renegotiated','written_off')),
  origin_description text not null,
  replaces_receivable_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  unique(id,user_id,customer_id),
  foreign key(sale_id,user_id) references public.sales(id,user_id),
  foreign key(sale_id,user_id,customer_id) references public.sales(id,user_id,customer_id),
  foreign key(customer_id,user_id) references public.customers(id,user_id),
  foreign key(machine_id,user_id) references public.payment_machines(id,user_id),
  foreign key(replaces_receivable_id,user_id) references public.receivables(id,user_id),
  foreign key(replaces_receivable_id,user_id,customer_id) references public.receivables(id,user_id,customer_id),
  check(fee_estimated is null or fee_estimated<=amount_due),
  check((fee_estimated is null and net_estimated is null) or (fee_estimated is not null and net_estimated is not null and net_estimated=amount_due-fee_estimated)),
  check((installment_number is null and installment_count is null) or (installment_number is not null and installment_count is not null and installment_count>=1 and installment_number between 1 and installment_count)),
  check(receivable_type<>'customer_credit' or customer_id is not null)
);
create index receivables_user_due_status_idx on public.receivables(user_id,due_date,status);
create index receivables_user_customer_due_idx on public.receivables(user_id,customer_id,due_date);
create index receivables_user_sale_idx on public.receivables(user_id,sale_id);

-- Excesso de fiado: exceção explícita, limitada à venda e auditável.
create table public.fiado_limit_exceptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sale_id uuid not null,
  customer_id uuid not null,
  limit_scope text not null check(limit_scope in ('individual','global','both')),
  individual_limit_at_decision numeric(14,2),
  global_limit_at_decision numeric(14,2),
  individual_exposure_before numeric(14,2) not null check(individual_exposure_before>=0),
  global_exposure_before numeric(14,2) not null check(global_exposure_before>=0),
  requested_amount numeric(14,2) not null check(requested_amount>0),
  reason text not null check(length(btrim(reason))>0),
  authorized_by uuid not null,
  created_at timestamptz not null default now(),
  unique(id,user_id),
  unique(user_id,sale_id),
  foreign key(sale_id,user_id,customer_id) references public.sales(id,user_id,customer_id),
  foreign key(customer_id,user_id) references public.customers(id,user_id),
  check(individual_limit_at_decision is null or individual_limit_at_decision>=0),
  check(global_limit_at_decision is null or global_limit_at_decision>=0),
  check(authorized_by=user_id)
);

-- Esta tabela é distinta de public.payments, que continua sendo billing SaaS.
create table public.receivable_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  receivable_id uuid not null,
  gross_amount_received numeric(14,2) not null check(gross_amount_received>0),
  fee_withheld numeric(14,2) check(fee_withheld is null or fee_withheld>=0),
  net_amount_received numeric(14,2) check(net_amount_received is null or net_amount_received>=0),
  received_at timestamptz,
  payment_method text not null check(payment_method in ('pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia')),
  status text not null default 'reported' check(status in ('reported','confirmed','canceled','contested')),
  external_reference text,
  idempotency_key text,
  evidence_file_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  foreign key(receivable_id,user_id) references public.receivables(id,user_id),
  check(fee_withheld is null or fee_withheld<=gross_amount_received),
  check((fee_withheld is null and net_amount_received is null) or (fee_withheld is not null and net_amount_received is not null and net_amount_received=gross_amount_received-fee_withheld)),
  check(status<>'confirmed' or (received_at is not null and fee_withheld is not null and net_amount_received is not null))
);
create unique index receivable_payments_user_idempotency_uidx on public.receivable_payments(user_id,idempotency_key) where idempotency_key is not null;
create unique index receivable_payments_external_reference_uidx on public.receivable_payments(user_id,external_reference) where external_reference is not null;
create index receivable_payments_user_receivable_status_idx on public.receivable_payments(user_id,receivable_id,status);

-- Reversão é evento compensatório; pagamento confirmado original permanece intacto.
create table public.receivable_payment_reversals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  payment_id uuid not null,
  gross_amount_reversed numeric(14,2) not null check(gross_amount_reversed>0),
  fee_reversed numeric(14,2) not null check(fee_reversed>=0),
  net_amount_reversed numeric(14,2) not null check(net_amount_reversed>=0),
  reversed_at timestamptz not null,
  reason text not null check(length(btrim(reason))>0),
  authorized_by uuid not null,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique(id,user_id),
  foreign key(payment_id,user_id) references public.receivable_payments(id,user_id),
  check(fee_reversed<=gross_amount_reversed),
  check(net_amount_reversed=gross_amount_reversed-fee_reversed),
  check(authorized_by=user_id)
);
create unique index receivable_payment_reversals_idempotency_uidx
  on public.receivable_payment_reversals(user_id,idempotency_key);
create index receivable_payment_reversals_payment_idx
  on public.receivable_payment_reversals(user_id,payment_id);


create table public.receivable_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  receivable_id uuid not null,
  adjustment_type text not null check(adjustment_type in ('discount','write_off','increase','decrease','correction')),
  effect text not null check(effect in ('reduce','increase')),
  amount numeric(14,2) not null check(amount>0),
  reason text not null check(length(btrim(reason))>0),
  status text not null default 'pending' check(status in ('pending','confirmed','canceled')),
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(receivable_id,user_id) references public.receivables(id,user_id),
  check((adjustment_type in ('discount','write_off','decrease') and effect='reduce') or (adjustment_type='increase' and effect='increase') or adjustment_type='correction'),
  check(approved_by is null or approved_by=user_id)
);
create index receivable_adjustments_user_receivable_idx on public.receivable_adjustments(user_id,receivable_id,status);

create table public.collection_message_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  channel text not null check(channel in ('whatsapp_manual','sms','email','phone','other')),
  body text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id)
);

create table public.collection_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  receivable_id uuid not null,
  customer_id uuid not null,
  scheduled_at timestamptz not null,
  channel text not null check(channel in ('whatsapp_manual','sms','email','phone','other')),
  message_template_id uuid,
  message_preview text,
  status text not null default 'scheduled' check(status in ('scheduled','canceled','failed','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  unique(id,user_id,customer_id),
  unique(id,user_id,customer_id,receivable_id),
  foreign key(receivable_id,user_id) references public.receivables(id,user_id),
  foreign key(receivable_id,user_id,customer_id) references public.receivables(id,user_id,customer_id),
  foreign key(customer_id,user_id) references public.customers(id,user_id),
  foreign key(message_template_id,user_id) references public.collection_message_templates(id,user_id)
);
create index collection_schedules_user_time_status_idx on public.collection_schedules(user_id,scheduled_at,status);

create table public.collection_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  collection_schedule_id uuid,
  receivable_id uuid not null,
  customer_id uuid not null,
  event_type text not null check(event_type in ('message_prepared','collection_scheduled','channel_opened','user_confirmed_sent','provider_accepted','provider_delivered','send_failed','canceled','reply_received','promise_recorded')),
  event_at timestamptz not null default now(),
  channel text,
  provider text,
  provider_message_id text,
  recipient_snapshot text,
  message_snapshot text,
  result_details jsonb not null default '{}'::jsonb check(jsonb_typeof(result_details)='object'),
  created_at timestamptz not null default now(),
  foreign key(collection_schedule_id,user_id) references public.collection_schedules(id,user_id),
  foreign key(collection_schedule_id,user_id,customer_id,receivable_id) references public.collection_schedules(id,user_id,customer_id,receivable_id),
  foreign key(receivable_id,user_id) references public.receivables(id,user_id),
  foreign key(receivable_id,user_id,customer_id) references public.receivables(id,user_id,customer_id),
  foreign key(customer_id,user_id) references public.customers(id,user_id)
);
create index collection_events_user_receivable_time_idx on public.collection_events(user_id,receivable_id,event_at desc);
create unique index collection_events_provider_message_uidx on public.collection_events(user_id,provider,provider_message_id) where provider is not null and provider_message_id is not null;

create table public.payment_promises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  receivable_id uuid not null,
  customer_id uuid not null,
  promised_amount numeric(14,2) not null check(promised_amount>0),
  promised_date date not null,
  status text not null default 'registered' check(status in ('registered','fulfilled','overdue','renegotiated','canceled')),
  source_channel text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(receivable_id,user_id,customer_id) references public.receivables(id,user_id,customer_id),
  foreign key(customer_id,user_id) references public.customers(id,user_id)
);
create index payment_promises_user_date_status_idx on public.payment_promises(user_id,promised_date,status);

create table public.expense_recurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  description text not null,
  frequency text not null check(frequency in ('weekly','monthly','quarterly','yearly')),
  interval_count integer not null default 1 check(interval_count >= 1),
  next_due_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  description text not null,
  category text,
  supplier_name text,
  amount numeric(14,2) not null check(amount>0),
  currency text not null default 'BRL' check(currency='BRL'),
  competence_date date,
  due_date date,
  recurrence_id uuid,
  evidence_file_id uuid,
  status text not null default 'planned' check(status in ('planned','open','canceled','disputed')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  foreign key(recurrence_id,user_id) references public.expense_recurrences(id,user_id)
);
create index expenses_user_due_status_idx on public.expenses(user_id,due_date,status);

create table public.expense_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expense_id uuid not null,
  amount_paid numeric(14,2) not null check(amount_paid>0),
  paid_at timestamptz,
  payment_method text check(payment_method is null or payment_method in ('pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia')),
  status text not null default 'reported' check(status in ('reported','confirmed','canceled','contested')),
  idempotency_key text,
  external_reference text,
  evidence_file_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  foreign key(expense_id,user_id) references public.expenses(id,user_id),
  check(status<>'confirmed' or paid_at is not null)
);
create unique index expense_payments_user_idempotency_uidx on public.expense_payments(user_id,idempotency_key) where idempotency_key is not null;
create unique index expense_payments_user_external_reference_uidx on public.expense_payments(user_id,external_reference) where external_reference is not null;
create index expense_payments_user_expense_status_idx on public.expense_payments(user_id,expense_id,status);

create table public.expense_payment_reversals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expense_payment_id uuid not null,
  amount_reversed numeric(14,2) not null check(amount_reversed>0),
  reversed_at timestamptz not null,
  reason text not null check(length(btrim(reason))>0),
  authorized_by uuid not null,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique(id,user_id),
  foreign key(expense_payment_id,user_id) references public.expense_payments(id,user_id),
  check(authorized_by=user_id)
);
create unique index expense_payment_reversals_idempotency_uidx
  on public.expense_payment_reversals(user_id,idempotency_key);
create index expense_payment_reversals_payment_idx
  on public.expense_payment_reversals(user_id,expense_payment_id);


create table public.per_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check(category in ('inadimplencia','descontos_excessivos','taxas_cartao','tarifas_bancarias','juros_encargos','gastos_desnecessarios','desperdicios_financeiros')),
  title text not null,
  source_type text,
  source_id uuid,
  period_start date,
  period_end date,
  estimated_amount numeric(14,2) check(estimated_amount is null or estimated_amount>=0),
  confirmed_amount numeric(14,2) check(confirmed_amount is null or confirmed_amount>=0),
  status text not null default 'open' check(status in ('open','confirmed','dismissed','resolved')),
  calculation_version text,
  calculation_inputs jsonb not null default '{}'::jsonb check(jsonb_typeof(calculation_inputs)='object'),
  certainty text,
  limitations text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  check(period_end is null or period_start is null or period_end>=period_start)
);
create index per_occurrences_user_category_status_created_idx on public.per_occurrences(user_id,category,status,created_at desc);

create table public.per_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  occurrence_id uuid not null,
  title text not null,
  description text,
  responsible_user_id uuid,
  due_at timestamptz,
  status text not null default 'to_do' check(status in ('to_do','in_progress','waiting_third_party','waiting_confirmation','completed','canceled','not_executable')),
  next_step text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,user_id),
  unique(id,user_id,occurrence_id),
  foreign key(occurrence_id,user_id) references public.per_occurrences(id,user_id),
  check(responsible_user_id is null or responsible_user_id=user_id)
);
create index per_actions_user_status_due_idx on public.per_actions(user_id,status,due_at);

create table public.evidence_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null check(file_size>0),
  sha256 char(64) not null check(sha256 ~ '^[0-9a-f]{64}$'),
  related_entity_type text not null,
  related_entity_id uuid not null,
  created_at timestamptz not null default now(),
  unique(user_id,storage_path),
  unique(id,user_id)
);

alter table public.expenses
  add constraint expenses_evidence_user_fk
  foreign key(evidence_file_id,user_id) references public.evidence_files(id,user_id);

alter table public.expense_payments
  add constraint expense_payments_evidence_user_fk
  foreign key(evidence_file_id,user_id) references public.evidence_files(id,user_id);

create table public.per_occurrence_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  occurrence_id uuid not null,
  action_id uuid,
  result_type text not null check(result_type in ('recovered_value','confirmed_saving','avoided_loss_with_evidence','non_financial')),
  amount numeric(14,2) check(amount is null or amount>=0),
  confirmed_at timestamptz not null default now(),
  evidence_file_id uuid,
  confirmation_notes text,
  created_at timestamptz not null default now(),
  foreign key(occurrence_id,user_id) references public.per_occurrences(id,user_id),
  foreign key(action_id,user_id) references public.per_actions(id,user_id),
  foreign key(action_id,user_id,occurrence_id) references public.per_actions(id,user_id,occurrence_id),
  foreign key(evidence_file_id,user_id) references public.evidence_files(id,user_id),
  check((result_type='non_financial' and amount is null) or (result_type<>'non_financial' and amount is not null)),
  check(result_type='non_financial' or evidence_file_id is not null)
);

alter table public.receivable_payments
  add constraint receivable_payments_evidence_user_fk
  foreign key(evidence_file_id,user_id) references public.evidence_files(id,user_id);

create table public.financial_audit_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_user_id uuid references auth.users(id),
  entity_type text not null,
  entity_id uuid not null,
  event_type text not null,
  before_data jsonb,
  after_data jsonb,
  reason text,
  request_id text,
  created_at timestamptz not null default now(),
  check(actor_user_id is null or actor_user_id=user_id)
);
create index financial_audit_events_user_entity_time_idx on public.financial_audit_events(user_id,entity_type,entity_id,created_at desc);

-- Arquivo integral e rastreabilidade de cada registro legado. Os 81 lançamentos
-- atuais têm isDemo=true e receberão preserved_demo, sem criar caixa operacional.
create table public.legacy_financial_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_source text not null,
  legacy_record_id text not null,
  legacy_ordinal integer not null check(legacy_ordinal >= 0),
  source_hash char(64) not null check(source_hash ~ '^[0-9a-f]{64}$'),
  migration_version text not null,
  migration_status text not null
    check(migration_status in ('preserved_demo','unclassified','mapped','excluded')),
  original_payload jsonb not null check(jsonb_typeof(original_payload)='object'),
  captured_at timestamptz not null default now(),
  unique(user_id,legacy_source,legacy_record_id,migration_version),
  unique(user_id,legacy_source,legacy_ordinal,migration_version)
);

create table public.legacy_record_mappings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_source text not null,
  legacy_record_id text not null,
  target_entity_type text,
  target_entity_id uuid,
  source_hash char(64) not null check(source_hash ~ '^[0-9a-f]{64}$'),
  migration_version text not null,
  status text not null check(status in ('pending','mapped','preserved_demo','error','excluded')),
  error_details text,
  migrated_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id,legacy_source,legacy_record_id,migration_version)
);

-- View centraliza o saldo: obrigação original + aumentos - reduções - pagamentos confirmados.
create view public.receivable_balances
with (security_invoker=true)
as
select
  r.id as receivable_id,
  r.user_id,
  r.amount_due
    + coalesce(adj.increases,0)
    - coalesce(adj.reductions,0)
    - coalesce(pay.confirmed_gross,0)
    + coalesce(rev.reversed_gross,0) as open_balance,
  coalesce(pay.confirmed_gross,0)-coalesce(rev.reversed_gross,0) as confirmed_gross_received,
  coalesce(pay.confirmed_fees,0)-coalesce(rev.reversed_fees,0) as confirmed_fees_withheld,
  coalesce(pay.confirmed_net,0)-coalesce(rev.reversed_net,0) as confirmed_net_received,
  case
    when r.status='canceled' then 'canceled'
    when r.status='renegotiated' then 'renegotiated'
    when r.status='written_off' then 'written_off'
    when r.amount_due + coalesce(adj.increases,0) - coalesce(adj.reductions,0)
      - coalesce(pay.confirmed_gross,0) + coalesce(rev.reversed_gross,0) > 0
      and coalesce(pay.confirmed_gross,0)-coalesce(rev.reversed_gross,0) > 0
      then 'partially_paid'
    when r.amount_due + coalesce(adj.increases,0) - coalesce(adj.reductions,0)
      - coalesce(pay.confirmed_gross,0) + coalesce(rev.reversed_gross,0) <= 0
      and greatest(
        r.amount_due + coalesce(adj.increases,0) - coalesce(adj.reductions,0)
          + coalesce(adj.write_offs,0),
        0
      ) > 0
      and coalesce(pay.confirmed_gross,0)-coalesce(rev.reversed_gross,0)
        >= greatest(
          r.amount_due + coalesce(adj.increases,0) - coalesce(adj.reductions,0)
            + coalesce(adj.write_offs,0),
          0
        )
      then 'settled'
    when r.amount_due + coalesce(adj.increases,0) - coalesce(adj.reductions,0)
      - coalesce(pay.confirmed_gross,0) + coalesce(rev.reversed_gross,0) <= 0
      and coalesce(adj.write_offs,0) > 0 then 'written_off'
    when r.amount_due + coalesce(adj.increases,0) - coalesce(adj.reductions,0)
      - coalesce(pay.confirmed_gross,0) + coalesce(rev.reversed_gross,0) <= 0
      and coalesce(adj.reductions,0) > 0 then 'adjusted_closed'
    when r.amount_due + coalesce(adj.increases,0) - coalesce(adj.reductions,0)
      - coalesce(pay.confirmed_gross,0) + coalesce(rev.reversed_gross,0) <= 0
      then 'settled'
    else 'open'
  end as balance_status
from public.receivables r
left join lateral (
  select
    sum(a.amount) filter(where a.effect='increase') as increases,
    sum(a.amount) filter(where a.effect='reduce') as reductions,
    sum(a.amount) filter(where a.adjustment_type='write_off' and a.effect='reduce') as write_offs
  from public.receivable_adjustments a
  where a.user_id=r.user_id and a.receivable_id=r.id and a.status='confirmed'
) adj on true
left join lateral (
  select
    sum(p.gross_amount_received) as confirmed_gross,
    sum(p.fee_withheld) as confirmed_fees,
    sum(p.net_amount_received) as confirmed_net
  from public.receivable_payments p
  where p.user_id=r.user_id and p.receivable_id=r.id and p.status='confirmed'
) pay on true
left join lateral (
  select
    sum(x.gross_amount_reversed) as reversed_gross,
    sum(x.fee_reversed) as reversed_fees,
    sum(x.net_amount_reversed) as reversed_net
  from public.receivable_payment_reversals x
  join public.receivable_payments p
    on p.id=x.payment_id and p.user_id=x.user_id
  where x.user_id=r.user_id and p.receivable_id=r.id
) rev on true;

-- RLS e grants: leitura somente dos registros próprios; escrita direta negada.
-- As operações de escrita serão implementadas e testadas em rotas/RPCs server-side.
alter table public.payment_machines enable row level security;
alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.receivables enable row level security;
alter table public.receivable_payments enable row level security;
alter table public.receivable_adjustments enable row level security;
alter table public.collection_schedules enable row level security;
alter table public.collection_events enable row level security;
alter table public.payment_promises enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_payments enable row level security;
alter table public.per_occurrences enable row level security;
alter table public.per_actions enable row level security;
alter table public.per_occurrence_results enable row level security;
alter table public.evidence_files enable row level security;
alter table public.financial_audit_events enable row level security;
alter table public.legacy_financial_snapshots enable row level security;
alter table public.legacy_record_mappings enable row level security;
alter table public.collection_message_templates enable row level security;
alter table public.expense_recurrences enable row level security;
alter table public.fiado_limit_exceptions enable row level security;
alter table public.receivable_payment_reversals enable row level security;
alter table public.expense_payment_reversals enable row level security;

do $$
declare t text;
tables text[] := array['payment_machines','customers','sales','receivables','expense_payment_reversals','receivable_payment_reversals','fiado_limit_exceptions','receivable_payments','receivable_adjustments','collection_message_templates','collection_schedules','collection_events','payment_promises','expense_recurrences','expenses','expense_payments','per_occurrences','per_actions','per_occurrence_results','evidence_files','financial_audit_events','legacy_financial_snapshots','legacy_record_mappings'];
begin
  foreach t in array tables loop
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid())=user_id)',t||'_select_own',t);
    execute format('revoke all on table public.%I from public, anon, authenticated',t);
    execute format('grant select on table public.%I to authenticated',t);
    execute format('grant all on table public.%I to service_role',t);
  end loop;
end $$;
revoke all on public.receivable_balances from public,anon;
grant select on public.receivable_balances to authenticated,service_role;

create view public.expense_balances
with (security_invoker=true)
as
select
  e.id as expense_id,
  e.user_id,
  e.amount - coalesce(p.confirmed_paid,0) + coalesce(r.reversed_paid,0) as open_balance,
  coalesce(p.confirmed_paid,0)-coalesce(r.reversed_paid,0) as confirmed_paid,
  case
    when e.status='canceled' then 'canceled'
    when e.status='disputed' then 'disputed'
    when e.status='planned' and coalesce(p.confirmed_paid,0)=0 then 'planned'
    when e.amount - coalesce(p.confirmed_paid,0) + coalesce(r.reversed_paid,0) <= 0 then 'paid'
    when coalesce(p.confirmed_paid,0)-coalesce(r.reversed_paid,0) > 0 then 'partially_paid'
    else 'open'
  end as payment_status
from public.expenses e
left join lateral (
  select sum(x.amount_paid) as confirmed_paid
  from public.expense_payments x
  where x.user_id=e.user_id and x.expense_id=e.id and x.status='confirmed'
) p on true
left join lateral (
  select sum(x.amount_reversed) as reversed_paid
  from public.expense_payment_reversals x
  join public.expense_payments ep
    on ep.id=x.expense_payment_id and ep.user_id=x.user_id
  where x.user_id=e.user_id and ep.expense_id=e.id
) r on true;

revoke all on public.expense_balances from public,anon;
grant select on public.expense_balances to authenticated,service_role;

create view public.fiado_customer_exposure
with (security_invoker=true)
as
select r.user_id,r.customer_id,sum(greatest(b.open_balance,0)) as exposure
from public.receivables r
join public.receivable_balances b
  on b.receivable_id=r.id and b.user_id=r.user_id
where r.receivable_type='customer_credit' and r.status='open' and b.open_balance>0
group by r.user_id,r.customer_id;

create view public.fiado_global_exposure
with (security_invoker=true)
as
select r.user_id,sum(greatest(b.open_balance,0)) as exposure
from public.receivables r
join public.receivable_balances b
  on b.receivable_id=r.id and b.user_id=r.user_id
where r.receivable_type='customer_credit' and r.status='open' and b.open_balance>0
group by r.user_id;

revoke all on public.fiado_customer_exposure,public.fiado_global_exposure from public,anon;
grant select on public.fiado_customer_exposure,public.fiado_global_exposure to authenticated,service_role;

-- Registros de evento são append-only: corrigir com evento compensatório.
create schema if not exists app_private;
revoke all on schema app_private from public,anon,authenticated;
grant usage on schema app_private to service_role;
create or replace function app_private.reject_append_only_mutation()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
  raise exception 'Append-only record: insert a compensating event instead of editing or deleting.';
end $$;
grant execute on function app_private.reject_append_only_mutation() to service_role;

-- Composite FKs use MATCH SIMPLE by default. They do not compare remaining
-- columns when customer_id is NULL. Enforce sale and replacement customer
-- equality explicitly so nullable customer links cannot bypass tenant/business integrity.
create or replace function app_private.validate_receivable_customer_links()
returns trigger
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_sale_customer_id uuid;
  v_replaced_customer_id uuid;
begin
  if new.sale_id is not null then
    select s.customer_id
      into v_sale_customer_id
      from public.sales s
     where s.id=new.sale_id and s.user_id=new.user_id;

    if not found then
      raise exception 'Linked sale does not belong to this account.'
        using errcode='23503';
    end if;

    if v_sale_customer_id is distinct from new.customer_id then
      raise exception 'Receivable customer must match the linked sale customer.'
        using errcode='23514';
    end if;
  end if;

  if new.replaces_receivable_id is not null then
    select r.customer_id
      into v_replaced_customer_id
      from public.receivables r
     where r.id=new.replaces_receivable_id and r.user_id=new.user_id;

    if not found then
      raise exception 'Replaced receivable does not belong to this account.'
        using errcode='23503';
    end if;

    if v_replaced_customer_id is distinct from new.customer_id then
      raise exception 'Renegotiated receivable must preserve the original customer.'
        using errcode='23514';
    end if;
  end if;

  return new;
end;
$function$;
grant execute on function app_private.validate_receivable_customer_links() to service_role;

create trigger receivables_validate_customer_links
before insert or update of sale_id,customer_id,replaces_receivable_id,user_id
on public.receivables
for each row execute function app_private.validate_receivable_customer_links();

create or replace function app_private.reject_confirmed_financial_mutation()
returns trigger
language plpgsql
security invoker
set search_path=pg_catalog
as $function$
begin
  if to_jsonb(old)->>'status' = 'confirmed' then
    raise exception 'Confirmed financial entry is immutable; write a compensating event.';
  end if;
  if tg_op='DELETE' then
    return old;
  end if;
  return new;
end;
$function$;
grant execute on function app_private.reject_confirmed_financial_mutation() to service_role;

create trigger receivable_payments_confirmed_immutable
before update or delete on public.receivable_payments
for each row execute function app_private.reject_confirmed_financial_mutation();
create trigger receivable_adjustments_confirmed_immutable
before update or delete on public.receivable_adjustments
for each row execute function app_private.reject_confirmed_financial_mutation();
create trigger expense_payments_confirmed_immutable
before update or delete on public.expense_payments
for each row execute function app_private.reject_confirmed_financial_mutation();

create trigger receivable_payment_reversals_append_only
before update or delete on public.receivable_payment_reversals
for each row execute function app_private.reject_append_only_mutation();
create trigger expense_payment_reversals_append_only
before update or delete on public.expense_payment_reversals
for each row execute function app_private.reject_append_only_mutation();
create trigger fiado_limit_exceptions_append_only
before update or delete on public.fiado_limit_exceptions
for each row execute function app_private.reject_append_only_mutation();

create trigger collection_events_append_only before update or delete on public.collection_events
for each row execute function app_private.reject_append_only_mutation();
create trigger financial_audit_events_append_only before update or delete on public.financial_audit_events
for each row execute function app_private.reject_append_only_mutation();
create trigger per_occurrence_results_append_only before update or delete on public.per_occurrence_results
for each row execute function app_private.reject_append_only_mutation();

-- Operações transacionais futuras, obrigatórias antes de qualquer ativação:
-- create_sale_with_receivables; record/confirm/reverse_receivable_payment;
-- A reversão deve ser limitada ao saldo não revertido da entrada original;
-- service RPC deve bloquear a entrada (FOR UPDATE) e usar idempotency_key;
-- bloquear também o recebível e exigir que pagamentos confirmados acumulados
-- não excedam o saldo aberto, considerando ajustes e estornos já registrados.
-- Estado 'settled'/'partially_paid' é derivado das views, nunca gravado no status-base.
-- apply_receivable_adjustment; renegotiate_receivable;
-- check_fiado_exposure; authorize_fiado_exception;
-- schedule_collection; record_collection_event;
-- create_per_occurrence; confirm_per_result.
-- Fiado global: bloquear a linha de per_user_settings do user_id com SELECT ... FOR UPDATE
-- antes de calcular a exposição e autorizar a venda; isso serializa todas as vendas
-- de fiado simultâneas do mesmo negócio. Também bloquear a linha customers(id,user_id)
-- da pessoa para validar o limite individual. Nunca confiar em leitura feita antes
-- da transação nem validar limites apenas no frontend.
-- Estorno: bloquear o pagamento original FOR UPDATE, validar soma dos estornos
-- existentes + novo estorno <= valor confirmado original; mesma regra para despesas.
-- Exigir identidade autenticada, propriedade, chaves compostas, idempotência,
-- auditoria e commit/rollback atômicos. service_role nunca chega ao navegador.
-- Nenhuma importação dos JSONB atuais nesta proposta; os 81 registros isDemo=true
-- permanecem preservados como demonstração, fora dos indicadores financeiros reais.



-- RPC transacionais disponíveis somente ao service_role do backend.
-- A API valida o JWT e injeta o user_id; o navegador nunca recebe a chave privilegiada.
create unique index customers_user_phone_normalized_uidx
  on public.customers(user_id,phone_normalized)
  where phone_normalized is not null;

create or replace function public.finance_create_customer(
  p_user_id uuid,
  p_name text,
  p_phone text default null,
  p_email text default null,
  p_individual_credit_limit numeric default null,
  p_alert_threshold_percent numeric default null
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public,app_private
as $function$
declare
  v_name text := btrim(coalesce(p_name,''));
  v_phone text := nullif(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),'');
  v_customer public.customers%rowtype;
begin
  if p_user_id is null then
    raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501';
  end if;
  if length(v_name)<2 or length(v_name)>120 then
    raise exception 'CUSTOMER_NAME_INVALID' using errcode='22023';
  end if;
  if p_email is not null and (length(btrim(p_email))>254 or btrim(p_email) !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then
    raise exception 'CUSTOMER_EMAIL_INVALID' using errcode='22023';
  end if;
  if v_phone is not null and length(v_phone) not between 8 and 15 then
    raise exception 'CUSTOMER_PHONE_INVALID' using errcode='22023';
  end if;
  if p_individual_credit_limit is not null and p_individual_credit_limit<0 then
    raise exception 'CUSTOMER_LIMIT_INVALID' using errcode='22023';
  end if;
  if p_alert_threshold_percent is not null and p_alert_threshold_percent not between 0 and 100 then
    raise exception 'CUSTOMER_ALERT_INVALID' using errcode='22023';
  end if;
  if v_phone is not null and exists (
    select 1 from public.customers
    where user_id=p_user_id and phone_normalized=v_phone and archived_at is null
  ) then
    raise exception 'CUSTOMER_PHONE_ALREADY_EXISTS' using errcode='23505';
  end if;

  insert into public.customers(
    user_id,name,phone,phone_normalized,email,individual_credit_limit,alert_threshold_percent
  ) values (
    p_user_id,v_name,nullif(btrim(coalesce(p_phone,'')),''),v_phone,
    nullif(btrim(coalesce(p_email,'')),''),p_individual_credit_limit,p_alert_threshold_percent
  )
  returning * into v_customer;

  insert into public.financial_audit_events(
    user_id,actor_user_id,entity_type,entity_id,event_type,after_data
  ) values (
    p_user_id,p_user_id,'customer',v_customer.id,'created',
    jsonb_build_object(
      'name',v_customer.name,
      'phone',v_customer.phone,
      'individual_credit_limit',v_customer.individual_credit_limit,
      'alert_threshold_percent',v_customer.alert_threshold_percent
    )
  );

  return jsonb_build_object(
    'id',v_customer.id,
    'name',v_customer.name,
    'phone',v_customer.phone,
    'email',v_customer.email,
    'individual_credit_limit',v_customer.individual_credit_limit,
    'alert_threshold_percent',v_customer.alert_threshold_percent
  );
end;
$function$;

revoke all on function public.finance_create_customer(uuid,text,text,text,numeric,numeric) from public,anon,authenticated;
grant execute on function public.finance_create_customer(uuid,text,text,text,numeric,numeric) to service_role;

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

  select * into v_existing_payment
  from public.receivable_payments
  where user_id=p_user_id and idempotency_key=p_idempotency_key
  for update;
  if found then
    if v_existing_payment.receivable_id is distinct from p_receivable_id
      or v_existing_payment.gross_amount_received is distinct from p_gross_amount_received
      or v_existing_payment.fee_withheld is distinct from p_fee_withheld
      or v_existing_payment.payment_method is distinct from p_payment_method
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
) then
    raise exception 'CUSTOMER_EMAIL_INVALID' using errcode='22023';
  end if;
  if v_phone is not null and length(v_phone) not between 8 and 15 then
    raise exception 'CUSTOMER_PHONE_INVALID' using errcode='22023';
  end if;
  if p_individual_credit_limit is not null and p_individual_credit_limit<0 then
    raise exception 'CUSTOMER_LIMIT_INVALID' using errcode='22023';
  end if;
  if p_alert_threshold_percent is not null and p_alert_threshold_percent not between 0 and 100 then
    raise exception 'CUSTOMER_ALERT_INVALID' using errcode='22023';
  end if;
  if v_phone is not null and exists (
    select 1 from public.customers
    where user_id=p_user_id and phone_normalized=v_phone and archived_at is null
  ) then
    raise exception 'CUSTOMER_PHONE_ALREADY_EXISTS' using errcode='23505';
  end if;

  insert into public.customers(
    user_id,name,phone,phone_normalized,email,individual_credit_limit,alert_threshold_percent
  ) values (
    p_user_id,v_name,nullif(btrim(coalesce(p_phone,'')),''),v_phone,
    nullif(btrim(coalesce(p_email,'')),''),p_individual_credit_limit,p_alert_threshold_percent
  )
  returning * into v_customer;

  insert into public.financial_audit_events(
    user_id,actor_user_id,entity_type,entity_id,event_type,after_data
  ) values (
    p_user_id,p_user_id,'customer',v_customer.id,'created',
    jsonb_build_object(
      'name',v_customer.name,
      'phone',v_customer.phone,
      'individual_credit_limit',v_customer.individual_credit_limit,
      'alert_threshold_percent',v_customer.alert_threshold_percent
    )
  );

  return jsonb_build_object(
    'id',v_customer.id,
    'name',v_customer.name,
    'phone',v_customer.phone,
    'email',v_customer.email,
    'individual_credit_limit',v_customer.individual_credit_limit,
    'alert_threshold_percent',v_customer.alert_threshold_percent
  );
end;
$function$;

revoke all on function public.finance_create_customer(uuid,text,text,text,numeric,numeric) from public,anon,authenticated;
grant execute on function public.finance_create_customer(uuid,text,text,text,numeric,numeric) to service_role;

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

  select * into v_existing_payment
  from public.receivable_payments
  where user_id=p_user_id and idempotency_key=p_idempotency_key
  for update;
  if found then
    if v_existing_payment.receivable_id is distinct from p_receivable_id
      or v_existing_payment.gross_amount_received is distinct from p_gross_amount_received
      or v_existing_payment.fee_withheld is distinct from p_fee_withheld
      or v_existing_payment.payment_method is distinct from p_payment_method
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
