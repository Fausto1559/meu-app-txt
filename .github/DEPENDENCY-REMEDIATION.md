# Dependency remediation — homologation

Scope: `integracao/hibrida-hibp-supabase-free-2026-12-06` only.

The workflow `npm-remediate-homologacao.yml` applies npm's non-forced security fixes, then runs the test suite and production build. It commits package metadata only when both validation steps pass. Major-version upgrades are intentionally excluded from the automatic pass and require separate compatibility review.
