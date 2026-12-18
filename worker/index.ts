import adminAsaasAudit from '../api/admin/asaas-readonly-audit.js';
import adminAsaasWebhooks from '../api/admin/asaas-webhooks.js';
import adminAuditLogs from '../api/admin/audit-logs.js';
import adminBillingHealth from '../api/admin/billing-health.js';
import adminBillingReconciliation from '../api/admin/billing-reconciliation.js';
import adminMe from '../api/admin/me.js';
import adminSaasReports from '../api/admin/saas-reports.js';
import adminWebhookEvents from '../api/admin/webhook-events.js';
import billingCheckout from '../api/billing/checkout.js';
import billingStatus from '../api/billing/status.js';
import asaasWebhook from '../api/webhook.js';
import authWebhooks from '../api/webhooks.js';

export type ApiRequest = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  query: Record<string, string | string[]>;
  socket?: { remoteAddress?: string };
};

export type ApiResponse = {
  status(code: number): ApiResponse;
  setHeader(name: string, value: string): ApiResponse;
  json(payload: unknown): ApiResponse;
};

export type ApiHandler = (
  request: ApiRequest,
  response: ApiResponse,
) => unknown | Promise<unknown>;

type AssetsBinding = {
  fetch(request: Request): Promise<Response>;
};

export type WorkerEnvironment = {
  ASSETS: AssetsBinding;
};

export const API_ROUTES: Record<string, ApiHandler> = {
  '/api/admin/asaas-readonly-audit': adminAsaasAudit as ApiHandler,
  '/api/admin/asaas-webhooks': adminAsaasWebhooks as ApiHandler,
  '/api/admin/audit-logs': adminAuditLogs as ApiHandler,
  '/api/admin/billing-health': adminBillingHealth as ApiHandler,
  '/api/admin/billing-reconciliation': adminBillingReconciliation as ApiHandler,
  '/api/admin/me': adminMe as ApiHandler,
  '/api/admin/saas-reports': adminSaasReports as ApiHandler,
  '/api/admin/webhook-events': adminWebhookEvents as ApiHandler,
  '/api/billing/checkout': billingCheckout as ApiHandler,
  '/api/billing/status': billingStatus as ApiHandler,
  '/api/webhook': asaasWebhook as ApiHandler,
  '/api/webhooks': authWebhooks as ApiHandler,
};

function toQueryRecord(searchParams: URLSearchParams): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of searchParams.entries()) {
    const previous = query[key];
    if (previous === undefined) query[key] = value;
    else if (Array.isArray(previous)) previous.push(value);
    else query[key] = [previous, value];
  }
  return query;
}

async function readRequestBody(request: Request): Promise<unknown> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;

  const raw = await request.text();
  if (!raw) return undefined;

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) return raw;

  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('INVALID_JSON_BODY');
  }
}

function createApiResponse() {
  let statusCode = 200;
  let responseBody: string | null = null;
  const headers = new Headers();

  const response: ApiResponse = {
    status(code) {
      statusCode = Number.isInteger(code) && code >= 200 && code <= 599 ? code : 500;
      return response;
    },
    setHeader(name, value) {
      headers.set(name, String(value));
      return response;
    },
    json(payload) {
      responseBody = JSON.stringify(payload);
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json; charset=utf-8');
      }
      return response;
    },
  };

  return {
    response,
    toResponse() {
      return new Response(responseBody, { status: statusCode, headers });
    },
  };
}

/**
 * Vercel-compatible request/response bridge for a parallel Cloudflare Workers
 * preview. Existing API handlers remain unchanged and continue to run on Vercel.
 */
export function createApiWorker(routes: Record<string, ApiHandler> = API_ROUTES) {
  return {
    async fetch(request: Request, environment: WorkerEnvironment): Promise<Response> {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) {
        return environment.ASSETS.fetch(request);
      }

      const handler = routes[url.pathname];
      if (!handler) {
        return Response.json({ ok: false, error: 'Not Found' }, { status: 404 });
      }

      let body: unknown;
      try {
        body = await readRequestBody(request);
      } catch {
        return Response.json({ ok: false, error: 'JSON inválido.' }, { status: 400 });
      }

      const headers = Object.fromEntries(request.headers.entries());
      const apiRequest: ApiRequest = {
        method: request.method,
        url: request.url,
        headers,
        body,
        query: toQueryRecord(url.searchParams),
        socket: {
          remoteAddress: request.headers.get('cf-connecting-ip') || undefined,
        },
      };

      const output = createApiResponse();
      try {
        await handler(apiRequest, output.response);
        return output.toResponse();
      } catch (error) {
        console.error(
          'Falha interna no adaptador de API do Worker:',
          error instanceof Error ? error.message : 'erro desconhecido',
        );
        return Response.json({ ok: false, error: 'Serviço temporariamente indisponível.' }, { status: 500 });
      }
    },
  };
}

export default createApiWorker();
