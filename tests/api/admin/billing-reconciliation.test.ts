import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRequireAdmin, mockGetAdminSupabase, mockAsaasRequest, mockGetAsaasEnvironment, mockProcessAsaasEvent } = vi.hoisted(() => ({
  mockRequireAdmin: vi.fn(),
  mockGetAdminSupabase: vi.fn(),
  mockAsaasRequest: vi.fn(),
  mockGetAsaasEnvironment: vi.fn(),
  mockProcessAsaasEvent: vi.fn(),
}));

vi.mock('../../../api/_lib/adminAuth.js', () => ({ requireAdmin: mockRequireAdmin }));
vi.mock('../../../api/_lib/adminSupabase.js', () => ({ getAdminSupabase: mockGetAdminSupabase }));
vi.mock('../../../api/_lib/asaas.js', () => ({ asaasRequest: mockAsaasRequest, getAsaasEnvironment: mockGetAsaasEnvironment }));
vi.mock('../../../api/_lib/processAsaasEvent.js', () => ({ processAsaasEvent: mockProcessAsaasEvent }));

import handler from '../../../api/admin/billing-reconciliation';

const reservation = {
  id: 'reservation-1',
  user_id: 'user-1',
  provider_customer_id: null,
  provider_subscription_id: null,
  plan_key: 'essencial',
  status: 'pending',
  value: 19.9,
  billing_type: 'PIX',
  metadata: { checkoutReservation: true },
};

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

