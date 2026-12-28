# Supabase migration policy — P127

**Status:** governed policy for the P127 homologation runner.  
**Scope:** repository branch `homologacao/p127-per-experiencia-2026-12-15` and its reviewed audit branches.  
**Production:** protected; this policy does not authorize production schema changes.

## 1. One governed process, explicit environment identity

The repository uses one migration governance process with an explicit environment profile. A migration runner must never infer its target from a developer's remembered project, a cached CLI link, or an unreviewed connection string.

The active `supabase/migrations/` directory on the P127 homologation branch is **homologation-only**. Its authoritative file allowlist is `supabase/homologation-migrations.manifest.json`, whose profile and project reference must match the local Supabase configuration. The CI guard rejects missing files, extra SQL files, and version/name mismatches.

Production and homologation have different immutable migration histories. They must not be made to look identical by copying archived SQL into the active runner, changing historical version numbers, or applying the other environment's scripts. Production-only historical SQL stays in `supabase/recovered-history/production/` and is never executed by the homologation runner.

This is one controlled release process, not permission to run one environment's migration set against the other. A common forward migration can be promoted to both environments only after its preconditions and resulting schema have been reviewed for both projects. Until the production baseline and structural differences are reconciled, the production migration path remains separately gated and outside this P127 homologation runner.

## 2. Rules for every future schema change

1. Create a new migration with the pinned Supabase CLI command `supabase migration new <descriptive-name>`; do not invent timestamps or reuse a version.
2. Never edit or rename a migration already applied to a shared environment. Correct it with a new forward-only migration.
3. Commit the SQL file and its environment manifest update together.
4. Keep production-only recovery SQL outside `supabase/migrations/`.
5. Review DDL, grants, RLS policies, functions, triggers, views, and rollback/recovery implications before approval.
6. Require a fresh local installation test and application test suite to pass before considering the change for homologation.
7. Remote migration deployment is a separate operator action. First inspect a target-specific dry run and migration history; only an explicit approval for that exact target authorizes the remote push.
8. No CI workflow in this repository may run `supabase db push --remote`, `supabase db reset --remote`, or connect to a hosted database as part of a build or test.

## 3. Required CI gates

The homologation runner must pass all of these checks:

- Exact SQL filename/version/name match against the homologation manifest.
- Full disposable Supabase local stack startup, without a linked project or hosted credentials.
- `supabase db reset --local --no-seed`, which rebuilds the local database and applies the complete active migration directory from an empty state.
- Exact equality between the applied local migration ledger and the manifest version list.
- Critical application tables exist and all tables in the exposed `public` schema have RLS enabled.
- A fresh install does not automatically create an `owner` membership or an `initial_owner_provisioned` audit event. Owner setup is a separately authorized administrative operation.
- Complete application tests, including existing RLS and financial RPC checks.

Any failure blocks the CI run. A passing local reset is evidence of reproducibility for this runner; it is not evidence that production has been reconciled or that a hosted migration is authorized.

## 4. Environment boundary

The clean-install CI job has read-only repository permissions, uses a disposable local Docker stack, explicitly runs only local CLI commands, and is not given Supabase access tokens or database URLs. It must fail closed if a linked project state is present. It is not permitted to call a hosted Supabase project.

Production remains unchanged unless a separately scoped production action is explicitly approved. Homologation changes also require their own target-specific approval before any remote database write.
