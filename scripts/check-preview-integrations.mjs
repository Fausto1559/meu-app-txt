import { createClient } from '@supabase/supabase-js';

const TARGET_BRANCH = 'homologacao/p127-login-magico-auto-criacao-2026-12-11';
const EXPECTED_SUPABASE_REF = 'eerqeimqzkgdpvutjfhm';
const EXPECTED_ASAAS_ENVIRONMENT = 'sandbox';
const EXPECTED_WEBHOOK_URL = 'https://sandbox-hook.copilotofinanc.app.br/api/webhook';
const WEBHOOK_PROBE = EXPECTED_WEBHOOK_URL;

function fail(message) {
  console.error(`[preview-integrations] FAIL: ${message}`);
  process.exitCode = 1;
}

function pass(message) {
  console.info(`[preview-integrations] OK: ${message}`);
}

function normalizeWebhookUrl(value) {
  let result = value;
  while (result.endsWith('/')) result = result.slice(0, -1);
  return result;
}

function hasWhitespace(value) {
  return Array.from(value).some((character) => character.trim() === '');
}

function projectRefFromUrl(value) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    const suffix = '.supabase.co';
    const ref = hostname.endsWith(suffix) ? hostname.slice(0, -suffix.length) : '';
    return url.protocol === 'https:' && ref.length === 20 && /^[a-z0-9]+$/.test(ref) ? ref : null;
  } catch {
    return null;
  }
}

async function main() {
  // Local development and GitHub Actions do not receive Vercel Preview secrets.
  // Run the live integration gate only on the exact P127 Preview deployment.
  const isTargetPreview =
    process.env.VERCEL === '1' &&
    process.env.VERCEL_ENV === 'preview' &&
    process.env.VERCEL_GIT_COMMIT_REF === TARGET_BRANCH;

  if (!isTargetPreview) {
    console.info('[preview-integrations] SKIP: not the P127 Vercel Preview build.');
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL || '';
  const supabaseSecret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (projectRefFromUrl(supabaseUrl) !== EXPECTED_SUPABASE_REF || !supabaseSecret) {
    fail('Supabase server configuration is absent or does not match the homologation project.');
    return;
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseSecret, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1 });
    if (error) throw new Error('Supabase privileged Auth request was rejected.');
    pass('Supabase privileged server key authenticated against the homologation project.');

    const { count, error: membershipError } = await supabase
      .from('admin_memberships')
      .select('user_id', { count: 'exact', head: true })
      .eq('role', 'owner')
      .eq('is_active', true);
    if (membershipError || !Number.isInteger(count) || count < 1) {
      throw new Error('No active owner membership could be verified in the homologation database.');
    }
    pass('An active owner membership exists in the homologation database.');
  } catch {
    fail('Supabase privileged authentication or owner-membership verification failed.');
    return;
  }

  const asaasEnvironment = (process.env.ASAAS_ENVIRONMENT || '').trim().toLowerCase();
  const asaasKey = process.env.ASAAS_API_KEY || '';
  if (asaasEnvironment !== EXPECTED_ASAAS_ENVIRONMENT || !asaasKey || asaasKey !== asaasKey.trim()) {
    fail('Asaas Preview must use an explicit Sandbox environment and a non-empty API key.');
    return;
  }
  if (asaasKey.startsWith('$aact_prod_')) {
    fail('A Production Asaas key was detected in the Sandbox Preview and was blocked.');
    return;
  }

  const asaasBase = 'https://api-sandbox.asaas.com/v3';
  let webhooks;
  try {
    const accountResponse = await fetch(`${asaasBase}/myAccount/status/`, {
      headers: { accept: 'application/json', access_token: asaasKey, 'User-Agent': 'CopilotoFinanceiro/1.0.0' },
      signal: AbortSignal.timeout(12000),
    });
    const account = await accountResponse.json().catch(() => null);
    if (!accountResponse.ok || !account?.id) throw new Error('Asaas Sandbox authentication failed.');
    pass('Asaas Sandbox API key authenticated.');
    const response = await fetch(`${asaasBase}/webhooks?offset=0&limit=100`, {
      headers: { accept: 'application/json', access_token: asaasKey, 'User-Agent': 'CopilotoFinanceiro/1.0.0' },
      signal: AbortSignal.timeout(12000),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(payload?.data)) throw new Error('Unable to list Asaas Sandbox webhooks.');
    webhooks = payload.data;
  } catch {
    fail('Asaas Sandbox authentication or webhook-list request failed.');
    return;
  }

  const webhook = webhooks.find((item) =>
    typeof item?.url === 'string' && normalizeWebhookUrl(item.url) === EXPECTED_WEBHOOK_URL
  );
  if (!webhook) {
    fail('The expected Sandbox webhook URL is not registered in the authenticated Asaas account.');
    return;
  }
  if (webhook.enabled !== true || webhook.interrupted !== false || Number(webhook.apiVersion) !== 3 ||
      webhook.sendType !== 'SEQUENTIALLY') {
    fail('The registered Sandbox webhook is not enabled, has an interrupted queue, or has unexpected API/send settings.');
    return;
  }
  const events = new Set(Array.isArray(webhook.events) ? webhook.events : []);
  const requiredEvents = ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'SUBSCRIPTION_CREATED', 'SUBSCRIPTION_UPDATED', 'SUBSCRIPTION_DELETED'];
  const missingEvents = requiredEvents.filter((event) => !events.has(event));
  if (missingEvents.length) {
    fail(`The Sandbox webhook is missing required event subscriptions: ${missingEvents.join(', ')}.`);
    return;
  }
  pass('Asaas Sandbox webhook exists, is enabled, has an active queue, API v3, sequential delivery, and required events.');

  const webhookToken = process.env.ASAAS_WEBHOOK_TOKEN || '';
  if (webhookToken.length < 32 || webhookToken.length > 255 || hasWhitespace(webhookToken) || webhookToken === asaasKey) {
    fail('The webhook auth token is missing, too short, contains whitespace, or reuses the Asaas API key.');
    return;
  }

  // An intentionally invalid payload reaches token validation but is rejected
  // before persistence, so this probe cannot create a webhook event or charge.
  try {
    const probe = await fetch(WEBHOOK_PROBE, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'asaas-access-token': webhookToken },
      body: '{}',
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });
    if (probe.status !== 400) {
      fail(`The live webhook token probe returned HTTP ${probe.status}; expected HTTP 400 for a valid token and invalid no-op payload.`);
      return;
    }
    pass('The configured webhook auth token is accepted by the P127 webhook endpoint; invalid probe payload was rejected without persistence.');
  } catch {
    fail('The P127 webhook endpoint could not be reached for the no-op token probe.');
    return;
  }

  pass('All P127 Preview integration gates passed.');
}

await main();
