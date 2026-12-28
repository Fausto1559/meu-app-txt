# Recovered Supabase migration history (archive only)

Inspection/recovery date: 2026-11-24.

These six SQL files were restored from the authoritative `supabase_migrations.schema_migrations.statements` rows in the database where each version was originally applied. They preserve environment-specific historical SQL that was not present in the repository's Git history.

## Contents

- `production/`: versions `20261118101033` and `20261118101616`, recovered from project `genbxhvhmrgyflptnrpi`.
- `homologation/`: versions `20261118172905`, `20261118173002`, `20261123150254`, and `20261123150310`, recovered from project `eerqeimqzkgdpvutjfhm`.

The database migration records returned `rollback = NULL` for these six versions.

## Important — do not execute from this directory

This is a source archive, not an active Supabase migration directory. Keep these files outside `supabase/migrations/`.

Production and homologation have different migration version histories. If both sets were placed into one active migration directory, each database could consider the other environment's historical versions pending. Some archived SQL uses non-idempotent `CREATE TABLE` statements and could fail or conflict with the later schema.

Before any future migration push:
1. Compare each target database's recorded versions to the active migration set.
2. Use an explicitly environment-specific migration strategy or a reviewed baseline/schema reconciliation.
3. Do not apply the other environment's archived SQL merely to make version numbers match.

No SQL from these archive files was executed as part of this recovery step.

## Source integrity verification — 2026-11-24
All six archived files were compared byte-for-byte against `array_to_string(statements, '')` read from their source database's `supabase_migrations.schema_migrations` row. All six comparisons returned exact matches, with identical byte lengths.


## Environment-specific migration runner — 2026-12-06

The P1.27 branch's active `supabase/migrations/` directory is reserved for the homologation project. The four original homologation bootstrap migrations remain preserved in this archive and are restored byte-for-byte to the active runner so its file set matches all 21 versions recorded by project `eerqeimqzkgdpvutjfhm`.

Six production-only migrations that had been mixed into the active runner are moved here without changing their SQL:
- `20261124135947_explicitly_deny_client_access_to_legacy_transactions_and_webhook_events.sql`
- `20261124141322_align_production_admin_and_server_managed_billing_schema.sql`
- `20261124141335_bridge_legacy_billing_columns_for_recovery_api.sql`
- `20261124141351_remove_conflicting_billing_read_policies_and_index_foreign_keys.sql`
- `20261124141421_provision_confirmed_primary_owner_membership.sql`
- `20261124141736_prevent_multiple_open_subscriptions_per_user.sql`

A CI allowlist now verifies the active homologation filenames and version/name mapping. This check inspects repository files only; it never executes SQL or connects to a database. Do not use this branch's active migration directory for production. Production has a distinct migration stream and must use a separately reviewed release path. No database migration was executed during this Git cleanup.


## Remaining production migration sources recovered — 2026-12-06

The four production-specific migration rows below were also recovered verbatim from the production project's `supabase_migrations.schema_migrations.statements` registry and stored in this archive:
- `20261124191348_add_nonpartial_payments_upsert_unique_index.sql`
- `20261124191401_add_atomic_asaas_payment_event.sql`
- `20261124191403_add_atomic_asaas_subscription_event.sql`
- `20261124191406_add_webhook_processing_lease.sql`

Their SQL is semantically equivalent to the homologation counterparts but has different migration timestamps/source lengths. They remain in this production archive and are not added to the active P1.27 homologation runner.

## Production owner provision migration — 2026-12-28 evidence record

The original SQL for production version `20261124141421` was re-read from the authoritative production `supabase_migrations.schema_migrations.statements` row using a read-only query. The database calculated SHA-256 over the exact UTF-8 statement bytes.

- Source project: `genbxhvhmrgyflptnrpi`
- Exact source length: `918` bytes
- SHA-256: `1801d072dab09540cf0c92228295fa0b1bd877a1c497871dec8a47a45b24493d`
- Evidence record: `production/20261124141421_provision_confirmed_primary_owner_membership.evidence.md`
- Full SQL copy: retained separately in the private evidence package; intentionally not committed to this public repository because its historical account-selection predicate is sensitive.
- Classification: archival evidence only; never execute from this archive.

Read-only cross-checks confirmed the owner membership and corresponding successful audit event in production. Homologation has its own bootstrap path and does not record this production migration version. No database writes or deployments were performed.

