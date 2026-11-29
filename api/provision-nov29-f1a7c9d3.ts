import { timingSafeEqual } from 'node:crypto';

const BASE = 'https://api-sandbox.asaas.com/v3';
const RECEIVER = 'https://sandbox-hook.copilotofinanc.app.br/api/webhook';
const ALLOWED_HOSTS = new Set([
  'sandbox-hook.copilotofinanc.app.br',
  'meu-app-iwr9chdrv-app-copiloto-financeiro.vercel.app'
]);
const EVENTS = ["PAYMENT_CREATED","PAYMENT_CONFIRMED","PAYMENT_RECEIVED","PAYMENT_OVERDUE","PAYMENT_DELETED","PAYMENT_REFUNDED","PAYMENT_PARTIALLY_REFUNDED","PAYMENT_CHARGEBACK_REQUESTED","PAYMENT_CHARGEBACK_DISPUTE","PAYMENT_RECEIVED_IN_CASH_UNDONE","PAYMENT_CREDIT_CARD_CAPTURE_REFUSED","PAYMENT_REPROVED_BY_RISK_ANALYSIS","SUBSCRIPTION_CREATED","SUBSCRIPTION_UPDATED","SUBSCRIPTION_INACTIVATED","SUBSCRIPTION_DELETED"];

function equal(a: unknown, b: string) {
  if (typeof a !== 'string' || !b) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false });
  }
  const host = String(req.headers?.host || '').toLowerCase().split(':')[0];
  if (!ALLOWED_HOSTS.has(host)) return res.status(404).json({ ok: false });
  if (process.env.ASAAS_ENVIRONMENT !== 'sandbox') {
    return res.status(409).json({ ok: false, stage: 'environment' });
  }
  const supplied = typeof req.query?.token === 'string' ? req.query.token : '';
  if (!equal(supplied, process.env.ASAAS_WEBHOOK_SETUP_TOKEN || '')) {
    return res.status(404).json({ ok: false });
  }
  const apiKey = process.env.ASAAS_API_KEY || '';
  const authToken = process.env.ASAAS_WEBHOOK_TOKEN || '';
  if (!apiKey || authToken.length < 32 || authToken.length > 255 || /\\s/.test(authToken)) {
    return res.status(503).json({ ok: false, stage: 'preview-secrets' });
  }
  const headers = {
    accept: 'application/json',
    'content-type': 'application/json',
    'User-Agent': 'CopilotoFinanceiro/1.0.0',
    access_token: apiKey
  };
  const payload = {
    name: 'Copiloto Financeiro - Homologacao',
    url: RECEIVER,
    email: 'faustoefiscal@gmail.com',
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    authToken,
    sendType: 'SEQUENTIALLY',
    events: EVENTS
  };
  try {
    const list = await fetch(BASE + '/webhooks?offset=0&limit=100', { headers });
    if (!list.ok) return res.status(502).json({ ok: false, stage: 'asaas-auth', providerStatus: list.status });
    const data = await list.json();
    const existing = Array.isArray(data?.data)
      ? data.data.find((x: any) => x?.url === RECEIVER && typeof x?.id === 'string')
      : null;
    const target = existing ? BASE + '/webhooks/' + encodeURIComponent(existing.id) : BASE + '/webhooks';
    const savedResponse = await fetch(target, {
      method: existing ? 'PUT' : 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    const saved = await savedResponse.json().catch(() => ({}));
    if (!savedResponse.ok) {
      return res.status(502).json({ ok: false, stage: 'asaas-save', providerStatus: savedResponse.status,
        providerCode: Array.isArray(saved?.errors) ? saved.errors[0]?.code || null : null });
    }
    const id = saved?.id || existing?.id;
    if (typeof id !== 'string' || !id) return res.status(502).json({ ok: false, stage: 'asaas-id' });
    const checkResponse = await fetch(BASE + '/webhooks/' + encodeURIComponent(id), { headers });
    const check = await checkResponse.json().catch(() => ({}));
    if (!checkResponse.ok || check.url !== RECEIVER || check.enabled !== true ||
        check.apiVersion !== 3 || !Array.isArray(check.events) ||
        EVENTS.some((e: string) => !check.events.includes(e))) {
      return res.status(502).json({ ok: false, stage: 'asaas-verify', providerStatus: checkResponse.status });
    }
    const receiver = await fetch(RECEIVER, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'asaas-access-token': authToken },
      body: '{}'
    });
    if (receiver.status !== 400) {
      return res.status(502).json({ ok: false, stage: 'receiver-token-check', receiverStatus: receiver.status });
    }
    return res.status(200).json({
      ok: true, action: existing ? 'updated' : 'created', environment: 'sandbox',
      webhookId: id, url: RECEIVER, enabled: true, apiVersion: 3,
      sendType: 'SEQUENTIALLY', eventCount: EVENTS.length,
      asaasConfigurationVerified: true, receiverTokenVerified: true
    });
  } catch {
    return res.status(502).json({ ok: false, stage: 'network' });
  }
}
