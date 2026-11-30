import { beforeEach, describe, expect, it, vi } from 'vitest';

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
      },
    });
    expect(mockAsaasRequest).toHaveBeenCalledTimes(1);
    expect(mockAsaasRequest).toHaveBeenCalledWith('/myAccount/status/');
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
