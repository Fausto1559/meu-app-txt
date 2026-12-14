-- Cover child-side foreign keys used by the financial recovery and collection flows.
-- Only missing left-prefix indexes are added; existing indexes are preserved.
begin;

create index if not exists idx_collection_events_fk_1 on public.collection_events (collection_schedule_id, user_id, customer_id, receivable_id);
create index if not exists idx_collection_events_fk_2 on public.collection_events (customer_id, user_id);
create index if not exists idx_collection_events_fk_3 on public.collection_events (receivable_id, user_id, customer_id);
create index if not exists idx_collection_message_templates_fk_1 on public.collection_message_templates (user_id);
create index if not exists idx_collection_schedules_fk_1 on public.collection_schedules (customer_id, user_id);
create index if not exists idx_collection_schedules_fk_2 on public.collection_schedules (message_template_id, user_id);
create index if not exists idx_collection_schedules_fk_3 on public.collection_schedules (receivable_id, user_id, customer_id);
create index if not exists idx_expense_payment_reversals_fk_1 on public.expense_payment_reversals (expense_payment_id, user_id);
create index if not exists idx_expense_payments_fk_1 on public.expense_payments (evidence_file_id, user_id);
create index if not exists idx_expense_payments_fk_2 on public.expense_payments (expense_id, user_id);
create index if not exists idx_expense_recurrences_fk_1 on public.expense_recurrences (user_id);
create index if not exists idx_expenses_fk_1 on public.expenses (evidence_file_id, user_id);
create index if not exists idx_expenses_fk_2 on public.expenses (recurrence_id, user_id);
create index if not exists idx_fiado_limit_exceptions_fk_1 on public.fiado_limit_exceptions (customer_id, user_id);
create index if not exists idx_fiado_limit_exceptions_fk_2 on public.fiado_limit_exceptions (sale_id, user_id, customer_id);
create index if not exists idx_financial_audit_events_fk_1 on public.financial_audit_events (actor_user_id);
create index if not exists idx_payment_promises_fk_1 on public.payment_promises (customer_id, user_id);
create index if not exists idx_payment_promises_fk_2 on public.payment_promises (receivable_id, user_id, customer_id);
create index if not exists idx_per_actions_fk_1 on public.per_actions (occurrence_id, user_id);
create index if not exists idx_per_occurrence_results_fk_1 on public.per_occurrence_results (action_id, user_id, occurrence_id);
create index if not exists idx_per_occurrence_results_fk_2 on public.per_occurrence_results (evidence_file_id, user_id);
create index if not exists idx_per_occurrence_results_fk_3 on public.per_occurrence_results (occurrence_id, user_id);
create index if not exists idx_receivable_adjustments_fk_1 on public.receivable_adjustments (approved_by);
create index if not exists idx_receivable_adjustments_fk_2 on public.receivable_adjustments (receivable_id, user_id);
create index if not exists idx_receivable_payment_reversals_fk_1 on public.receivable_payment_reversals (payment_id, user_id);
create index if not exists idx_receivable_payments_fk_1 on public.receivable_payments (evidence_file_id, user_id);
create index if not exists idx_receivable_payments_fk_2 on public.receivable_payments (receivable_id, user_id);
create index if not exists idx_receivables_fk_1 on public.receivables (customer_id, user_id);
create index if not exists idx_receivables_fk_2 on public.receivables (machine_id, user_id);
create index if not exists idx_receivables_fk_3 on public.receivables (replaces_receivable_id, user_id, customer_id);
create index if not exists idx_receivables_fk_4 on public.receivables (sale_id, user_id, customer_id);
create index if not exists idx_sales_fk_1 on public.sales (customer_id, user_id);

commit;
