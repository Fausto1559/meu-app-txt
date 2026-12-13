-- Restringe as views calculadas a leitura para o usuário autenticado.
-- O backend service_role mantém acesso para consultas transacionais.
begin;
revoke all on public.receivable_balances, public.fiado_global_exposure, public.fiado_customer_exposure from anon, authenticated, service_role;
grant select on public.receivable_balances, public.fiado_global_exposure, public.fiado_customer_exposure to authenticated, service_role;
commit;
