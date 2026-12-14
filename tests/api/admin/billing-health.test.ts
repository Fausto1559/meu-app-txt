import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRequireAdmin, mockGetAdminSupabase, mockAsaasRequest, mockGetAsaasEnvironment } = vi.hoisted(() => ({
  mockRequireAdmin: vi.fn(),
  mockGetAdminSupabase: vi.fn(),
  mockAsaasRequest: vi.fn(),
  mockGetAsaasEnvironment: vi.fn(() => 'sandbox'),
}));

vi.mock('../../../api/_lib/adminAuth.js', () => ({ requireAdmin: mockRequireAdmin }));
vi.mock('../../../api/_lib/adminSupabase.js', () => ({ getAdminSupabase: mockGetAdminSupabase }));
vi.mock('../../../api/_lib/asaas.js', () => ({
  asaasRequest: mockAsaasRequest,
  getAsaasEnvironment: mockGetAsaasEnvironment,
}));

import handler from '../../../api/admin/billing-health';

function createResponse() {
  return {
    statusCode: 0,
    headers: {} as Record<string, unknown>,
    body: null as any,
    setHeader(name: string, value: unknown) { this.headers[name] = value; },
    status(code: number) { this.statusCode = code; return this; },
    json(payload: unknown) { this.body = payload; return this; },
  };
}

