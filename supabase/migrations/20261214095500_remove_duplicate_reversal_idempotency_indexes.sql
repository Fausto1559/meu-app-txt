-- Remove only the two redundant alias indexes created by the financial operations migration.
-- Keep the original unique indexes that enforce per-user idempotency.
begin;

drop index if exists public.expense_payment_reversals_user_idempotency_uidx;
drop index if exists public.receivable_payment_reversals_user_idempotency_uidx;

commit;
