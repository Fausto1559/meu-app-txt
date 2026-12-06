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
