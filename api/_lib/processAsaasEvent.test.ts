import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetAdminSupabase } = vi.hoisted(() => ({
  mockGetAdminSupabase: vi.fn(),
}));

vi.mock('./adminSupabase.js', () => ({
  getAdminSupabase: mockGetAdminSupabase,
}));

import { processAsaasEvent } from './processAsaasEvent';

const localSubscription = {
  id: 'local-sub-1',
  user_id: 'user-1',
  plan_key: 'essencial',
  provider_customer_id: 'cus-1',
};

function createSupabaseMock(subscriptionData = localSubscription, paymentData: unknown = null, rpcResult: string = 'applied') {
  const calls: Array<{ table: string; method: string; value?: unknown }> = [];
  const client = {
    rpc: vi.fn(async (name: string, args: unknown) => {
      calls.push({ table: 'rpc', method: name, value: args });
      return { data: rpcResult, error: null };
    }),
    from(table: string) {
      const query: any = {
        select(columns: string) {
          calls.push({ table, method: 'select', value: columns });
          return query;
        },
        eq(column: string, value: unknown) {
          calls.push({ table, method: 'eq', value: { column, value } });
          return query;
        },
        maybeSingle: vi.fn(async () => {
          calls.push({ table, method: 'maybeSingle' });
          if (table === 'subscriptions') return { data: subscriptionData, error: null };
          if (table === 'payments') return { data: paymentData, error: null };
          return { data: null, error: null };
        }),
        update(value: unknown) {
          calls.push({ table, method: 'update', value });
          return query;
        },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          return Promise.resolve({ error: null }).then(resolve, reject);
        },
        upsert: vi.fn(async (record: unknown, options: unknown) => {
          calls.push({ table, method: 'upsert', value: { record, options } });
          return { error: null };
        }),
      };
      return query;
    },
  };
  return { client, calls };
}

function paymentEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'evt-1',
    event: 'PAYMENT_CREATED',
    dateCreated: '2026-11-24T12:00:00.000Z',
    payment: {
      id: 'pay-1',
      subscription: 'asaas-sub-1',
      customer: 'cus-1',
      value: 19.9,
      dueDate: '2026-12-01',
      ...overrides,
    },
  };
}

