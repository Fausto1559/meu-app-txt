import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetAuthenticatedUser, mockAsaasRequest, mockGetAsaasEnvironment, mockIsValidCpfCnpj, mockGetMerchantDisclosure, MockAsaasApiError } = vi.hoisted(() => {
  class MockAsaasApiError extends Error {
    readonly status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    mockGetAuthenticatedUser: vi.fn(),
    mockAsaasRequest: vi.fn(),
    mockGetAsaasEnvironment: vi.fn(() => 'sandbox'),
    mockIsValidCpfCnpj: vi.fn(() => true),
    mockGetMerchantDisclosure: vi.fn(() => ({ ready: true, missingFields: [], merchant: { legalName: 'Empresa Teste Ltda.', taxId: '529.982.247-25', address: 'Rua Teste, 100, Centro, São Paulo/SP, CEP 01000-000', contactEmail: 'juridico@example.com', supportContact: 'WhatsApp (11) 99999-9999' } })),
    MockAsaasApiError,
  };
});

vi.mock('../../../api/_lib/userAuth.js', () => ({
  getAuthenticatedUser: mockGetAuthenticatedUser,
}));
vi.mock('../../../api/_lib/merchantDisclosure.js', () => ({ CURRENT_CONTRACT_VERSION: '2026-12-10-v1', getMerchantDisclosure: mockGetMerchantDisclosure }));
vi.mock('../../../api/_lib/asaas.js', () => ({
  AsaasApiError: MockAsaasApiError,
  asaasRequest: mockAsaasRequest,
  getAsaasEnvironment: mockGetAsaasEnvironment,
  isValidCpfCnpj: mockIsValidCpfCnpj,
}));

import handler from '../../../api/billing/checkout';

