import { timingSafeEqual } from 'node:crypto';

const ASAAS_API = 'https://api-sandbox.asaas.com/v3/webhooks';
const WEBHOOK_URL = 'https://sandbox-hook.copilotofinanc.app.br/api/webhook';
const EVENTS = [
  'PAYMENT_CREATED',
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_DELETED',
  'PAYMENT_REFUNDED',
  'PAYMENT_PARTIALLY_REFUNDED',
  'PAYMENT_RECEIVED_IN_CASH_UNDONE',
  'PAYMENT_CHARGEBACK_REQUESTED',
  'PAYMENT_CHARGEBACK_DISPUTE',
  'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
  'PAYMENT_REPROVED_BY_RISK_ANALYSIS',
  'SUBSCRIPTION_CREATED',
  'SUBSCRIPTION_UPDATED',
  'SUBSCRIPTION_INACTIVATED',
  'SUBSCRIPTION_DELETED',
];

function safeEqual(received: unknown, expected: string): boolean {
  if (typeof received !== 'string' || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  if (!safeEqual(req.headers?.['x-copiloto-setup-token'], process.env.ASAAS_WEBHOOK_SETUP_TOKEN || '')) {
    return res.status(404).json({ ok: false, error: 'Not Found' });
  }

  if (process.env.ASAAS_ENVIRONMENT !== 'sandbox') {
    return res.status(409).json({ ok: false, error: 'Ambiente não é Sandbox; nenhuma alteração foi feita.' });
  }

  const apiKey = process.env.ASAAS_API_KEY;
  const authToken = process.env.ASAAS_WEBHOOK_TOKEN;
  if (!apiKey || !authToken || authToken.length < 32 || authToken.length > 255 || /\s/.test(authToken)) {
    return res.status(503).json({ ok: false, error: 'Credenciais de homologação ausentes ou inválidas.' });
  }

  const headers = {
    accept: 'application/json',
    'content-type': 'application/json',
    'User-Agent': 'CopilotoFinanceiro/1.0.0',
    access_token: apiKey,
  };
  const payload = {
    name: 'Copiloto Financeiro - Homologacao',
    url: WEBHOOK_URL,
    email: 'faustoefiscal@gmail.com',
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    authToken: authToken,
    sendType: 'SEQUENTIALLY',
    events: EVENTS,
  };

  try {
    const listResponse = await fetch(ASAAS_API + '?offset=0&limit=100', { headers: headers });
    if (!listResponse.ok) {
      return res.status(502).json({
        ok: false,
        error: 'A chave configurada não autenticou no Asaas Sandbox.',
        providerStatus: listResponse.status,
      });
    }

    const listing = await listResponse.json();
    const existing = Array.isArray(listing?.data)
      ? listing.data.find((item: any) => item?.url === WEBHOOK_URL && typeof item?.id === 'string')
      : null;

    const targetUrl = existing ? ASAAS_API + '/' + encodeURIComponent(existing.id) : ASAAS_API;
    const response = await fetch(targetUrl, {
      method: existing ? 'PUT' : 'POST',
      headers: headers,
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const firstError = Array.isArray(result?.errors) ? result.errors[0] : null;
      return res.status(502).json({
        ok: false,
        error: 'O Asaas recusou a configuração do webhook.',
        providerStatus: response.status,
        providerCode: firstError?.code || null,
      });
    }

    const webhookId = result?.id || existing?.id || null;
    const host = String(req.headers?.host || '').replace(/[^a-zA-Z0-9.:-]/g, '');
    if (!host) {
      return res.status(502).json({ ok: false, error: 'Webhook configurado, mas não foi possível validar o receptor.' });
    }

    const probe = await fetch('https://' + host + '/api/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'asaas-access-token': authToken,
      },
      body: JSON.stringify({}),
    });

    if (probe.status !== 400) {
      return res.status(502).json({
        ok: false,
        action: existing ? 'updated' : 'created',
        webhookId: webhookId,
        error: 'Webhook provisionado, mas o receptor não confirmou o token de autenticação.',
        receptorStatus: probe.status,
      });
    }

    return res.status(200).json({
      ok: true,
      action: existing ? 'updated' : 'created',
      webhookId: webhookId,
      environment: 'sandbox',
      enabled: true,
      apiVersion: 3,
      sendType: 'SEQUENTIALLY',
      eventCount: EVENTS.length,
      receiverTokenCheck: 'passed',
      receiverProbeStatus: probe.status,
      url: WEBHOOK_URL,
    });
  } catch {
    return res.status(502).json({ ok: false, error: 'Falha de comunicação ao provisionar o webhook Sandbox.' });
  }
}
