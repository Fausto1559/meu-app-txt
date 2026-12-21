# Infrastructure final release gate — P127
Date: 2026-12-20
Branch: `homologacao/p127-per-experiencia-2026-12-15`
Evidence baseline: commit `d0e66602498331bd502e6c17f3f0fa8e8891ef72`

## 1. Confirmed engineering results

- GitHub Actions run 1219 (`50675774393`) completed with `success`: schema check on disposable PostgreSQL 17, migration-set check, TypeScript, full tests, Playwright, direct HTTP health invocation, Vite build, and Cloudflare Workers dry-run.
- Vercel Preview deployment `dpl_Br9xxS9jcc1ExvSUt7iGgoBHNyDG` is `READY` for this commit and has the `sandbox-hook.copilotofinanc.app.br` alias.
- Supabase homologation project `eerqeimqzkgdpvutjfhm` is `ACTIVE_HEALTHY`, database region `sa-east-1`.
- Supabase Edge Function `copiloto-api` is `ACTIVE`. A direct health request with `x-region: sa-east-1` returned HTTP 200 and the Supabase Edge log recorded effective region `sa-east-1`.
- The HIBP password-policy endpoint has automated unit/API coverage, but the shipped sign-in surface is passwordless (email OTP/magic link and Google OAuth). The password policy is not a password-login feature until a password flow is actually introduced.
- The Vercel Preview build gate authenticated to the homologation Supabase project, confirmed an active owner membership, authenticated to Asaas Sandbox, and verified the registered Sandbox webhook's enabled state and required event set. This is Sandbox configuration verification; it is not a real payment or end-to-end event-processing test.

## 1A. Latest CI and Preview evidence (2026-12-21)

- Commit `62ec7285e5b5793bcb86677c607e224e79b2ea26` adds opt-in Supabase Edge transport and six unit tests for URL/routing behavior.
- GitHub Actions run 1221 (`50677263480`) completed with `success`, including typecheck, full test suite, Playwright, regional Edge health invocation, Vite build, and Cloudflare dry-run.
- Vercel Preview deployment `dpl_Fm8UZ5YhWAi2qe5n8k9bgXLBFTJr` is `READY` and carries alias `sandbox-hook.copilotofinanc.app.br`.
- CI 1221 did not set `VITE_API_BACKEND=supabase-edge`; the new transport remains opt-in.

## 1A. Latest homologation evidence (2026-12-21)

- CI 1223 (`50768146349`) completed with `success` for commit `ae5f1acdb2f6ae7503bdf65951324759a9854228`, including TypeScript, full tests, Playwright, São Paulo Edge health invocation, build, and Cloudflare dry-run.
- Preview deployment `dpl_GV67bV3MKxsfvh72sQkbmi2nLcqu` is `READY` and retains the isolated `sandbox-hook.copilotofinanc.app.br` alias.
- Browser API transport supplies the public Supabase `apikey` and preserves the user's bearer JWT. `VITE_API_BACKEND` remains unset/defaulted to Vercel; Edge traffic is not activated.
- Vercel Preview environment for the P127 branch contains Asaas Sandbox variables and Supabase project settings, stored with sensitive values encrypted. These values have not been transferred to Supabase Edge.
- Supabase Edge `copiloto-api` remains version 2. The direct `__health` probe proves HTTP availability and regional execution in `sa-east-1`; it does not prove Asaas secrets or business routes are configured end to end.
- Firebase plugin directory reports installed/enabled, matching the user's desktop confirmation. The permission lookup in this session still reports not installed, and no Firebase project tools are exposed. No Firebase project, billing plan, or Hosting deployment has been verified.

## 1B. Firebase Hosting and gateway verification (2026-12-21)

- CI 1224 (`50770373638`) completed with `success` on commit `f026efbe023db9391e234c97ea962716af9f76f5`. The new `check:firebase-hosting-only` guard passed and confirms the separate config contains only Hosting, publishes `dist`, and has no Firestore/Functions declarations. Full tests, Playwright, Edge health, build and Cloudflare dry-run also passed.
- Vercel Preview deployment `dpl_FratvjoBvxQgVAb2wSkhb2HVBk4f` is `READY`, still on the P127 branch and retains the `sandbox-hook` Preview alias.
- The Firebase CLI target in `.firebaserc` is `meu-app-txt`. This config string is not proof that the connected Google account owns that project or that its plan is Spark. The plugin directory reports Firebase installed/enabled and the user confirmed the desktop connection, but no Firebase project actions are exposed in this session.
- Supabase Edge Function `copiloto-api` remains version 2. Its direct `__health` probe confirms HTTP 200 and execution in `sa-east-1`, but the probe does not prove Asaas secrets or business-route end-to-end readiness.
- Supabase injects its own platform environment (`SUPABASE_URL` and supported key maps) into Edge Functions. The three custom Asaas variables remain separate secrets and must not be committed or logged.
- A new CI step `check:supabase-edge-routes` is being added to probe all 12 gateway paths without credentials, verify fail-closed responses and the retired legacy endpoint, and test São Paulo CORS preflight. This is route/auth-guard verification, not authenticated financial-transaction verification.
## 1C. Supabase Edge source-of-truth and route dispatch fix (2026-12-21)

