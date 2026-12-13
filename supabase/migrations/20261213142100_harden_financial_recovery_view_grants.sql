-- Views calculadas expõem somente leitura ao usuário autenticado; sem DML em views.
revoke all on public.receivable_balances, public.fiado_global_exposure, public.fiado_customer_exposure from anon, authenticated;
grant select on public.receivable_balances, public.fiado_global_exposure, public.fiado_customer_exposure to authenticated;
grant select, insert, update, delete on public.receivable_balances, public.fiado_global_exposure, public.fiado_customer_exposure to service_role;

