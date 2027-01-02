import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const config = await readFile('supabase/config.toml', 'utf8');
const entry = await readFile('supabase/functions/copiloto-api/index.ts', 'utf8');
const importMap = JSON.parse(await readFile('supabase/functions/copiloto-api/import_map.json', 'utf8'));

assert.ok(config.includes('project_id = "eerqeimqzkgdpvutjfhm"'), 'Function config must target homologation.');
assert.ok(config.includes('[functions.copiloto-api]'), 'Function config must name copiloto-api.');
assert.ok(config.includes('verify_jwt = false'), 'JWT verification must remain in the route handlers.');
assert.ok(config.includes('import_map = "./functions/copiloto-api/import_map.json"'), 'Import map path must be explicit.');

const requiredRoutes = [
  '/api/admin/asaas-readonly-audit',
  '/api/admin/asaas-webhooks',
  '/api/admin/audit-logs',
  '/api/admin/billing-health',
  '/api/admin/billing-reconciliation',
  '/api/admin/me',
  '/api/admin/saas-reports',
  '/api/admin/webhook-events',
  '/api/billing/checkout',
  '/api/billing/status',
  '/api/webhook',
  '/api/webhooks',
];
const mappedRoutes = [...entry.matchAll(/^\s*["'](\/api\/[^"']+)["']\s*:/gm)].map((match) => match[1]);
assert.equal(mappedRoutes.length, 12, 'Edge gateway must expose exactly 12 routes.');
assert.deepEqual([...mappedRoutes].sort(), [...requiredRoutes].sort(), 'Edge route map differs from reviewed API routes.');
assert.ok(entry.includes('url.pathname.endsWith(candidate)'), 'Edge handler must resolve the full public function pathname.');
assert.ok(entry.includes('url.pathname.endsWith("/__health")'), 'Health endpoint must remain available.');
assert.ok(entry.includes('"Access-Control-Allow-Headers"'), 'CORS allowed headers must be configured.');
assert.ok(entry.includes('authorization, apikey, x-client-info, content-type, x-region, asaas-access-token'),
  'CORS must allow auth, public API key, regional, and Asaas callback headers.');
assert.ok(entry.includes('"Access-Control-Expose-Headers": "x-sb-edge-region, x-copiloto-api-runtime"'),
  'Region/runtime response headers must be exposed.');
assert.equal(Object.keys(importMap.imports || {}).length, 21, 'Edge import map must include all 21 reviewed aliases.');

const rawRefs = [...entry.matchAll(/raw\.githubusercontent\.com\/Fausto1559\/meu-app-txt\/([0-9a-f]{40})\//g)].map((match) => match[1]);
assert.ok(rawRefs.length >= 12, 'API handlers must be imported from immutable Git commits.');
assert.equal(new Set(rawRefs).size, 1, 'All API handlers must use one immutable source revision.');
assert.equal(rawRefs[0], 'b6c857e7dbdd4a896bbbaba4ae5c6ddb3e4a936f',
  'P130 gateway must use the reviewed immutable API handler revision, including paymentHistory and finance_reverse_payment.');

const mappedRawRefs = Object.values(importMap.imports || {})
  .filter((value) => typeof value === 'string' && value.includes('raw.githubusercontent.com/Fausto1559/meu-app-txt/'))
  .map((value) => {
    const marker = 'https://raw.githubusercontent.com/Fausto1559/meu-app-txt/';
    const markerIndex = value.indexOf(marker);
    if (markerIndex < 0) return null;
    const revision = value.slice(markerIndex + marker.length).split('/')[0];
    const isFortyCharacterHex = revision.length === 40 &&
      [...revision].every((character) => '0123456789abcdef'.includes(character));
    return isFortyCharacterHex ? revision : null;
  });
assert.equal(mappedRawRefs.length, 19, 'All 19 raw TypeScript aliases must be present in the reviewed import map.');
assert.ok(mappedRawRefs.every((ref) => ref === rawRefs[0]),
  'Gateway index.ts and import_map.json must resolve every handler dependency from the same immutable commit.');

assert.ok(entry.includes('Deno.env.get("ASAAS_API_KEY")'), 'Asaas API key must be read from Edge secrets.');
assert.ok(entry.includes('Deno.env.get("ASAAS_ENVIRONMENT") === "sandbox" ? "sandbox" : ""'), 'Homologation Edge must be hard-pinned to Asaas Sandbox.');
assert.ok(entry.includes('processEnv.ASAAS_WEBHOOK_TOKEN.length >= 32'), 'Webhook health flag must require a token of at least 32 characters.');
assert.ok(entry.includes('Deno.env.get("ASAAS_WEBHOOK_TOKEN")'), 'Asaas webhook token must be read from Edge secrets.');
assert.ok(!entry.includes('const ASAAS_API_KEY ='), 'Asaas API key must not be hardcoded.');
assert.ok(!entry.includes('const ASAAS_WEBHOOK_TOKEN ='), 'Asaas webhook token must not be hardcoded.');

console.log('PASS Supabase Edge source: 12 routes, immutable handler imports, CORS, region headers, secrets-from-env, and config.');