- Edge Function `copiloto-api` was deployed to homologation as version 3.
- Version 3 fixes the route dispatch that returned HTTP 404: the handler is selected by exact path or matching route suffix, accommodating the full public Supabase function pathname recorded in Edge logs.
- The exact deployed `index.ts` and `import_map.json` are now stored under `supabase/functions/copiloto-api/`; `supabase/config.toml` explicitly sets `verify_jwt = false` because each business handler validates its own user/admin JWT or Asaas webhook token.
- A static CI gate validates all 12 route keys, the immutable handler import revision, import map, CORS/region headers and absence of hardcoded Asaas secrets.
- CI 1228 tested the pre-version-3 source and exposed the 404. CI 1229 is required to prove version-3 route guard responses and CORS; no end-to-end route approval is claimed until it passes.
## 2. Critical architecture distinction

The Supabase Edge health test does **not** prove that normal application API traffic uses Supabase Edge.

The current frontend now routes its API requests through `src/utils/apiTransport.ts` (`apiFetch`) from the application, administrative panels, finance recovery, radar and password-policy helper. It has an explicit opt-in switch: `VITE_API_BACKEND=supabase-edge`. Without that exact setting, `apiFetch` keeps the same-origin Vercel `/api/*` path. The production and current Preview defaults were not switched.

The current frontend API paths include:
- `/api/admin/me`
- `/api/billing/status`
- `/api/billing/checkout`
- `/api/admin/webhook-events`
- `/api/admin/billing-reconciliation`
- `/api/admin/asaas-readonly-audit`
- `/api/admin/billing-health`
- `/api/admin/saas-reports`
- `/api/admin/audit-logs`
- `/api/webhook`
- `/api/webhooks`

The relevant calls are in `src/App.tsx`, `src/components/WebhookSaasPanel.tsx`, `src/components/FiadoRecoveryPanel.tsx`, `src/components/FinancialRadarPanel.tsx`, and `src/components/AdministrativeReportsCenter.tsx`.

The `copiloto-api` Edge Function is independently callable. The new transport helper can route browser API calls to `/functions/v1/copiloto-api` when the opt-in flag is enabled, but that flag is not set in the current Preview. Therefore, live browser/API traffic still uses Vercel (deployment region `iad1`, US East). The separate Supabase health probe was pinned to São Paulo and returned HTTP 200 with the effective edge region `sa-east-1`.

The transport helper includes tests for default Vercel routing, Supabase URL mapping, static URL preservation, fail-closed configuration validation, the São Paulo Asaas webhook callback URL, and construction of the browser-safe Supabase `apikey` plus the user's separate Authorization JWT. CI 1221 passed these tests plus the full existing suite and Playwright. This proves URL construction and existing flows on the Vercel default; it does not prove authenticated end-to-end business calls through the Edge gateway.

The Edge Function currently imports API handlers from immutable commit `c2a0759`. A GitHub compare from that commit to `62ec7285e5b5793bcb86677c607e224e79b2ea26` shows no changed files under `api/`, so the handler source files are unchanged across that range. This should be rechecked whenever API handlers change.

The Edge gateway also reads `ASAAS_ENVIRONMENT`, `ASAAS_API_KEY`, and `ASAAS_WEBHOOK_TOKEN` from its own Supabase Function environment. These values are present in the Vercel Preview environment, but their presence there does not configure the Supabase Function. Do not claim that Asaas billing/webhook routes are ready on Supabase Edge until those secrets are securely installed there and all 12 routes are tested end to end.

## 3. Hosting decision — current providers

### Vercel Hobby

The connected Vercel team is on the Hobby plan. Vercel's current terms limit Hobby to personal or non-commercial use. The same terms state that Your Content on Hobby may be used to train AI/ML models and shared with third parties for product development, including model training.

Official terms:
- https://vercel.com/legal/terms (sections 3 and 4)

This is not an acceptable final production plan for a paid financial SaaS. Keep existing Preview/Production state unchanged until a compliant replacement has passed its own tests.