function createSupabase(
  maybeSingleResults: Record<string, Array<{ data: any; error: any }>> = {},
  listResults: Record<string, any[]> = {},
) {
  const writes: string[] = [];
  const readCounts: Record<string, number> = {};
  const supabase = {
    from(table: string) {
      const query: any = {
        select() { return query; },
        eq() { return query; },
        order() { return query; },
        limit() { return query; },
        update() { writes.push(table + '.update'); return query; },
        upsert() { writes.push(table + '.upsert'); return query; },
        maybeSingle: vi.fn(async () => {
          const index = readCounts[table] || 0;
          readCounts[table] = index + 1;
          return maybeSingleResults[table]?.[index] || { data: reservation, error: null };
        }),
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          return Promise.resolve({ data: listResults[table] || [], error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  return { supabase, writes };
}

describe('POST /api/admin/billing-reconciliation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({ user: { id: 'owner-1' }, role: 'owner' });
    mockGetAsaasEnvironment.mockReturnValue('sandbox');
    mockProcessAsaasEvent.mockResolvedValue(undefined);
    const { supabase } = createSupabase();
    mockGetAdminSupabase.mockReturnValue(supabase);
  });

  it('rejects methods other than GET and POST', async () => {
    const res = createResponse();
    await handler({ method: 'DELETE', headers: {} } as any, res as any);
    expect(res.statusCode).toBe(405);
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('blocks reconciliation outside Asaas Sandbox before querying or writing', async () => {
    mockGetAsaasEnvironment.mockReturnValue('production');
    const { supabase, writes } = createSupabase();
    mockGetAdminSupabase.mockReturnValue(supabase);
    const res = createResponse();

    await handler({
      method: 'POST',
      headers: {},
      body: { reservationId: 'reservation-1' },
    } as any, res as any);

    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ ok: false });
    expect(mockAsaasRequest).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('rejects malformed reservation IDs before querying Asaas', async () => {
    const res = createResponse();
    await handler({
      method: 'POST',
      headers: {},
      body: { reservationId: '' },
    } as any, res as any);
    expect(res.statusCode).toBe(400);
    expect(mockAsaasRequest).not.toHaveBeenCalled();
  });

  it('does not choose automatically when multiple exact Asaas customers match', async () => {
    const { supabase, writes } = createSupabase();
    mockGetAdminSupabase.mockReturnValue(supabase);
    mockAsaasRequest.mockResolvedValue({
      data: [
        { id: 'cus-1', externalReference: 'user-1', name: 'Cliente Um', email: 'um@example.com' },
        { id: 'cus-2', externalReference: 'user-1', name: 'Cliente Dois', email: 'dois@example.com' },
      ],
    });

    const res = createResponse();
    await handler({
      method: 'POST',
      headers: {},
      body: { reservationId: 'reservation-1' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      reconciled: false,
      reason: 'multiple_customers_found',
      matches: 2,
    });
    expect(mockAsaasRequest).toHaveBeenCalledTimes(1);
    expect(writes).toEqual([]);
  });

  it('preserves the reservation when no exact Asaas customer is found', async () => {
    mockAsaasRequest.mockResolvedValue({ data: [] });

    const res = createResponse();
    await handler({
      method: 'POST',
      headers: {},
      body: { reservationId: 'reservation-1' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      reconciled: false,
      reason: 'customer_not_found',
      matches: 0,
    });
    expect(mockAsaasRequest).toHaveBeenCalledTimes(2);
  });

  it('lists pending Asaas subscriptions already linked to the provider even when the reservation flag is false', async () => {
    const linkedReservation = {
      ...reservation,
      provider_customer_id: 'cus-1',
      provider_subscription_id: 'sub-1',
      metadata: { checkoutReservation: false },
    };
    const { supabase } = createSupabase({}, { subscriptions: [linkedReservation] });
    mockGetAdminSupabase.mockReturnValue(supabase);

    const res = createResponse();
    await handler({ method: 'GET', headers: {} } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      reservations: [{ id: 'reservation-1', planKey: 'essencial', providerSubscriptionLinked: true }],
    });
  });

  it('reconciles an existing RECEIVED subscription payment through the locally linked customer ID when the external customer search has no exact match', async () => {
    const linkedReservation = {
      ...reservation,
      provider_customer_id: 'cus-1',
      provider_subscription_id: 'sub-1',
      metadata: { checkoutReservation: false },
    };
    const { supabase } = createSupabase({
      subscriptions: [
        { data: linkedReservation, error: null },
        { data: { id: 'reservation-1' }, error: null },
        { data: { id: 'reservation-1', status: 'active' }, error: null },
      ],
      billing_accounts: [
        { data: { user_id: 'user-1' }, error: null },
        { data: { access_status: 'active', current_subscription_id: 'reservation-1' }, error: null },
      ],
      payments: [
        { data: { provider_payment_id: 'pay-existing', status: 'received' }, error: null },
      ],
    });
    mockGetAdminSupabase.mockReturnValue(supabase);
    const paidPayment = {
      id: 'pay-existing',
      customer: 'cus-1',
      subscription: 'sub-1',
      externalReference: 'copiloto:user-1:essencial',
      status: 'RECEIVED',
      value: 19.9,
      billingType: 'PIX',
      dateCreated: '2026-12-04T18:00:00.000Z',
      paymentDate: '2026-12-04',
    };
    mockAsaasRequest
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({
        data: [{
          id: 'sub-1',
          customer: 'cus-1',
          externalReference: 'copiloto:user-1:essencial',
          status: 'ACTIVE',
          value: 19.9,
          billingType: 'PIX',
        }],
      })
      .mockResolvedValueOnce({
        id: 'cus-1',
        name: 'Cliente',
        email: 'cliente@example.com',
      })
      .mockResolvedValueOnce({ data: [paidPayment], totalCount: 1 })
      .mockResolvedValueOnce({ data: [paidPayment], totalCount: 1 });

    const res = createResponse();
    await handler({
      method: 'POST',
      headers: {},
      body: { reservationId: 'reservation-1' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ ok: true, paymentReconciled: true, accessActivated: true });
    expect(mockProcessAsaasEvent).toHaveBeenCalledWith(expect.objectContaining({
      event: 'PAYMENT_RECEIVED',
      subscription: { id: 'sub-1', customer: 'cus-1' },
      payment: expect.objectContaining({ id: 'pay-existing', value: 19.9 }),
    }));
  });

  it('links an ACTIVE Asaas subscription without activating paid access before payment confirmation', async () => {
    const { supabase, writes } = createSupabase();
    mockGetAdminSupabase.mockReturnValue(supabase);
    mockAsaasRequest
      .mockResolvedValueOnce({
        data: [{ id: 'cus-1', externalReference: 'user-1', name: 'Synthetic Test', email: 'synthetic@example.invalid' }],
      })
      .mockResolvedValueOnce({
        data: [{
          id: 'sub-1',
          customer: 'cus-1',
          externalReference: 'copiloto:user-1:essencial',
          status: 'ACTIVE',
          value: 19.9,
          billingType: 'PIX',
          nextDueDate: '2026-12-24',
        }],
      });

    const res = createResponse();
    await handler({
      method: 'POST',
      headers: {},
      body: { reservationId: 'reservation-1' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      reconciled: true,
      subscriptionLinked: true,
      subscriptionStatus: 'pending',
      accessActivated: false,
    });
    expect(writes.some((write) => write.startsWith('subscriptions.update'))).toBe(true);
    expect(writes.some((write) => write.startsWith('billing_accounts.update'))).toBe(true);
  });
});
