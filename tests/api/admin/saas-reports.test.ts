import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRequireAdmin, mockGetAdminSupabase } = vi.hoisted(() => ({
  mockRequireAdmin: vi.fn(),
  mockGetAdminSupabase: vi.fn(),
}));

vi.mock('../../../api/_lib/adminAuth.js', () => ({ requireAdmin: mockRequireAdmin }));
vi.mock('../../../api/_lib/adminSupabase.js', () => ({ getAdminSupabase: mockGetAdminSupabase }));

import handler from '../../../api/admin/saas-reports';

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

function createSupabase() {
  const rows: Record<string, any[]> = {
    subscriptions: [
      {
        id: 'sub-new',
        user_id: 'user-1',
        provider: 'asaas',
        provider_subscription_id: 'asaas-sub-1',
        plan_key: 'essencial',
        status: 'active',
        value: 19.9,
        billing_type: 'PIX',
        created_at: '2026-12-01T12:00:00.000Z',
        metadata: {},
      },
      {
        id: 'sub-old',
        user_id: 'user-2',
        provider: 'asaas',
        provider_subscription_id: 'asaas-sub-2',
        plan_key: 'pro',
        status: 'active',
        value: 39.9,
        billing_type: 'CREDIT_CARD',
        created_at: '2026-11-01T12:00:00.000Z',
        metadata: {},
      },
      {
        id: 'reservation',
        user_id: 'user-3',
        provider: 'asaas',
        provider_subscription_id: null,
        plan_key: 'profissional',
        status: 'pending',
        value: 29.9,
        created_at: '2026-12-01T12:00:00.000Z',
        metadata: { checkoutReservation: true },
      },
      {
        id: 'sub-pending-new',
        user_id: 'user-4',
        provider: 'asaas',
        provider_subscription_id: 'asaas-sub-pending',
        plan_key: 'essencial',
        status: 'pending',
        value: 19.9,
        billing_type: 'PIX',
        created_at: '2026-12-02T12:00:00.000Z',
        metadata: { checkoutReservation: false },
      },
      {
        id: 'canceled-checkout-without-customer',
        user_id: 'user-5',
        provider: 'asaas',
        provider_subscription_id: null,
        plan_key: 'essencial',
        status: 'canceled',
        value: 19.9,
        billing_type: 'PIX',
        created_at: '2026-11-30T10:00:00.000Z',
        metadata: { checkoutReservation: false, checkoutResult: 'customer_recovered_by_document_before_retry' },
      },
      {
        id: 'canceled-checkout-reservation',
        user_id: 'user-6',
        provider: 'asaas',
        provider_subscription_id: null,
        plan_key: 'essencial',
        status: 'canceled',
        value: 19.9,
        billing_type: 'PIX',
        created_at: '2026-11-30T11:00:00.000Z',
        metadata: { checkoutReservation: true },
      },
    ],
    payments: [
      {
        id: 'payment-1',
        user_id: 'user-1',
        subscription_id: 'sub-new',
        provider: 'asaas',
        status: 'received',
        value: 19.9,
        net_value: 19.3,
        payment_date: '2026-12-01T13:00:00.000Z',
        created_at: '2026-12-01T12:00:00.000Z',
      },
    ],
    billing_accounts: [
      { user_id: 'user-1', access_status: 'active', created_at: '2026-12-01T12:00:00.000Z' },
      { user_id: 'user-2', access_status: 'trial', created_at: '2026-11-01T12:00:00.000Z' },
    ],
    billing_customers: [
      { user_id: 'user-1', customer_name: 'Cliente Teste', customer_email: 'cliente@example.com' },
    ],
  };

  const supabase = {
    from(table: string) {
      const query: any = {
        select() { return query; },
        eq() { return query; },
        order() { return query; },
        range() { return query; },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          return Promise.resolve({ data: rows[table] || [], error: null }).then(resolve, reject);
        },
      };
      return query;
    },
    auth: {
      admin: {
        listUsers: vi.fn(async () => ({
          data: { users: [{ id: 'user-1', email: 'fallback@example.com' }, { id: 'user-2', email: 'two@example.com' }] },
          error: null,
        })),
      },
    },
  };

  return supabase;
}

describe('GET /api/admin/saas-reports', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({ ok: true, userId: 'owner-1', role: 'owner' });
    mockGetAdminSupabase.mockReturnValue(createSupabase());
  });

  it('rejects methods other than GET before admin or database access', async () => {
    const res = createResponse();
    await handler({ method: 'DELETE', headers: {} } as any, res as any);
    expect(res.statusCode).toBe(405);
    expect(mockRequireAdmin).not.toHaveBeenCalled();
    expect(mockGetAdminSupabase).not.toHaveBeenCalled();
  });

  it('rejects non-owner requests before reading commercial data', async () => {
    mockRequireAdmin.mockResolvedValue({ ok: false, status: 403, error: 'Acesso negado.' });
    const res = createResponse();
    await handler({
      method: 'GET',
      headers: {},
      query: { period: 'semanal', referenceDate: '2026-12-02' },
    } as any, res as any);
    expect(res.statusCode).toBe(403);
    expect(mockGetAdminSupabase).not.toHaveBeenCalled();
  });

  it('returns real subscription and payment aggregates and excludes checkout reservations from contracts', async () => {
    const res = createResponse();
    await handler({
      method: 'GET',
      headers: {},
      query: { period: 'mensal', referenceDate: '2026-12-01' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      source: 'supabase_server',
      summary: {
        registeredClients: 2,
        newAccounts: 1,
        newSubscriptions: 2,
        newSubscriptionValue: 39.8,
        plans: { essencial: 2, profissional: 0, pro: 0 },
        reservations: 1,
        canceledCheckoutAttempts: 2,
        activeSubscriptions: 2,
        pendingSubscriptions: 1,
        mrr: 59.8,
        paymentsReceivedCount: 1,
        paymentsReceivedGross: 19.9,
        paymentsReceivedNet: 19.3,
      },
    });
    expect(res.body.subscriptions).toHaveLength(2);
    expect(res.body.subscriptions.map((item: any) => item.id)).toEqual([
      'sub-pending-new',
      'sub-new',
    ]);
    expect(res.body.subscriptions.find((item: any) => item.id === 'sub-new')).toMatchObject({
      customerName: 'Cliente Teste',
      customerEmail: 'cliente@example.com',
      planName: 'Essencial',
      providerSubscriptionId: 'asaas-sub-1',
      latestPayment: { status: 'received', value: 19.9 },
    });
    expect(res.body.subscriptions.every((item: any) => Boolean(item.providerSubscriptionId))).toBe(true);
    expect(res.body.completeness.complete).toBe(true);
  });

  it('rejects an invalid reference date', async () => {
    const res = createResponse();
    await handler({
      method: 'GET',
      headers: {},
      query: { period: 'mensal', referenceDate: '2026-02-30' },
    } as any, res as any);
    expect(res.statusCode).toBe(400);
  });
});
