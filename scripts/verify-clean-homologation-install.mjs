import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    const stderr = error.stderr?.toString?.().trim();
    throw new Error(`Command failed: ${command} ${args.join(' ')}\n${stderr || error.message}`);
  }
}

const manifest = JSON.parse(readFileSync(new URL('../supabase/homologation-migrations.manifest.json', import.meta.url), 'utf8'));
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
const configProjectId = /^project_id\s*=\s*"([^"]+)"/m.exec(config)?.[1];

if (manifest.profile !== 'homologation') throw new Error('Refusing to validate a non-homologation manifest.');
if (!manifest.projectRef || configProjectId !== manifest.projectRef) {
  throw new Error('Homologation manifest and local Supabase project_id do not match.');
}
if (existsSync(new URL('../supabase/.temp/project-ref', import.meta.url))) {
  throw new Error('Linked Supabase project state exists. This clean-install test must remain unlinked and local.');
}

const dbContainers = run('docker', ['ps', '--format', '{{.Names}}'])
  .split(/\r?\n/)
  .filter((name) => /^supabase_db_/.test(name));

if (dbContainers.length !== 1) {
  throw new Error(`Expected exactly one disposable Supabase local database container; found ${dbContainers.length}: ${dbContainers.join(', ') || '(none)'}`);
}
const dbContainer = dbContainers[0];

function query(sql) {
  return run('docker', [
    'exec', dbContainer,
    'psql', '-X', '-v', 'ON_ERROR_STOP=1',
    '-U', 'postgres', '-d', 'postgres',
    '-A', '-t', '-c', sql,
  ]);
}

const expectedVersions = manifest.migrations.map((entry) => String(entry.version)).sort();
const appliedVersions = query(
  'select version::text from supabase_migrations.schema_migrations order by version::text'
).split(/\r?\n/).filter(Boolean).sort();

const missing = expectedVersions.filter((version) => !appliedVersions.includes(version));
const unexpected = appliedVersions.filter((version) => !expectedVersions.includes(version));
if (missing.length || unexpected.length || expectedVersions.length !== appliedVersions.length) {
  throw new Error([
    'Fresh local database migration ledger does not exactly match the homologation allowlist.',
    missing.length ? `Missing: ${missing.join(', ')}` : '',
    unexpected.length ? `Unexpected: ${unexpected.join(', ')}` : '',
    `Expected ${expectedVersions.length} applied versions; found ${appliedVersions.length}.`,
  ].filter(Boolean).join('\n'));
}

const checks = JSON.parse(query(`
  select json_build_object(
    'missing_tables', (
      select coalesce(json_agg(required.name order by required.name), '[]'::json)
      from unnest(array[
        'admin_memberships',
        'admin_audit_logs',
        'billing_accounts',
        'subscriptions',
        'payments',
        'contract_acceptances',
        'customers',
        'receivables',
        'per_user_settings',
        'per_actions',
        'bank_statement_imports',
        'bank_statement_lines',
        'card_machine_contract_rates',
        'card_statement_imports',
        'card_statement_operations',
        'webhook_events'
      ]) as required(name)
      where to_regclass('public.' || required.name) is null
    ),
    'webhook_events_processing_lease_column', exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'webhook_events'
        and column_name = 'processing_started_at'
        and data_type = 'timestamp with time zone'
    ),
    'webhook_events_client_deny_policy', exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'webhook_events'
        and policyname = 'deny client access to webhook events'
        and permissive = 'PERMISSIVE'
        and roles @> ARRAY['anon', 'authenticated']::name[]
        and cmd = 'ALL'
        and qual = 'false'
        and with_check = 'false'
    ),
    'public_tables_without_rls', (
      select count(*)
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind = 'r'
        and not c.relrowsecurity
    ),
    'owner_memberships', (
      select count(*) from public.admin_memberships where role = 'owner'
    ),
    'initial_owner_provision_events', (
      select count(*) from public.admin_audit_logs where action = 'initial_owner_provisioned'
    ),
    'production_owner_migration_applied', exists (
      select 1 from supabase_migrations.schema_migrations
      where version::text = '20261124141421'
    )
  )::text;
`));

const problems = [];
if (checks.missing_tables.length) problems.push(`Missing required application tables: ${checks.missing_tables.join(', ')}`);
if (!checks.webhook_events_processing_lease_column) {
  problems.push('webhook_events.processing_started_at is missing or has the wrong type.');
}
if (!checks.webhook_events_client_deny_policy) {
  problems.push('webhook_events is missing the restrictive anon/authenticated deny policy.');
}
if (Number(checks.public_tables_without_rls) !== 0) problems.push(`Public tables without RLS: ${checks.public_tables_without_rls}`);
if (Number(checks.owner_memberships) !== 0) problems.push(`Unexpected owner memberships in an empty install: ${checks.owner_memberships}`);
if (Number(checks.initial_owner_provision_events) !== 0) problems.push(`Unexpected owner-provision audit events in an empty install: ${checks.initial_owner_provision_events}`);
if (checks.production_owner_migration_applied) problems.push('Production-only owner provisioning migration was applied to the homologation install.');

if (problems.length) throw new Error(problems.join('\n'));

console.log(`CLEAN HOMOLOGATION INSTALL PASSED: ${appliedVersions.length} of ${expectedVersions.length} allowlisted migrations applied in order to the disposable local Supabase stack.`);
console.log('Schema assertions passed: core modules exist, all public tables have RLS, and no owner was auto-provisioned.');
console.log(`Validated local DB container: ${dbContainer}`);
console.log('No hosted Supabase project was linked or contacted by this verifier.');
