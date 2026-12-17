# Supabase migration reconciliation — P1.27

Inspection date: 2026-12-06.

## Verified remote registries

- Homologation project `eerqeimqzkgdpvutjfhm`: 21 recorded migration versions.
- Production project `genbxhvhmrgyflptnrpi`: 12 recorded migration versions.
- The migration streams are different and must not be mixed.

## Homologation branch layout

The active `supabase/migrations/` directory on branch `homologacao/relatorio-contratacoes-2026-12-01-p127` is limited to the exact 21 version/name pairs read from the homologation project's migration registry on 2026-12-06.

The four original homologation bootstrap sources were recovered byte-for-byte from `supabase/recovered-history/homologation/` into the active directory:
- `20261118172905_create_financial_tables_with_user_rls.sql`
- `20261118173002_restrict_financial_tables_to_authenticated.sql`
- `20261123150254_create_admin_authorization_tables.sql`
- `20261123150310_restrict_admin_audit_log_mutations.sql`

Six files that were production-only were removed from the active homologation runner and preserved in `supabase/recovered-history/production/`:
- `20261124135947_explicitly_deny_client_access_to_legacy_transactions_and_webhook_events.sql`
- `20261124141322_align_production_admin_and_server_managed_billing_schema.sql`
- `20261124141335_bridge_legacy_billing_columns_for_recovery_api.sql`
- `20261124141351_remove_conflicting_billing_read_policies_and_index_foreign_keys.sql`
- `20261124141421_provision_confirmed_primary_owner_membership.sql`
- `20261124141736_prevent_multiple_open_subscriptions_per_user.sql`

The active set is guarded by `npm run check:homologation-migrations` and its CI step. That guard checks repository file names, version/name consistency, and the reviewed 21-entry allowlist. It does not connect to Supabase or execute SQL.

## Production boundary

Production migration history is separately recorded in project `genbxhvhmrgyflptnrpi`. Do not point production to the P1.27 homologation runner. Production schema, traffic, DNS, Vercel aliases, environment variables, secrets, billing records, and credentials were not modified by this repository cleanup.

## Operational rule

No blanket `supabase db push` should be run against either existing project. The active P1.27 migration runner is homologation-only. Production needs its own environment-specific manifest and a reviewed production release path.

No SQL was run and no migration was applied during this repository cleanup. The changes in this commit are Git-only.


## Production history source preservation — 2026-12-06

The four remaining production registry versions were recovered from project `genbxhvhmrgyflptnrpi` and added verbatim to `supabase/recovered-history/production/`:
- `20261124191348_add_nonpartial_payments_upsert_unique_index.sql`
- `20261124191401_add_atomic_asaas_payment_event.sql`
- `20261124191403_add_atomic_asaas_subscription_event.sql`
- `20261124191406_add_webhook_processing_lease.sql`

Whitespace-normalized SQL was independently compared with the homologation counterparts; each is equivalent, but production source is retained under its own original version/name. These archive files are not runnable by the P1.27 homologation migration runner.

A production archive manifest is stored at `supabase/production-migrations.manifest.json`. It documents the 12 production registry entries and points to archived source paths. It is archival metadata only; no production deployment or migration runner is configured from this branch.


## Homologation reconciliation update — 2026-12-09

The Supabase Homologation project registry contains 22 recorded migration versions: the 21-version baseline from 2026-12-06 plus `20261209185050_preserve_paid_access_after_asaas_subscription_cancel`.

The original SQL source is now represented in the active homologation migration directory using the exact remote version/name pair. A read-only query confirmed the remote function definition and ACL: `anon` and `authenticated` cannot execute it; `service_role` can. The function is `SECURITY DEFINER`, owned by `postgres`, with `search_path=public`.

The manifest date and filename/version allowlist were reconciled against the Homologation registry on 2026-12-09. The CI check remains a repository-only guard and does not connect to Supabase or apply migrations.

Production remains a separate history and was not modified. No blanket `supabase db push` was used. Earlier paragraphs are retained as historical evidence and describe the earlier 2026-12-06 state.


## Homologation reconciliation update — 2026-12-12

A new read-only inspection of Supabase Homologation project `eerqeimqzkgdpvutjfhm` confirmed 24 remote migration version/name pairs. Two source files were absent from the P127 active migration directory and the 22-entry manifest:

- `20261210143832_create_per_user_settings_with_rls`
- `20261211221636_revoke_excess_per_user_settings_privileges`

Their SQL statements were recovered from the corresponding records in `supabase_migrations.schema_migrations` and restored to the active homologation directory with the same version/name pairs. The manifest was updated to 24 entries and its verification date set to 2026-12-12.

A three-way comparison was performed against (1) the remote Supabase migration registry, (2) the branch's active `supabase/migrations/` directory, and (3) `supabase/homologation-migrations.manifest.json`. Result: 24 remote entries, 24 directory files, 24 manifest entries, with zero missing, unexpected, or version/name mismatches. The same validation rules as `check-homologation-migrations.mjs` were evaluated against the GitHub directory and manifest. The npm script itself was not run in a local checkout during this review.

Git-only commits on the homologation branch:
- Restore migration `20261210143832`: `d2821c07210860b1b90f25fba33b402a4e7bbc0f`
- Restore migration `20261211221636`: `e5affc70a80aeba6e2b9bbc69fc81e0aa82991d9`
- Update the homologation manifest: `016d74331e212a8bf9259067901726ddb652468c`

No migration was applied, no Supabase schema or data was changed, and no production project was accessed for modification. Production remains governed by its separate migration history and must not use this homologation runner.


## Reconciliação live — 17/12/2026

Consultas read-only aos dois projetos Supabase confirmaram:

- Homologação `eerqeimqzkgdpvutjfhm`: ACTIVE_HEALTHY, PostgreSQL 17.11, 40 migrações.
- Produção `genbxhvhmrgyflptnrpi`: ACTIVE_HEALTHY, PostgreSQL 17.6, 18 migrações.

### Homologação

O diretório ativo contém 40 arquivos SQL e o manifesto contém 40 entradas. As três migrações de 16/12 estavam com prefixos de versão diferentes do registro remoto. Os nomes foram alinhados às versões reais:
- `20261216181449_unify_financial_record_snapshot_and_ledger.sql`
- `20261216181828_fix_financial_record_history_rls_and_null_demo.sql`
- `20261216184050_harden_financial_record_sync_boundary.sql`

Cada arquivo foi comparado ao array `statements` da linha remota correspondente, após normalização de whitespace; os três resultados foram `same_sql=true`. Nenhum SQL foi alterado.

### Produção

O registro remoto tem 18 versões. O manifesto histórico anterior tinha 12. As seis entradas P127 adicionais foram acrescentadas ao inventário, apontando para os arquivos equivalentes já presentes no runner de homologação. Cada SQL foi comparado ao `statements` remoto de produção após normalização de whitespace; os seis resultados foram `same_sql=true`. O manifesto é apenas documental, não executável.

### Limites de segurança

- O workflow de homologação nº 1047 executou com sucesso, incluindo validação da proposta de schema em PostgreSQL descartável, verificação do conjunto de migrações, TypeScript, testes e build.
- Nenhuma migration foi aplicada e nenhuma escrita foi executada nos bancos.
- Nenhuma alteração em produção, variáveis, segredos, DNS, aliases ou cobrança.
- A tabela de rate limit em produção está com RLS ativo, sem privilégios de SELECT para anon/authenticated e com SELECT para service_role; o aviso do advisor é informativo para essa tabela fechada.
- Não usar `supabase db push` indiscriminadamente. Os históricos dos dois projetos são independentes.