function createResponse() {
  const response: any = {
    statusCode: 0,
    headers: {} as Record<string, unknown>,
    body: null as unknown,
    setHeader(name: string, value: unknown) {
      this.headers[name] = value;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return response;
}


function createConcurrentCheckoutSupabase() {
  let existingLookups = 0;
  let releaseExistingLookups!: () => void;
  const existingLookupsBarrier = new Promise<void>((resolve) => {
    releaseExistingLookups = resolve;
  });
  let reservationCreated = false;
  const calls: Array<{ table: string; operation: string }> = [];

  const supabase = {
    from(table: string) {
      let operation = 'select';
      const query: any = {
        select() { calls.push({ table, operation: 'select' }); return query; },
        eq() { return query; },
        in() { return query; },
        order() { return query; },
        limit() { return query; },
        insert() { operation = 'insert'; calls.push({ table, operation }); return query; },
        update() { operation = 'update'; calls.push({ table, operation }); return query; },
        upsert() { operation = 'upsert'; calls.push({ table, operation }); return query; },
        single: vi.fn(async () => {
          if (table === 'billing_accounts' && operation === 'select') {
            return { data: { trial_ends_at: '2026-12-24T00:00:00.000Z', access_status: 'trial', current_subscription_id: null }, error: null };
          }
          if (table === 'subscriptions' && operation === 'insert') {
            if (reservationCreated) return { data: null, error: { code: '23505', message: 'unique reservation conflict' } };
            reservationCreated = true;
            return { data: { id: 'reservation-1' }, error: null };
          }
          if (table === 'subscriptions' && operation === 'update') {
            return { data: { id: 'reservation-1' }, error: null };
          }
          return { data: null, error: null };
        }),
        maybeSingle: vi.fn(async () => {
          if (table === 'subscriptions' && operation === 'select') {
            existingLookups += 1;
            if (existingLookups === 2) releaseExistingLookups();
            await existingLookupsBarrier;
            return { data: null, error: null };
          }
          if (table === 'billing_customers' && operation === 'select') {
            return { data: { provider_customer_id: 'cus-existing' }, error: null };
          }
          return { data: null, error: null };
        }),
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          return Promise.resolve({ error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  return { supabase, calls };
}



function createCustomerRecoverySupabase() {
  let storedCustomerId: string | null = null;
  const calls: Array<{ table: string; operation: string; values?: unknown }> = [];
  const oldReservation = {
    id: 'reservation-old',
    provider_subscription_id: null,
    provider_customer_id: null,
    status: 'pending',
    plan_key: 'essencial',
    billing_type: 'PIX',
    next_due_date: '2026-12-24',
    metadata: {
      checkoutResult: 'customer_creation_unknown',
      checkoutReservation: true,
      externalReference: 'copiloto:user-recovery-001:essencial',
    },
  };

  const supabase = {
    from(table: string) {
      let operation = 'select';
      let values: unknown;
      const query: any = {
        select() { calls.push({ table, operation: 'select' }); return query; },
        eq() { return query; },
        in() { return query; },
        order() { return query; },
        limit() { return query; },
        insert(payload: unknown) {
          operation = 'insert';
          values = payload;
          calls.push({ table, operation, values });
          if (table === 'billing_customers') {
            storedCustomerId = (payload as { provider_customer_id?: string }).provider_customer_id ?? null;
          }
          return query;
        },
        update(payload: unknown) {
          operation = 'update';
          values = payload;
          calls.push({ table, operation, values });
          return query;
        },
        upsert(payload: unknown) {
          operation = 'upsert';
          values = payload;
          calls.push({ table, operation, values });
          return query;
        },
        single: vi.fn(async () => {
          if (table === 'billing_accounts' && operation === 'select') {
            return {
              data: {
                trial_ends_at: '2026-12-24T00:00:00.000Z',
                access_status: 'trial',
                current_subscription_id: null,
              },
              error: null,
            };
          }
          if (table === 'subscriptions' && operation === 'insert') {
            return { data: { id: 'reservation-new' }, error: null };
          }
          if (table === 'subscriptions' && operation === 'update') {
            return { data: { id: 'reservation-new' }, error: null };
          }
          return { data: null, error: null };
        }),
        maybeSingle: vi.fn(async () => {
          if (table === 'subscriptions' && operation === 'select') {
            return { data: oldReservation, error: null };
          }
          if (table === 'billing_customers' && operation === 'select') {
            return {
              data: storedCustomerId ? { provider_customer_id: storedCustomerId } : null,
              error: null,
            };
          }
          return { data: null, error: null };
        }),
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          return Promise.resolve({ error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  return { supabase, calls, getStoredCustomerId: () => storedCustomerId };
}

describe('GET/POST /api/billing/checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthenticatedUser.mockResolvedValue(null);
    mockIsValidCpfCnpj.mockReturnValue(true);
    mockGetMerchantDisclosure.mockReturnValue({ ready: true, missingFields: [], merchant: { legalName: 'Empresa Teste Ltda.', taxId: '529.982.247-25', address: 'Rua Teste, 100, Centro, São Paulo/SP, CEP 01000-000', contactEmail: 'juridico@example.com', supportContact: 'WhatsApp (11) 99999-9999' } });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns the public supplier identity and contract version without requiring a session', async () => {
    const req = { method: 'GET', headers: {} } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      ready: true,
      missingFields: [],
      merchant: {
        legalName: 'Empresa Teste Ltda.',
        taxId: '529.982.247-25',
        address: 'Rua Teste, 100, Centro, São Paulo/SP, CEP 01000-000',
        contactEmail: 'juridico@example.com',
        supportContact: 'WhatsApp (11) 99999-9999',
      },
      contractVersion: '2026-12-10-v1',
    });
    expect(res.headers['Cache-Control']).toBe('no-store, max-age=0');
    expect(mockGetAuthenticatedUser).not.toHaveBeenCalled();
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('returns missing supplier fields without inventing a legal identity', async () => {
    mockGetMerchantDisclosure.mockReturnValue({
      ready: false,
      merchant: null,
      missingFields: ['CPF ou CNPJ válido do fornecedor'],
    } as any);
    const req = { method: 'GET', headers: {} } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      ready: false,
      merchant: null,
      missingFields: ['CPF ou CNPJ válido do fornecedor'],
    });
    expect(mockGetAuthenticatedUser).not.toHaveBeenCalled();
  });

  it('rejects methods other than GET or POST before authenticating', async () => {
    const req = { method: 'DELETE', headers: {} } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toBe('GET, POST');
    expect(mockGetAuthenticatedUser).not.toHaveBeenCalled();
  });

  it('rejects a missing authenticated session before any billing access', async () => {
    const req = { method: 'POST', headers: {}, body: {} } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ ok: false, error: 'Sessão inválida ou expirada.' });
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('cancels only the authenticated user linked Asaas subscription and records the provider confirmation', async () => {
    const updates: Array<{ table: string; values: any }> = [];
    const mockSupabase = {
      from(table: string) {
        let payload: any;
        const query: any = {
          select() { return query; },
          eq() { return query; },
          maybeSingle: vi.fn(async () => {
            if (table === 'billing_accounts') {
              return { data: { current_subscription_id: 'local-subscription-1', trial_ends_at: '2026-12-24T00:00:00.000Z', access_status: 'active' }, error: null };
            }
            if (table === 'subscriptions') {
              return { data: { id: 'local-subscription-1', provider_subscription_id: 'asaas-subscription-1', status: 'active', current_period_end: '2026-12-20T00:00:00.000Z', metadata: { source: 'test' } }, error: null };
            }
            return { data: null, error: null };
          }),
          update(values: any) {
            payload = values;
            updates.push({ table, values });
            return query;
          },
          then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
            return Promise.resolve({ error: null }).then(resolve, reject);
          },
        };
        return query;
      },
    };
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase: mockSupabase,
      user: { id: 'user-1', email: 'test@example.com', created_at: '2026-11-24T00:00:00.000Z' },
    });
    mockAsaasRequest.mockResolvedValue({ id: 'asaas-subscription-1', status: 'INACTIVE' });

    const req = { method: 'POST', headers: {}, body: { action: 'cancel_subscription' } } as any;
    const res = createResponse();
    await handler(req, res);

    expect(mockAsaasRequest).toHaveBeenCalledWith('/subscriptions/asaas-subscription-1', { method: 'PUT', body: JSON.stringify({ status: 'INACTIVE' }) });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ ok: true, canceled: true });
    expect(updates).toHaveLength(1);
    expect(updates[0].table).toBe('subscriptions');
    expect(updates[0].values).toMatchObject({
      status: 'canceled',
      metadata: {
        source: 'test',
        cancellationProvider: 'asaas',
        cancellationRequestedBy: 'user-1',
        accessEndsAt: '2026-12-20T00:00:00.000Z',
      },
    });
  });

  it('does not call Asaas when the linked subscription has no provider ID', async () => {
    const mockSupabase = {
      from(table: string) {
        const query: any = {
          select() { return query; },
          eq() { return query; },
          maybeSingle: vi.fn(async () => table === 'billing_accounts'
            ? { data: { current_subscription_id: 'local-subscription-2' }, error: null }
            : { data: { id: 'local-subscription-2', provider_subscription_id: null, status: 'pending', metadata: {} }, error: null }),
          then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
            return Promise.resolve({ error: null }).then(resolve, reject);
          },
        };
        return query;
      },
    };
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase: mockSupabase,
      user: { id: 'user-2', email: 'test@example.com', created_at: '2026-11-24T00:00:00.000Z' },
    });
    const req = { method: 'POST', headers: {}, body: { action: 'cancel_subscription' } } as any;
    const res = createResponse();
    await handler(req, res);
    expect(res.statusCode).toBe(409);
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('rejects an unknown plan before querying billing tables or calling Asaas', async () => {
    const from = vi.fn();
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase: { from },
      user: {
        id: 'user-test-001',
        email: 'test@example.com',
        created_at: '2026-11-24T00:00:00.000Z',
      },
    });

    const req = {
      method: 'POST',
      headers: {},
      body: { planKey: 'unknown', billingType: 'PIX' },
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ ok: false, error: 'Plano selecionado inválido.' });
    expect(from).not.toHaveBeenCalled();
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('rejects unsupported billing methods before querying billing tables or calling Asaas', async () => {
    const from = vi.fn();
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase: { from },
      user: {
        id: 'user-test-001',
        email: 'test@example.com',
        created_at: '2026-11-24T00:00:00.000Z',
      },
    });

    const req = {
      method: 'POST',
      headers: {},
      body: { planKey: 'essencial', contractVersion: '2026-12-10-v1', contractAccepted: true, billingType: 'CREDIT_CARD', customerName: 'Cliente Teste', cpfCnpj: '52998224725' },
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      ok: false,
      error: 'Forma de pagamento inválida. Escolha Pix ou boleto.',
    });
    expect(from).not.toHaveBeenCalled();
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('rejects invalid customer documents before querying billing tables or calling Asaas', async () => {
    const from = vi.fn();
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase: { from },
      user: {
        id: 'user-test-001',
        email: 'test@example.com',
        created_at: '2026-11-24T00:00:00.000Z',
      },
    });
    mockIsValidCpfCnpj.mockReturnValue(false);

    const req = {
      method: 'POST',
      headers: {},
      body: { planKey: 'essencial', contractVersion: '2026-12-10-v1', contractAccepted: true, billingType: 'PIX', customerName: 'Cliente Teste', cpfCnpj: '12345678900' },
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      ok: false,
      error: 'Informe nome e CPF/CNPJ válidos para o cadastro de cobrança.',
    });
    expect(from).not.toHaveBeenCalled();
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('rejects checkout unless the user accepted the exact current contract version', async () => {
    const from = vi.fn();
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase: { from },
      user: {
        id: 'user-contract-consent-001',
        email: 'contract-consent@example.com',
        created_at: '2026-11-24T00:00:00.000Z',
      },
    });

    const req = {
      method: 'POST',
      headers: {},
      body: {
        planKey: 'essencial',
        billingType: 'PIX',
        customerName: 'Cliente Teste',
        cpfCnpj: '52998224725',
        contractAccepted: false,
        contractVersion: 'old-contract-version',
      },
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      ok: false,
      error: 'Leia e aceite a versão vigente do resumo contratual antes de contratar.',
    });
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('validates the Asaas account before creating a local billing reservation', async () => {
    const from = vi.fn();
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase: { from },
      user: {
        id: 'user-asaas-invalid-key',
        email: 'invalid-key@example.com',
        created_at: '2026-11-24T00:00:00.000Z',
      },
    });
    mockAsaasRequest.mockRejectedValue(
      new MockAsaasApiError('Asaas recusou a requisição: Invalid credentials', 401),
    );

    const req = {
      method: 'POST',
      headers: {},
      body: {
        planKey: 'essencial',
        contractVersion: '2026-12-10-v1',
        contractAccepted: true,
        billingType: 'PIX',
        customerName: 'Cliente Teste',
        cpfCnpj: '52998224725',
      },
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({
      ok: false,
      error: expect.stringContaining('HTTP 401'),
    });
    expect(mockAsaasRequest).toHaveBeenCalledTimes(1);
    expect(mockAsaasRequest).toHaveBeenCalledWith('/myAccount/status/');
    expect(from).not.toHaveBeenCalled();
  });

  it('serializes simultaneous checkouts before calling Asaas', async () => {
    const { supabase } = createConcurrentCheckoutSupabase();
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: {
        id: 'user-concurrent-001',
        email: 'concurrent@example.com',
        created_at: '2026-11-24T00:00:00.000Z',
      },
    });
    mockAsaasRequest.mockResolvedValue({
      id: 'asaas-subscription-1',
      status: 'PENDING',
      nextDueDate: '2026-12-24',
    });

    const makeRequest = () => ({
      method: 'POST',
      headers: {},
      body: {
        planKey: 'essencial',
        contractVersion: '2026-12-10-v1',
        contractAccepted: true,
        billingType: 'PIX',
        customerName: 'Cliente Concorrente',
        cpfCnpj: '52998224725',
      },
    } as any);

    const firstResponse = createResponse();
    const secondResponse = createResponse();
    await Promise.all([
      handler(makeRequest(), firstResponse),
      handler(makeRequest(), secondResponse),
    ]);

    expect([firstResponse.statusCode, secondResponse.statusCode].sort()).toEqual([201, 409]);
    expect(mockAsaasRequest).toHaveBeenCalledTimes(3);
    expect(mockAsaasRequest.mock.calls.filter(([path]) => path === '/myAccount/status/')).toHaveLength(2);
    expect(mockAsaasRequest.mock.calls.filter(([path]) => path === '/subscriptions')).toHaveLength(1);
    expect(mockAsaasRequest).toHaveBeenCalledWith('/subscriptions', expect.objectContaining({ method: 'POST' }));
    expect(mockAsaasRequest).not.toHaveBeenCalledWith('/customers', expect.anything());
  });

  it('recovers an ambiguous Asaas customer by exact CPF/CNPJ and account email without creating a duplicate customer', async () => {
    const { supabase, calls, getStoredCustomerId } = createCustomerRecoverySupabase();
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: {
        id: 'user-recovery-001',
        email: 'recovery@example.com',
        created_at: '2026-11-24T00:00:00.000Z',
      },
    });
    mockAsaasRequest.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path === '/myAccount/status/') return { status: 'ACTIVE' };
      if (path.startsWith('/customers?externalReference=')) return { data: [] };
      if (path.startsWith('/customers?cpfCnpj=')) return { data: [{ id: 'cus-recovered-001' }] };
      if (path === '/customers/cus-recovered-001') {
        return {
          id: 'cus-recovered-001',
          cpfCnpj: '529.982.247-25',
          email: 'RECOVERY@example.com',
          externalReference: null,
        };
      }
      if (path === '/subscriptions' && init?.method === 'POST') {
        return { id: 'sub-created-001', status: 'PENDING', nextDueDate: '2026-12-24' };
      }
      throw new Error(`Unexpected Asaas request: ${path}`);
    });

    const req = {
      method: 'POST',
      headers: {},
      body: {
        planKey: 'essencial',
        contractVersion: '2026-12-10-v1',
        contractAccepted: true,
        billingType: 'PIX',
        customerName: 'Cliente Recuperado',
        cpfCnpj: '52998224725',
      },
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(201);
    expect(res.body).toMatchObject({
      ok: true,
      subscriptionId: 'sub-created-001',
      planKey: 'essencial',
    });
    expect(getStoredCustomerId()).toBe('cus-recovered-001');
    expect(calls).toContainEqual(expect.objectContaining({
      table: 'billing_customers',
      operation: 'insert',
      values: expect.objectContaining({ provider_customer_id: 'cus-recovered-001' }),
    }));
    expect(mockAsaasRequest).not.toHaveBeenCalledWith('/customers', expect.objectContaining({ method: 'POST' }));
    expect(mockAsaasRequest).toHaveBeenCalledWith('/subscriptions', expect.objectContaining({ method: 'POST' }));
  });

});