### Cloudflare Workers Free

Official current limits include 100,000 requests/day, 10 ms CPU per request, 128 MB memory, and 50 subrequests per request:
- https://developers.cloudflare.com/workers/platform/limits/

Cloudflare now lists Brazil as a supported Regional Services region. However, Regional Services is an Enterprise add-on; Brazil is not available as a Customer Metadata Boundary. That means a Brazil-only processing commitment cannot be asserted from the free Workers plan or the current dry-run POC:
- https://developers.cloudflare.com/data-localization/region-support/
- https://developers.cloudflare.com/data-localization/regional-services/

The repository's Cloudflare Worker remains a compatibility POC. It has not been deployed, provisioned with secrets, or tested against real Preview traffic.

### Firebase Hosting Spark

Firebase Spark can be used in production within its no-cost quotas. Hosting currently includes up to 10 GB storage and 10 GB/month data transfer; exceeding the no-cost transfer quota disables the site until the next month on Spark. Cloud Functions are not included on Spark.

Official documentation:
- https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- https://firebase.google.com/docs/hosting/usage-quotas-pricing

The existing `firebase.json` configures Hosting **and** Firestore in `nam5` plus Functions. A separate `firebase.hosting-only.json` and CI guard now isolate Hosting configuration so a future preview can deploy only static files, without invoking Firestore or Functions. The current app also depends on the Vercel `/api/*` handlers. Therefore, Firebase Hosting is only a possible static-asset host; it is not a drop-in replacement for the current full-stack runtime. Any later Firebase deployment must be strictly `--only hosting`, must not enable Blaze, must not deploy Firestore/Functions, and must pass a frontend-to-Supabase-Edge API migration first.

## 4. Exact remaining release gates

1. Verify Firebase project access. The user confirmed completing the desktop connection flow and the plugin directory reports installed/enabled, but this session still has no Firebase project actions and permission lookup reports not installed. Project ID, Spark plan, and Hosting quota remain unverified. The repository now includes `firebase.hosting-only.json` plus a CI guard; when project actions become available, inspect without enabling billing and deploy only a separate Hosting Preview (no DNS, Firestore, or Functions changes).
2. The transport supplies the public browser-safe `VITE_SUPABASE_ANON_KEY` as `apikey`, preserves the user's bearer JWT in `Authorization`, and requests `sa-east-1`. After securely provisioning Edge secrets, set `VITE_API_BACKEND=supabase-edge` in an isolated Preview only. Then run authenticated end-to-end tests for all 12 gateway routes and auth boundaries. The opt-in browser transport and URL/header unit tests are committed as `ae5f1acdb2f6ae7503bdf65951324759a9854228`; default remains Vercel.
3. Securely set the three custom Asaas Sandbox variables in Supabase Edge Function Secrets: `ASAAS_ENVIRONMENT=sandbox`, `ASAAS_API_KEY`, and `ASAAS_WEBHOOK_TOKEN`. Supabase injects its own platform Supabase credentials. Never commit or log secret values. The current connected Supabase toolset does not expose a Function-secrets write operation, so the three Asaas values must be added in Supabase Dashboard → Edge Functions → Secrets or through the Supabase CLI from a secured environment.
4. Re-register/validate the Asaas Sandbox webhook against the chosen new API endpoint only after the new endpoint is deployed and verified. Do not create a payment to test it.
5. Update and verify Supabase Auth redirect allowlists for the separate Preview hostname. Custom-domain and DNS changes require separate explicit approval.
6. Run authenticated end-to-end tests on the candidate host: email magic link, Google OAuth, LGPD acceptance, trial start, account/admin APIs, financial reads/writes, bank/card CSV imports, and Asaas Sandbox webhook delivery/duplicate handling.
7. Complete the provider DPA/data-transfer assessment for static asset delivery and any operational metadata before a commercial release decision.

## 5. Protected boundaries

- No Production deployment or alias change.
- No DNS change.
- No live Asaas charge or artificial payment.
- No Google Cloud billing activation or Firebase Blaze upgrade.
- No new Supabase database migration.
- No Cloudflare deployment or Cloudflare account configuration change.

## Release disposition

**NOT RELEASE-CLOSED.** CI 1219, 1220, 1221, 1222, 1223 and 1224 passed. CI 1225-1228 exposed route-audit defects; gateway version 3 is deployed, but its end-to-end route proof is pending. The remaining critical gap is the application API/runtime migration and commercial hosting eligibility. A green CI or a Supabase health endpoint must not be represented as proof that Vercel has already been replaced.
