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
        status: 'pending',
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
        user_id: 'user-2',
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
        user_id: 'user-2',
        provider: 'asaas',
        provider_subscription_id: null,
        plan_key: 'essencial',
        status: 'pending',
        value: 19.9,
        billing_type: 'PIX',
        created_at: '2026-12-02T12:00:00.000Z',
        metadata: { checkoutReservation: false },
      },
      {
        id: 'canceled-checkout-without-customer',
        user_id: 'user-2',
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
        user_id: 'user-2',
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
        provider_subscription_id: 'asaas-sub-1',
        status: 'pending',
        value: 19.9,
        net_value: null,
        due_date: '2026-12-19',
        payment_date: null,
        created_at: '2026-12-01T12:00:00.000Z',
      },
      {
        id: 'payment-2',
        user_id: 'user-2',
        subscription_id: 'sub-old',
        provider: 'asaas',
        status: 'received',
        value: 19.9,
        net_value: 19.3,
        payment_date: '2026-11-01T13:00:00.000Z',
        created_at: '2026-11-01T12:00:00.000Z',
      },
    ],
    billing_accounts: [
      { user_id: 'user-1', access_status: 'active', created_at: '2026-12-01T12:00:00.000Z' },
      { user_id: 'user-2', access_status: 'trial', created_at: '2026-11-01T12:00:00.000Z' },
    ],
    billing_customers: [
      { user_id: 'user-1', customer_name: 'Fausto', customer_email: 'fallback@example.com' },
      { user_id: 'user-2', customer_name: 'Cliente Teste', customer_email: 'cliente@example.com' },
    ],
    admin_memberships: [
      { user_id: 'user-1', role: 'owner', is_active: true },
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
        registeredClients: 1,
        newAccounts: 0,
        newSubscriptions: 1,
        newSubscriptionValue: 19.9,
        plans: { essencial: 1, profissional: 0, pro: 0 },
        reservations: 1,
        canceledCheckoutAttempts: 2,
        activeSubscriptions: 1,
        pendingSubscriptions: 1,
        mrr: 39.9,
        paymentsReceivedCount: 0,
        paymentsReceivedGross: 0,
        paymentsReceivedNet: 0,
        accountStatusCounts: { trial: 1, active: 0, expired: 0, past_due: 0, suspended: 0 },
      },
    });
    expect(res.body.subscriptions).toHaveLength(1);
    expect(res.body.subscriptions.map((item: any) => item.id)).toEqual(['sub-pending-new']);
    expect(res.body.subscriptions.some((item: any) => item.id === 'sub-new')).toBe(false);
    expect(res.body.subscriptions[0]).toMatchObject({
      customerName: 'Fausto',
      customerEmail: 'fallback@example.com',
      planName: 'Essencial',
      status: 'pending',
      providerSubscriptionId: 'asaas-sub-1',
      latestPayment: {
        status: 'pending',
        value: 19.9,
        dueDate: '2026-12-19',
        paymentDate: null,
      },
    });
    expect(res.body.subscriptions.every((item: any) => Boolean(item.providerSubscriptionId))).toBe(true);
    expect(res.body.completeness.complete).toBe(true);
    expect(res.body.completeness.counts.adminMemberships).toBe(1);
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
