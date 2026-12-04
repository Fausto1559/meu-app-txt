import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';
import { asaasRequest, getAsaasEnvironment } from '../_lib/asaas.js';

type AsaasWebhook = {
  id?: string;
  name?: string;
  url?: string;
  enabled?: boolean;
  interrupted?: boolean;
  apiVersion?: number;
  sendType?: string;
};

type AsaasWebhookList = {
  data?: AsaasWebhook[];
  totalCount?: number;
};

function jsonError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, readOnly: true, error });
}

function upstreamStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) return null;
  const status = Number((error as { status?: number }).status);
  return Number.isFinite(status) && status > 0 ? status : null;
}

function safeWebhook(webhook: AsaasWebhook) {
  // Never return authToken or any other credential from the provider response.
  return {
    id: webhook.id ?? null,
    name: webhook.name ?? null,
    url: webhook.url ?? null,
    enabled: typeof webhook.enabled === 'boolean' ? webhook.enabled : null,
    interrupted: typeof webhook.interrupted === 'boolean' ? webhook.interrupted : null,
    apiVersion: typeof webhook.apiVersion === 'number' ? webhook.apiVersion : null,
    sendType: webhook.sendType ?? null,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return jsonError(res, 405, 'Method Not Allowed');
  }

  const authorization = await requireAdmin(req, ['owner']);
  if ('status' in authorization) {
    return jsonError(res, authorization.status, authorization.error);
  }

  try {
    const environment = getAsaasEnvironment();
    if (environment !== 'sandbox') {
      return jsonError(res, 409, 'Consulta bloqueada: esta rota aceita exclusivamente Asaas Sandbox.');
    }

    const result = await asaasRequest<AsaasWebhookList>('/webhooks?offset=0&limit=100');
    const webhooks = (result.data ?? []).map(safeWebhook);
    const matches = webhooks.filter(webhook =>
      (webhook.url ?? '').includes('sandbox-hook.copilotofinanc.app.br/api/webhook') ||
      (webhook.name ?? '').toLowerCase().includes('copiloto financeiro'),
    );

    return res.status(200).json({
      ok: true,
      readOnly: true,
      environment: 'sandbox',
      totalCount: result.totalCount ?? webhooks.length,
      matchedCount: matches.length,
      matches,
      // Return only sanitized metadata to support identification if the expected
      // name or URL differs from the current configuration.
      webhooks: matches.length > 0 ? undefined : webhooks,
    });
  } catch (error) {
    const status = upstreamStatus(error);
    console.error('[asaas-webhook-config-read]', JSON.stringify({
      code: status === 401 ? 'ASAAS_HTTP_401' : 'ASAAS_WEBHOOK_LIST_FAILED',
      upstreamStatus: status,
    }));
    return res.status(502).json({
      ok: false,
      readOnly: true,
      environment: 'sandbox',
      code: status === 401 ? 'ASAAS_HTTP_401' : 'ASAAS_WEBHOOK_LIST_FAILED',
      upstreamStatus: status,
      message: status === 401
        ? 'Asaas recusou a credencial Sandbox configurada no servidor.'
        : 'Não foi possível consultar as configurações de webhook no Asaas Sandbox.',
    });
  }
}
