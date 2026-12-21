import assert from 'node:assert/strict';

const baseRaw = (process.env.SUPABASE_EDGE_BASE_URL ?? '').trim();
let parsedBase;
try {
  parsedBase = new URL(baseRaw);
} catch {
  throw new Error('SUPABASE_EDGE_BASE_URL must be a valid URL.');
}
assert.equal(parsedBase.protocol, 'https:', 'Supabase Edge URL must use HTTPS.');
const hostnameParts = parsedBase.hostname.toLowerCase().split('.');
assert.equal(hostnameParts.length, 3, 'Supabase project hostname must have exactly three labels.');
assert.match(hostnameParts[0], /^[a-z0-9-]+$/,
  'Supabase project hostname must begin with a valid project ref.');
assert.equal(hostnameParts[1], 'supabase', 'Supabase project hostname must use supabase.co.');
assert.equal(hostnameParts[2], 'co', 'Supabase project hostname must use the .co domain.');
const normalizedPath = parsedBase.pathname.endsWith('/') ? parsedBase.pathname.slice(0, -1) : parsedBase.pathname;
assert.equal(normalizedPath, '/functions/v1/copiloto-api',
  'SUPABASE_EDGE_BASE_URL must end with /functions/v1/copiloto-api.');
assert.equal(parsedBase.search, '', 'SUPABASE_EDGE_BASE_URL must not contain query parameters.');
assert.equal(parsedBase.username, '', 'SUPABASE_EDGE_BASE_URL must not contain URL credentials.');
assert.equal(parsedBase.password, '', 'SUPABASE_EDGE_BASE_URL must not contain URL credentials.');
const base = parsedBase.origin + '/functions/v1/copiloto-api';
const healthResponse = await fetch(base + '/__health', {
  headers: { 'x-region': 'sa-east-1' },
  signal: AbortSignal.timeout(15000),
  redirect: 'error',
});
const healthRegion = healthResponse.headers.get('x-sb-edge-region');
assert.equal(healthResponse.status, 200, 'Edge health must return HTTP 200 before route audit.');
assert.equal(healthRegion, 'sa-east-1', 'Edge health must execute in sa-east-1.');
const health = await healthResponse.json();
// Response body was fully consumed by response.json(); do not cancel the locked stream.
assert.equal(health.ok, true, 'Edge health payload must be healthy.');
assert.equal(health.supabaseAdminConfigured, true, 'Supabase platform credentials must be available.');
const asaasSandboxConfigured = health.asaasConfigured === true;
const asaasWebhookConfigured = health.asaasWebhookConfigured === true;
console.log(`CONFIG Asaas Sandbox API/key: ${asaasSandboxConfigured ? 'configured' : 'MISSING'}`);
console.log(`CONFIG Asaas webhook token (32+ chars): ${asaasWebhookConfigured ? 'configured' : 'MISSING'}`);
if (!asaasSandboxConfigured) console.log('::warning::Asaas Sandbox environment/API key are not fully configured in this Edge environment.');
if (!asaasWebhookConfigured) console.log('::warning::ASAAS_WEBHOOK_TOKEN is absent or shorter than 32 characters in this Edge environment.');


const routeChecks = [
  { path: '/api/admin/asaas-readonly-audit', method: 'GET', expected: [401] },
  { path: '/api/admin/asaas-webhooks', method: 'GET', expected: [401] },
  { path: '/api/admin/audit-logs', method: 'GET', expected: [401] },
  { path: '/api/admin/billing-health', method: 'GET', expected: [401] },
  { path: '/api/admin/billing-reconciliation', method: 'GET', expected: [401] },
  { path: '/api/admin/me', method: 'GET', expected: [401] },
  { path: '/api/admin/saas-reports', method: 'GET', expected: [401] },
  { path: '/api/admin/webhook-events', method: 'GET', expected: [401] },
  { path: '/api/billing/status', method: 'GET', expected: [401] },
  { path: '/api/billing/checkout', method: 'POST', expected: [401], body: { action: 'create_subscription' } },
  {
    path: '/api/webhook',
    method: 'POST',
    expected: [asaasWebhookConfigured ? 401 : 503],
    headers: { 'asaas-access-token': 'invalid-ci-token-never-valid' },
    body: { id: 'ci-invalid-webhook', event: 'PAYMENT_CONFIRMED', payment: { id: 'ci-invalid-payment' } },
  },
  { path: '/api/webhooks', method: 'GET', expected: [410] },
];

for (const check of routeChecks) {
  const headers = new Headers({ 'x-region': 'sa-east-1', ...(check.headers ?? {}) });
  let body;
  if (check.body !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(check.body);
  }
  const response = await fetch(base + check.path, {
    method: check.method,
    headers,
    ...(body !== undefined ? { body } : {}),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  });
  const region = response.headers.get('x-sb-edge-region');
  await response.body?.cancel();
  assert.ok(check.expected.includes(response.status),
    `Unexpected response for ${check.method} ${check.path}: HTTP ${response.status}; expected ${check.expected.join('/')}`);
  assert.equal(region, 'sa-east-1',
    `Route ${check.path} executed in ${region ?? 'unknown'}, not sa-east-1.`);
  console.log(`PASS ${check.method} ${check.path}: HTTP ${response.status}; region=${region}`);
}

const preflight = await fetch(base + '/api/billing/status', {
  method: 'OPTIONS',
  headers: {
    Origin: 'https://sandbox-hook.copilotofinanc.app.br',
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'authorization, apikey, content-type, x-region',
    'x-region': 'sa-east-1',
  },
  signal: AbortSignal.timeout(15000),
  redirect: 'error',
});
const preflightRegion = preflight.headers.get('x-sb-edge-region');
const allowOrigin = preflight.headers.get('access-control-allow-origin');
const allowHeaders = (preflight.headers.get('access-control-allow-headers') ?? '').toLowerCase();
await preflight.body?.cancel();
assert.equal(preflight.status, 204, 'Edge CORS preflight must return HTTP 204.');
assert.equal(preflightRegion, 'sa-east-1', 'CORS preflight must execute in sa-east-1.');
assert.equal(allowOrigin, '*', 'Edge CORS must return the configured allow-origin header.');
for (const required of ['authorization', 'apikey', 'content-type', 'x-region']) {
  assert.ok(allowHeaders.includes(required), `CORS does not allow required header: ${required}`);
}
console.log('PASS OPTIONS /api/billing/status: HTTP 204; CORS headers and sa-east-1 confirmed.');
console.log('PASS Supabase Edge gateway route guard audit: 12 routes fail closed without session/token.');