describe('processAsaasEvent — validação e persistência de pagamentos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('acknowledges standalone payment events without subscription and never grants access', async () => {
    const { client, calls } = createSupabaseMock(null);
    mockGetAdminSupabase.mockReturnValue(client);

    await expect(processAsaasEvent({
      id: 'evt-standalone',
      event: 'PAYMENT_CREATED',
      dateCreated: '2026-11-30T20:34:56.000Z',
      payment: {
        id: 'pay-standalone',
        customer: 'cus-unrelated',
        value: 5,
        billingType: 'BOLETO',
        status: 'PENDING',
      },
    })).resolves.toBeUndefined();

    expect(calls.some((call) => call.table === 'rpc')).toBe(false);
    expect(calls.some((call) => call.method === 'upsert')).toBe(false);
  });

  it('rejeita data de pagamento inválida antes de consultar ou gravar o pagamento', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await expect(
      processAsaasEvent(paymentEvent({ paymentDate: 'data-invalida' })),
    ).rejects.toThrow('Data do pagamento inválida.');

    expect(calls.some((call) => call.table === 'payments')).toBe(false);
  });

  it('rejeita evento sem data de criação válida antes de fazer upsert', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await expect(
      processAsaasEvent({ ...paymentEvent(), dateCreated: 'data-invalida' }),
    ).rejects.toThrow('Data de criação do evento Asaas ausente ou inválida.');

    expect(calls.some((call) => call.method === 'upsert')).toBe(false);
  });

  it('ignora evento de assinatura mais antigo que o último evento processado', async () => {
    const existingSubscription = {
      ...localSubscription,
      status: 'active',
      metadata: { lastEventDate: '2026-11-24T12:00:00.000Z' },
    };
    const { client, calls } = createSupabaseMock(existingSubscription, null, 'ignored');
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({
      id: 'evt-old',
      event: 'SUBSCRIPTION_UPDATED',
      dateCreated: '2026-11-23T12:00:00.000Z',
      subscription: { id: 'asaas-sub-1', customer: 'cus-1', nextDueDate: '2026-12-01' },
    });

    expect(calls.some((call) => call.table === 'rpc' && call.method === 'apply_asaas_subscription_event')).toBe(true);
    expect(calls.some((call) => call.method === 'update')).toBe(false);
  });

  it('ignora evento de pagamento mais antigo que o último evento persistido', async () => {
    const previousPayment = {
      status: 'received',
      metadata: { lastEventDate: '2026-11-24T12:00:00.000Z' },
    };
    const { client, calls } = createSupabaseMock(localSubscription, previousPayment, 'ignored');
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({
      ...paymentEvent(),
      id: 'evt-old-payment',
      event: 'PAYMENT_CREATED',
      dateCreated: '2026-11-23T12:00:00.000Z',
    });

    expect(calls.some((call) => call.table === 'rpc' && call.method === 'apply_asaas_payment_event')).toBe(true);
    expect(calls.some((call) => call.method === 'upsert')).toBe(false);
    expect(calls.some((call) => call.method === 'update')).toBe(false);
  });

  it('suspende assinatura e acesso quando recebe reembolso', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({
      ...paymentEvent(),
      event: 'PAYMENT_REFUNDED',
    });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.method).toBe('apply_asaas_payment_event');
    expect(transaction?.value).toMatchObject({
      p_payment_status: 'refunded',
      p_subscription_id: 'local-sub-1',
      p_user_id: 'user-1',
      p_event_id: 'evt-1',
      p_event_name: 'PAYMENT_REFUNDED',
    });
    expect(calls.some((call) => call.table === 'payments' && call.method === 'upsert')).toBe(false);
    expect(calls.some((call) => call.table === 'subscriptions' && call.method === 'update')).toBe(false);
    expect(calls.some((call) => call.table === 'billing_accounts' && call.method === 'update')).toBe(false);
  });

  it('usa a transação atômica para eventos de assinatura cancelada', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({
      id: 'evt-cancel',
      event: 'SUBSCRIPTION_DELETED',
      dateCreated: '2026-11-24T12:00:00.000Z',
      subscription: { id: 'asaas-sub-1', customer: 'cus-1' },
    });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.method).toBe('apply_asaas_subscription_event');
    expect(transaction?.value).toMatchObject({
      p_provider_subscription_id: 'asaas-sub-1',
      p_provider_customer_id: 'cus-1',
      p_event_id: 'evt-cancel',
      p_event_name: 'SUBSCRIPTION_DELETED',
    });
    expect(calls.some((call) => call.method === 'update')).toBe(false);
  });

  it('propaga falha da transação de pagamento para permitir retry do webhook', async () => {
    const { client } = createSupabaseMock();
    client.rpc.mockResolvedValueOnce({ data: null, error: { message: 'transaction failed' } });
    mockGetAdminSupabase.mockReturnValue(client);

    await expect(processAsaasEvent(paymentEvent())).rejects.toThrow(
      'Falha na transação de pagamento e acesso: transaction failed',
    );
  });

  it('registra PAYMENT_CONFIRMED sem conceder acesso fora da regra transacional', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({
      ...paymentEvent(),
      event: 'PAYMENT_CONFIRMED',
      id: 'evt-confirmed',
      dateCreated: '2026-11-24T12:01:00.000Z',
    });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.method).toBe('apply_asaas_payment_event');
    expect(transaction?.value).toMatchObject({
      p_payment_status: 'confirmed',
      p_payment: { status: 'confirmed' },
      p_event_name: 'PAYMENT_CONFIRMED',
    });
    expect(calls.some((call) => call.method === 'update')).toBe(false);
    expect(calls.some((call) => call.method === 'upsert')).toBe(false);
  });

  it('usa o próximo vencimento sincronizado como fim do período quando o pagamento é antecipado', async () => {
    const subscription = { ...localSubscription, next_due_date: '2027-01-19' };
    const { client, calls } = createSupabaseMock(subscription);
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({
      ...paymentEvent({
        dueDate: '2026-12-19',
        paymentDate: '2026-12-04',
      }),
      event: 'PAYMENT_RECEIVED',
    });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.method).toBe('apply_asaas_payment_event');
    expect(transaction?.value).toMatchObject({
      p_period_start: '2026-12-04T00:00:00.000Z',
      p_period_end: '2027-01-19T00:00:00.000Z',
    });
  });

  it('persiste um pagamento válido com conflito idempotente por provedor e ID', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent(paymentEvent());

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.method).toBe('apply_asaas_payment_event');
    expect(transaction?.value).toMatchObject({
      p_payment: {
        provider: 'asaas',
        provider_payment_id: 'pay-1',
        user_id: 'user-1',
        subscription_id: 'local-sub-1',
        value: 19.9,
        status: 'pending',
      },
      p_payment_status: 'pending',
      p_event_id: 'evt-1',
    });
    expect(calls.some((call) => call.table === 'payments' && call.method === 'upsert')).toBe(false);
  });

  it('registra PAYMENT_DELETED como cancelamento da cobrança, sem confundir com cancelamento da assinatura', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({ ...paymentEvent(), event: 'PAYMENT_DELETED' });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.method).toBe('apply_asaas_payment_event');
    expect(transaction?.value).toMatchObject({
      p_payment_status: 'canceled',
      p_event_name: 'PAYMENT_DELETED',
    });
  });

  it('registra PAYMENT_RESTORED como cobrança pendente sem reativar acesso por si só', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({ ...paymentEvent(), event: 'PAYMENT_RESTORED' });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.value).toMatchObject({
      p_payment_status: 'pending',
      p_event_name: 'PAYMENT_RESTORED',
    });
  });

  it('registra espera da reversão de chargeback para permitir reconciliação posterior', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({
      ...paymentEvent(),
      event: 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL',
    });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.value).toMatchObject({
      p_payment_status: 'chargeback',
      p_event_name: 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL',
    });
  });

  it('não altera acesso enquanto o estorno está em processamento ou foi negado', async () => {
    for (const eventName of ['PAYMENT_REFUND_IN_PROGRESS', 'PAYMENT_REFUND_DENIED']) {
      const { client, calls } = createSupabaseMock();
      mockGetAdminSupabase.mockReturnValue(client);

      await processAsaasEvent({ ...paymentEvent(), event: eventName });

      expect(calls.some((call) => call.table === 'rpc')).toBe(false);
      expect(calls.some((call) => call.method === 'update' || call.method === 'upsert')).toBe(false);
    }
  });

  it('mantém a assinatura existente quando uma tentativa de pagamento falha', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({
      ...paymentEvent(),
      event: 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
    });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.value).toMatchObject({
      p_payment_status: 'failed',
      p_event_name: 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
    });
  });

  it('encaminha vencimento para a transação de inadimplência', async () => {
    const { client, calls } = createSupabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);

    await processAsaasEvent({ ...paymentEvent(), event: 'PAYMENT_OVERDUE' });

    const transaction = calls.find((call) => call.table === 'rpc');
    expect(transaction?.value).toMatchObject({
      p_payment_status: 'overdue',
      p_event_name: 'PAYMENT_OVERDUE',
    });
  });

});