function withStatus(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

function setupSupabase() {
  const listUsers = vi.fn(async () => ({ data: { users: [] }, error: null }));
  mockGetAdminSupabase.mockReturnValue({
    auth: { admin: { listUsers } },
  });
  return { listUsers };
}

describe('GET /api/admin/billing-health — Asaas diagnostics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_URL', 'p127-preview.example.vercel.app');
    vi.stubEnv('ASAAS_WEBHOOK_TOKEN', '0123456789abcdef0123456789abcdef');
    vi.stubEnv('ASAAS_API_KEY', '$aact_hmlg_test_key');
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 400 })));
    mockRequireAdmin.mockResolvedValue({ userId: 'owner-test', role: 'owner' });
    mockGetAsaasEnvironment.mockReturnValue('sandbox');
    setupSupabase();
    mockAsaasRequest.mockResolvedValue({ id: 'acc_sandbox_test' });
  });

  it('rejects methods other than GET before checking credentials', async () => {
    const res = createResponse();
    await handler({ method: 'POST', headers: {} } as any, res as any);

    expect(res.statusCode).toBe(405);
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('reports a successful read-only Asaas account check with a stable code', async () => {
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.headers['X-Copiloto-Diagnostic-Version']).toBe('3');
    expect(res.body).toMatchObject({
      ok: true,
      diagnosticVersion: 3,
      checks: {
        supabase: { ok: true, code: 'SUPABASE_OK' },
        asaas: { ok: true, code: 'ASAAS_AUTHENTICATED', httpStatus: 200 },
        webhook: { ok: true, code: 'ASAAS_WEBHOOK_TOKEN_OK', httpStatus: 400 },
      },
    });
    expect(fetch).toHaveBeenCalledWith(
      new URL('https://p127-preview.example.vercel.app/api/webhook'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'asaas-access-token': '0123456789abcdef0123456789abcdef' }),
        body: '{}',
        redirect: 'manual',
      }),
    );
    expect(mockAsaasRequest).toHaveBeenCalledTimes(1);
    expect(mockAsaasRequest).toHaveBeenCalledWith('/myAccount/status/');
  });

  it('reports a rejected webhook token without exposing it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 401 })));
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);
    expect(res.body.checks.webhook).toMatchObject({
      ok: false,
      code: 'ASAAS_WEBHOOK_TOKEN_REJECTED',
      httpStatus: 401,
    });
    expect(JSON.stringify(res.body)).not.toContain('0123456789abcdef0123456789abcdef');
  });

  it('fails closed when the webhook token is missing and does not call the endpoint', async () => {
    vi.stubEnv('ASAAS_WEBHOOK_TOKEN', '');
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);
    expect(res.body.checks.webhook).toMatchObject({
      ok: false,
      code: 'ASAAS_WEBHOOK_TOKEN_MISSING',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never probes the production webhook endpoint', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    mockGetAsaasEnvironment.mockReturnValue('production');
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);
    expect(res.body.checks.webhook).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails closed when the preview URL is unavailable', async () => {
    vi.stubEnv('VERCEL_URL', '');
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);
    expect(res.body.checks.webhook).toMatchObject({
      ok: false,
      code: 'WEBHOOK_ENDPOINT_UNAVAILABLE',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['short', 'short-token'],
    ['outer whitespace', ' 0123456789abcdef0123456789abcdef'],
    ['same as API key', '$aact_hmlg_test_key'],
  ])('rejects a webhook token with %s without sending it', async (_label, token) => {
    vi.stubEnv('ASAAS_WEBHOOK_TOKEN', token);
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);
    expect(res.body.checks.webhook).toMatchObject({
      ok: false,
      code: 'ASAAS_WEBHOOK_TOKEN_INVALID',
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify(res.body)).not.toContain(token);
  });

  it('does not probe the webhook in Preview when the Asaas environment is Production', async () => {
    mockGetAsaasEnvironment.mockReturnValue('production');
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);
    expect(res.body.checks.asaas.code).toBe('ASAAS_AUTHENTICATED');
    expect(res.body.checks.webhook).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not probe the webhook after Asaas API authentication fails', async () => {
    mockAsaasRequest.mockRejectedValue(withStatus('Asaas recusou a requisição: Invalid credentials', 401));
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);
    expect(res.body.checks.asaas.code).toBe('ASAAS_HTTP_401');
    expect(res.body.checks.webhook).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports missing ASAAS_ENVIRONMENT without calling Asaas', async () => {
    mockGetAsaasEnvironment.mockImplementation(() => {
      throw withStatus('ASAAS_ENVIRONMENT deve ser definido explicitamente para este deployment.', 503);
    });
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);

    expect(res.body.checks.asaas.code).toBe('ASAAS_ENVIRONMENT_MISSING');
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('reports invalid ASAAS_ENVIRONMENT without calling Asaas', async () => {
    mockGetAsaasEnvironment.mockImplementation(() => {
      throw withStatus('ASAAS_ENVIRONMENT inválido. Use sandbox ou production.', 503);
    });
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);

    expect(res.body.checks.asaas.code).toBe('ASAAS_ENVIRONMENT_INVALID');
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it.each([
    ['ASAAS_API_KEY_MISSING', 'Credencial do Asaas ausente no servidor.', 503],
    ['ASAAS_API_KEY_WHITESPACE', 'ASAAS_API_KEY contém espaços extras no início ou no fim.', 503],
    ['ASAAS_API_KEY_ENVIRONMENT_MISMATCH', 'ASAAS_API_KEY não corresponde ao ambiente sandbox.', 503],
    ['ASAAS_HTTP_401', 'Asaas recusou a requisição: Invalid credentials', 401],
    ['ASAAS_HTTP_403', 'Asaas recusou a requisição: Forbidden', 403],
    ['ASAAS_HTTP_ERROR', 'Asaas retornou HTTP 429.', 429],
  ])('returns stable code %s and never exposes provider details', async (code, message, status) => {
    const secret = '$aact_hmlg_do_not_expose_this';
    mockAsaasRequest.mockRejectedValue(withStatus(`${message} ${secret}`, status));
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body.checks.asaas.code).toBe(code);
    expect(JSON.stringify(res.body)).not.toContain(secret);
  });

  it('distinguishes network failures from HTTP errors', async () => {
    mockAsaasRequest.mockRejectedValue(new TypeError('fetch failed'));
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);

    expect(res.body.checks.asaas).toMatchObject({
      ok: false,
      code: 'ASAAS_NETWORK_ERROR',
      httpStatus: null,
    });
  });

  it('does not create customers, payments or subscriptions during a connection test', async () => {
    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);

    expect(mockAsaasRequest).toHaveBeenCalledTimes(1);
    expect(mockAsaasRequest).toHaveBeenCalledWith('/myAccount/status/');
    expect(mockAsaasRequest).not.toHaveBeenCalledWith('/customers', expect.anything());
    expect(mockAsaasRequest).not.toHaveBeenCalledWith('/payments', expect.anything());
    expect(mockAsaasRequest).not.toHaveBeenCalledWith('/subscriptions', expect.anything());
  });
});


afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
