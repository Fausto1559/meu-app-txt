-- The PER settings API needs only row-scoped SELECT, INSERT and UPDATE.
-- TRUNCATE bypasses row-level security; users must not be able to truncate
-- the entire settings table or create triggers/referencing constraints.
revoke all on table public.per_user_settings from public, anon, authenticated;
grant select, insert, update on table public.per_user_settings to authenticated;

comment on table public.per_user_settings is
  'P.E.R. assumptions are private per account; authenticated clients may select, insert and update only their own row under RLS.';
