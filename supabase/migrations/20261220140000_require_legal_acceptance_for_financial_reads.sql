create or replace function private.has_current_legal_acceptance()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.initial_legal_acceptances la
    where la.user_id = (select auth.uid())
      and la.terms_version = '2026-12-13'
      and la.privacy_version = '2026-12-13'
  );
$function$;
revoke all on function private.has_current_legal_acceptance() from public, anon, authenticated;
grant execute on function private.has_current_legal_acceptance() to authenticated;


drop policy if exists "Legal acceptance required to read card_machines" on public.card_machines;
create policy "Legal acceptance required to read card_machines"
  on public.card_machines
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read collection_events" on public.collection_events;
create policy "Legal acceptance required to read collection_events"
  on public.collection_events
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read collection_message_templates" on public.collection_message_templates;
create policy "Legal acceptance required to read collection_message_templates"
  on public.collection_message_templates
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read collection_schedules" on public.collection_schedules;
create policy "Legal acceptance required to read collection_schedules"
  on public.collection_schedules
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read customers" on public.customers;
create policy "Legal acceptance required to read customers"
  on public.customers
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read evidence_files" on public.evidence_files;
create policy "Legal acceptance required to read evidence_files"
  on public.evidence_files
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read expense_payment_reversals" on public.expense_payment_reversals;
create policy "Legal acceptance required to read expense_payment_reversals"
  on public.expense_payment_reversals
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read expense_payments" on public.expense_payments;
create policy "Legal acceptance required to read expense_payments"
  on public.expense_payments
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read expense_recurrences" on public.expense_recurrences;
create policy "Legal acceptance required to read expense_recurrences"
  on public.expense_recurrences
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read expenses" on public.expenses;
create policy "Legal acceptance required to read expenses"
  on public.expenses
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read fiado_limit_exceptions" on public.fiado_limit_exceptions;
create policy "Legal acceptance required to read fiado_limit_exceptions"
  on public.fiado_limit_exceptions
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read financial_audit_events" on public.financial_audit_events;
create policy "Legal acceptance required to read financial_audit_events"
  on public.financial_audit_events
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read financial_record_entries" on public.financial_record_entries;
create policy "Legal acceptance required to read financial_record_entries"
  on public.financial_record_entries
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read financial_records" on public.financial_records;
create policy "Legal acceptance required to read financial_records"
  on public.financial_records
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read legacy_financial_snapshots" on public.legacy_financial_snapshots;
create policy "Legal acceptance required to read legacy_financial_snapshots"
  on public.legacy_financial_snapshots
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read legacy_record_mappings" on public.legacy_record_mappings;
create policy "Legal acceptance required to read legacy_record_mappings"
  on public.legacy_record_mappings
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read payment_machines" on public.payment_machines;
create policy "Legal acceptance required to read payment_machines"
  on public.payment_machines
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read payment_promises" on public.payment_promises;
create policy "Legal acceptance required to read payment_promises"
  on public.payment_promises
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read per_actions" on public.per_actions;
create policy "Legal acceptance required to read per_actions"
  on public.per_actions
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read per_occurrence_results" on public.per_occurrence_results;
create policy "Legal acceptance required to read per_occurrence_results"
  on public.per_occurrence_results
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read per_occurrences" on public.per_occurrences;
create policy "Legal acceptance required to read per_occurrences"
  on public.per_occurrences
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read per_user_settings" on public.per_user_settings;
create policy "Legal acceptance required to read per_user_settings"
  on public.per_user_settings
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read receivable_adjustments" on public.receivable_adjustments;
create policy "Legal acceptance required to read receivable_adjustments"
  on public.receivable_adjustments
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read receivable_payment_reversals" on public.receivable_payment_reversals;
create policy "Legal acceptance required to read receivable_payment_reversals"
  on public.receivable_payment_reversals
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read receivable_payments" on public.receivable_payments;
create policy "Legal acceptance required to read receivable_payments"
  on public.receivable_payments
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read receivables" on public.receivables;
create policy "Legal acceptance required to read receivables"
  on public.receivables
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


drop policy if exists "Legal acceptance required to read sales" on public.sales;
create policy "Legal acceptance required to read sales"
  on public.sales
  as restrictive
  for select
  to authenticated
  using ((select private.has_current_legal_acceptance()));


comment on function private.has_current_legal_acceptance() is
  'True only after the authenticated user has acknowledged the currently active Terms and Privacy Notice. Used as a restrictive SELECT gate while preserving read access after trial expiry.';
