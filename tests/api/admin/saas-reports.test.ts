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

function createSupabase(options: { users?: any[]; adminMemberships?: any[] } = {}) {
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
        user_id: 'user-1',
        provider: 'asaas',
        provider_subscription_id: null,
        plan_key: 'pro',
        status: 'canceled',
        value: 39.9,
        billing_type: 'CREDIT_CARD',
        created_at: '2026-11-01T12:00:00.000Z',
        metadata: {},
      },
      {
        id: 'reservation',
        user_id: 'user-1',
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
        user_id: 'user-1',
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
        user_id: 'user-1',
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
        user_id: 'user-1',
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
        user_id: 'user-1',
        subscription_id: null,
        provider: 'asaas',
        provider_subscription_id: null,
        status: 'received',
        value: 5,
        net_value: 4.8,
        payment_date: '2026-12-01T13:00:00.000Z',
        created_at: '2026-12-01T12:00:00.000Z',
      },
    ],
    billing_accounts: [
      { user_id: 'user-1', access_status: 'trial', created_at: '2026-12-01T12:00:00.000Z' },
      { user_id: 'user-2', access_status: 'trial', created_at: '2026-11-01T12:00:00.000Z' },
    ],
    billing_customers: [
      { user_id: 'user-1', customer_name: 'Fausto', customer_email: 'fallback@example.com' },
      { user_id: 'user-2', customer_name: 'Cliente Teste', customer_email: 'cliente@example.com' },
    ],
    admin_memberships: options.adminMemberships ?? [
      { user_id: 'user-1', role: 'owner', is_active: true },
    ],
    saas_usage_consents: [
      { accepted_at: '2026-12-01T12:00:00.000Z', revoked_at: null },
    ],
  };

  const writes = { consents: [] as any[], events: [] as any[] };
  const supabase = {
    from(table: string) {
      const query: any = {
        select() { return query; },
        eq() { return query; },
        gte() { return query; },
        lt() { return query; },
        order() { return query; },
        range() { return query; },
        maybeSingle() { return Promise.resolve({ data: rows[table]?.[0] ?? null, error: null }); },
        upsert(value: any) { writes.consents.push(value); return Promise.resolve({ error: null }); },
        insert(value: any) { writes.events.push(value); return Promise.resolve({ error: null }); },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          return Promise.resolve({ data: rows[table] || [], error: null }).then(resolve, reject);
        },
      };
      return query;
    },
    auth: {
      getUser: vi.fn(async (token: string) => token === 'valid-token'
        ? { data: { user: { id: 'user-1' } }, error: null }
        : { data: { user: null }, error: new Error('Invalid token') }),
      admin: {
        listUsers: vi.fn(async () => ({
          data: { users: options.users ?? [
            { id: 'user-1', email: 'fallback@example.com' },
            { id: 'user-2', email: 'two@example.com' },
          ] },
          error: null,
        })),
      },
    },
  };

  return Object.assign(supabase, { writes });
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
        reservations: 0,
        canceledCheckoutAttempts: 0,
        activeSubscriptions: 0,
        pendingSubscriptions: 1,
        mrr: 0,
        paymentsReceivedCount: 0,
        paymentsReceivedGross: 0,
        paymentsReceivedNet: 0,
        accountStatusCounts: { trial: 1, active: 0, expired: 0, past_due: 0, suspended: 0 },
      },
    });
    expect(res.body.subscriptions).toHaveLength(1);
    expect(res.body.subscriptions.map((item: any) => item.id)).toEqual(['sub-new']);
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


  it('excludes active admin staff and suppresses portfolio categories with fewer than five consenting customers', async () => {
    const makeOptIn = (id: string, classification: string, actualAtOrAbove80: boolean, actualBand: string, projectedAtOrAbove80: boolean) => ({
      id,
      email: id + '@private.invalid',
      user_metadata: {
        business_limit_monitor: {
          version: 1,
          year: 2027,
          classification,
          shareAggregate: true,
          actualAtOrAbove80,
          actualBand,
          projectedAtOrAbove80,
          // These individual fields must never be copied into the portfolio response.
          externalGrossRevenue: 987654.32,
          businessStartDate: '2027-01-01',
        },
      },
    });
    const users = [
      makeOptIn('mei-1', 'mei', true, 'atOrAbove100', true),
      makeOptIn('mei-2', 'mei', true, '90to99', true),
      makeOptIn('mei-3', 'mei', false, 'below60', false),
      makeOptIn('mei-4', 'mei', false, 'below60', true),
      makeOptIn('mei-5', 'mei', false, 'below60', false),
      makeOptIn('epp-1', 'epp', true, '90to99', true),
      makeOptIn('epp-2', 'epp', false, 'below60', false),
      makeOptIn('admin-owner', 'mei', true, 'atOrAbove100', true),
      makeOptIn('admin-support', 'epp', true, 'atOrAbove100', true),
    ];
    const adminMemberships = [
      { user_id: 'admin-owner', role: 'owner', is_active: true },
      { user_id: 'admin-support', role: 'support', is_active: true },
    ];
    mockGetAdminSupabase.mockReturnValue(createSupabase({ users, adminMemberships }));
    const res = createResponse();

    await handler({
      method: 'GET',
      headers: {},
      query: { view: 'usage', period: 'mensal', referenceDate: '2027-01-01' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body.businessLimitPortfolio).toMatchObject({
      year: 2027,
      optedInAccounts: 5,
      suppressed: false,
      suppressedClassifications: ['epp'],
      byClassification: {
        mei: {
          participants: 5,
          actualAtOrAbove80: 2,
          actualAtOrAbove100: 1,
          projectedAtOrAbove80: 3,
        },
        epp: {
          participants: 0,
          actualAtOrAbove80: 0,
          actualAtOrAbove100: 0,
          projectedAtOrAbove80: 0,
        },
      },
    });

    const portfolioJson = JSON.stringify(res.body.businessLimitPortfolio);
    expect(portfolioJson).not.toContain('mei-1');
    expect(portfolioJson).not.toContain('admin-owner');
    expect(portfolioJson).not.toContain('@private.invalid');
    expect(portfolioJson).not.toContain('externalGrossRevenue');
    expect(portfolioJson).not.toContain('businessStartDate');
    expect(portfolioJson).not.toContain('987654.32');
  });

  it('suppresses the entire portfolio when fewer than five customer accounts opted in', async () => {
    const users = ['one', 'two', 'three'].map((id) => ({
      id,
      email: id + '@private.invalid',
      user_metadata: {
        business_limit_monitor: {
          version: 1,
          year: 2027,
          classification: 'mei',
          shareAggregate: true,
          actualAtOrAbove80: true,
          actualBand: 'atOrAbove100',
          projectedAtOrAbove80: true,
        },
      },
    }));
    mockGetAdminSupabase.mockReturnValue(createSupabase({
      users: [
        ...users,
        {
          id: 'admin-only',
          email: 'admin-only@private.invalid',
          user_metadata: {
            business_limit_monitor: {
              version: 1,
              year: 2027,
              classification: 'mei',
              shareAggregate: true,
              actualAtOrAbove80: true,
              actualBand: 'atOrAbove100',
              projectedAtOrAbove80: true,
            },
          },
        },
      ],
      adminMemberships: [{ user_id: 'admin-only', role: 'owner', is_active: true }],
    }));
    const res = createResponse();

    await handler({
      method: 'GET',
      headers: {},
      query: { view: 'usage', period: 'mensal', referenceDate: '2027-01-01' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body.businessLimitPortfolio).toMatchObject({
      year: 2027,
      optedInAccounts: 0,
      suppressed: true,
      suppressedClassifications: ['autonomo', 'nanoempreendedor', 'mei', 'me', 'epp'],
      incompleteProfiles: 0,
      incompleteProfilesSuppressed: true,
      byClassification: {
        mei: {
          participants: 0,
          actualAtOrAbove80: 0,
          actualAtOrAbove100: 0,
          projectedAtOrAbove80: 0,
        },
      },
    });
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


describe('POST /api/admin/saas-reports telemetry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminSupabase.mockReturnValue(createSupabase());
  });

  it('rejects missing or invalid Bearer tokens', async () => {
    const missing = createResponse();
    await handler({ method: 'POST', headers: {}, body: { action: 'consent', accepted: true, consentVersion: 'saas-usage-v1' } } as any, missing as any);
    expect(missing.statusCode).toBe(401);

    const invalid = createResponse();
    await handler({ method: 'POST', headers: { authorization: 'Bearer invalid-token' }, body: { action: 'consent', accepted: true, consentVersion: 'saas-usage-v1' } } as any, invalid as any);
    expect(invalid.statusCode).toBe(401);
  });

  it('accepts an authenticated Bearer token and persists opt-in consent for that user', async () => {
    const supabase = createSupabase();
    mockGetAdminSupabase.mockReturnValue(supabase);
    const res = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer valid-token' },
      body: { action: 'consent', accepted: true, consentVersion: 'saas-usage-v1' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, accepted: true });
    expect(supabase.writes.consents).toEqual([expect.objectContaining({
      user_id: 'user-1',
      consent_version: 'saas-usage-v1',
      revoked_at: null,
    })]);
  });

  it('stores valid events and removes only markup and control characters from metadata', async () => {
    const supabase = createSupabase();
    mockGetAdminSupabase.mockReturnValue(supabase);
    const res = createResponse();

    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer valid-token' },
      body: {
        action: 'event',
        eventName: 'session_started',
        sessionId: '123e4567-e89b-42d3-a456-426614174000',
        metadata: {
          utm_source: 'Google\r\nAds',
          utm_medium: '<email>',
          field: 'vendas',
        },
      },
    } as any, res as any);

    expect(res.statusCode).toBe(202);
    expect(supabase.writes.events).toEqual([expect.objectContaining({
      user_id: 'user-1',
      event_name: 'session_started',
      metadata: {
        utm_source: 'GoogleAds',
        utm_medium: 'email',
        field: 'vendas',
      },
    })]);
  });
});
