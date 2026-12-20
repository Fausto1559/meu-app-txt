
describe('Asaas webhook processing lease duration', () => {
  const now = Date.parse('2026-11-24T20:00:00.000Z');

  it('does not treat a 14m59s processing lease as stale', () => {
    const leaseOrigin = new Date(now - (14 * 60 + 59) * 1000).toISOString();
    expect(isWebhookProcessingLeaseStale(leaseOrigin, now)).toBe(false);
  });

  it('treats a processing lease as stale at exactly 15 minutes', () => {
    const leaseOrigin = new Date(now - 15 * 60 * 1000).toISOString();
    expect(isWebhookProcessingLeaseStale(leaseOrigin, now)).toBe(true);
  });

  it('keeps an invalid timestamp non-reclaimable instead of stealing its lease', () => {
    expect(isWebhookProcessingLeaseStale('not-a-date', now)).toBe(false);
  });
});

import { createServer } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetAdminSupabase, mockProcessAsaasEvent } = vi.hoisted(() => ({
  mockGetAdminSupabase: vi.fn(),
  mockProcessAsaasEvent: vi.fn(),
}));

vi.mock('../../api/_lib/adminSupabase.js', () => ({
  getAdminSupabase: mockGetAdminSupabase,
}));

vi.mock('../../api/_lib/processAsaasEvent.js', () => ({
  processAsaasEvent: mockProcessAsaasEvent,
}));

import handler, { isWebhookProcessingLeaseStale } from '../../api/webhook';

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


function createWebhookDatabaseMock(finalizationLost = false) {
  let maybeSingleCalls = 0;
  const operations: Array<{
    table: string;
    operation: string;
    payload?: Record<string, unknown>;
    filters: Array<[string, unknown]>;
  }> = [];

  const client = {
    from(table: string) {
      let operation = 'select';
      let payload: Record<string, unknown> | undefined;
      const filters: Array<[string, unknown]> = [];
      const query: any = {
        insert(value: Record<string, unknown>) {
          operation = 'insert';
          payload = value;
          return query;
        },
        update(value: Record<string, unknown>) {
          operation = 'update';
          payload = value;
          return query;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return query;
        },
        in(column: string, value: unknown) {
          filters.push([column, value]);
          return query;
        },
        is(column: string, value: unknown) {
          filters.push([column, value]);
          return query;
        },
        select() {
          return query;
        },
        maybeSingle: vi.fn(async () => {
          maybeSingleCalls += 1;
          operations.push({ table, operation, payload, filters: [...filters] });
          if (finalizationLost && maybeSingleCalls === 2) {
            return { data: null, error: null };
          }
          return { data: { id: 'webhook-row-1' }, error: null };
        }),
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          operations.push({ table, operation, payload, filters: [...filters] });
          return Promise.resolve({ error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  return { client, operations };
}

function createDuplicateWebhookDatabaseMock(existingEvent: Record<string, unknown>) {
  let maybeSingleCalls = 0;
  const operations: Array<{
    operation: string;
    payload?: Record<string, unknown>;
    filters: Array<[string, unknown]>;
  }> = [];

  const client = {
    from() {
      let operation = 'select';
      let payload: Record<string, unknown> | undefined;
      const filters: Array<[string, unknown]> = [];
      const query: any = {
        insert(value: Record<string, unknown>) {
          operation = 'insert';
          payload = value;
          return query;
        },
        update(value: Record<string, unknown>) {
          operation = 'update';
          payload = value;
          return query;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return query;
        },
        in(column: string, value: unknown) {
          filters.push([column, value]);
          return query;
        },
        is(column: string, value: unknown) {
          filters.push([column, value]);
          return query;
        },
        select() {
          return query;
        },
        maybeSingle: vi.fn(async () => {
          operations.push({ operation, payload, filters: [...filters] });
          maybeSingleCalls += 1;
          if (operation === 'select') return { data: existingEvent, error: null };
          return { data: { id: 'webhook-row-duplicate-1' }, error: null };
        }),
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          operations.push({ operation, payload, filters: [...filters] });
          return Promise.resolve({
            error: { code: '23505', message: 'duplicate event key' },
          }).then(resolve, reject);
        },
      };
      return query;
    },
  };

  return { client, operations, maybeSingleCalls: () => maybeSingleCalls };
}

describe('POST /api/webhook', () => {
  beforeEach(() => {
    vi.stubEnv('ASAAS_WEBHOOK_TOKEN', '0123456789abcdef0123456789abcdef');
    vi.stubEnv('SUPABASE_URL', 'https://eerqeimqzkgdpvutjfhm.supabase.co');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test_only_not_a_real_key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    mockGetAdminSupabase.mockReset();
    mockProcessAsaasEvent.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects methods other than POST', async () => {
    const req = { method: 'GET', headers: {} } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toBe('POST');
    expect(mockGetAdminSupabase).not.toHaveBeenCalled();
  });

  it('fails closed when the server-side webhook configuration is absent', async () => {
    vi.stubEnv('SUPABASE_SECRET_KEY', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');

    const req = { method: 'POST', headers: {} } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({
      ok: false,
      error: 'Webhook Asaas ainda não configurado no servidor.',
    });
    expect(mockGetAdminSupabase).not.toHaveBeenCalled();
  });

  it('rejects an invalid Asaas access token before accessing the database', async () => {
    const req = {
      method: 'POST',
      headers: { 'asaas-access-token': 'wrong-token' },
      body: { id: 'evt-1', event: 'PAYMENT_CONFIRMED', payment: { id: 'pay-1' } },
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ ok: false, error: 'Unauthorized' });
    expect(mockGetAdminSupabase).not.toHaveBeenCalled();
  });

  it('rejects malformed payloads before writing an event', async () => {
    const supabase = { from: vi.fn() };
    mockGetAdminSupabase.mockReturnValue(supabase);

    const req = {
      method: 'POST',
      headers: { 'asaas-access-token': '0123456789abcdef0123456789abcdef' },
      body: [],
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ ok: false, error: 'Payload Asaas inválido.' });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('rejects unknown event families without persisting them', async () => {
    const supabase = { from: vi.fn() };
    mockGetAdminSupabase.mockReturnValue(supabase);

    const req = {
      method: 'POST',
      headers: { 'asaas-access-token': '0123456789abcdef0123456789abcdef' },
      body: { id: 'evt-1', event: 'CUSTOMER_UPDATED', subscription: { id: 'sub-1' } },
    } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      ok: false,
      error: 'Tipo de evento não compatível com o recurso recebido.',
    });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('finalizes only the processing lease acquired by this delivery', async () => {
    const { client, operations } = createWebhookDatabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);
    mockProcessAsaasEvent.mockResolvedValue(undefined);

    const res = createResponse();
    await handler({
      method: 'POST',
      headers: { 'asaas-access-token': '0123456789abcdef0123456789abcdef' },
      body: {
        id: 'evt-lease-success',
        event: 'PAYMENT_CREATED',
        payment: { id: 'pay-lease-success' },
        dateCreated: '2026-11-24T12:00:00.000Z',
      },
    } as any, res);

    expect(res.statusCode).toBe(200);
    const updates = operations.filter((operation) => operation.operation === 'update');
    expect(updates).toHaveLength(2);
    const leaseTimestamp = updates[0].payload?.processing_started_at;
    expect(typeof leaseTimestamp).toBe('string');
    expect(updates[1].filters).toContainEqual(['processing_started_at', leaseTimestamp]);
  });

  it('releases a failed processing lease only when this delivery still owns it', async () => {
    const { client, operations } = createWebhookDatabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);
    mockProcessAsaasEvent.mockRejectedValue(new Error('simulated processing failure'));

    const res = createResponse();
    await handler({
      method: 'POST',
      headers: { 'asaas-access-token': '0123456789abcdef0123456789abcdef' },
      body: {
        id: 'evt-lease-failure',
        event: 'PAYMENT_CREATED',
        payment: { id: 'pay-lease-failure' },
        dateCreated: '2026-11-24T12:00:00.000Z',
      },
    } as any, res);

    expect(res.statusCode).toBe(500);
    const updates = operations.filter((operation) => operation.operation === 'update');
    expect(updates).toHaveLength(2);
    const leaseTimestamp = updates[0].payload?.processing_started_at;
    expect(typeof leaseTimestamp).toBe('string');
    expect(updates[1].filters).toContainEqual(['processing_started_at', leaseTimestamp]);
  });


  it('does not report success when a newer execution owns the processing lease', async () => {
    const { client, operations } = createWebhookDatabaseMock(true);
    mockGetAdminSupabase.mockReturnValue(client);
    mockProcessAsaasEvent.mockResolvedValue(undefined);

    const res = createResponse();
    await handler({
      method: 'POST',
      headers: { 'asaas-access-token': '0123456789abcdef0123456789abcdef' },
      body: {
        id: 'evt-lease-lost',
        event: 'PAYMENT_CREATED',
        payment: { id: 'pay-lease-lost' },
        dateCreated: '2026-11-24T12:00:00.000Z',
      },
    } as any, res);

    expect(res.statusCode).toBe(202);
    expect(res.body).toMatchObject({
      ok: true,
      persisted: true,
      processed: false,
      processing: true,
    });
    const updates = operations.filter((operation) => operation.operation === 'update');
    expect(updates[1].filters).toContainEqual([
      'processing_started_at',
      updates[0].payload?.processing_started_at,
    ]);
  });

  it('returns retryable 500 when event persistence fails after database processing starts', async () => {
    const supabase = {
      from: vi.fn(() => ({
        insert: vi.fn(() => ({
          then(resolve: (value: unknown) => unknown) {
            return Promise.resolve({
              error: { code: '08006', message: 'temporary database connection failure' },
            }).then(resolve);
          },
        })),
      })),
    };
    mockGetAdminSupabase.mockReturnValue(supabase);

    const res = createResponse();
    await handler({
      method: 'POST',
      headers: { 'asaas-access-token': '0123456789abcdef0123456789abcdef' },
      body: {
        id: 'evt-db-unavailable',
        event: 'PAYMENT_CREATED',
        payment: { id: 'pay-db-unavailable' },
      },
    } as any, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({ ok: false, retryable: true });
  });

});

describe('POST /api/webhook over a real local HTTP socket', () => {
  beforeEach(() => {
    vi.stubEnv('ASAAS_WEBHOOK_TOKEN', '0123456789abcdef0123456789abcdef');
    vi.stubEnv('SUPABASE_URL', 'https://eerqeimqzkgdpvutjfhm.supabase.co');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test_only_not_a_real_key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    mockGetAdminSupabase.mockReset();
    mockProcessAsaasEvent.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('receives a JSON POST over TCP, authenticates, persists and processes one Asaas event', async () => {
    const { client, operations } = createWebhookDatabaseMock();
    mockGetAdminSupabase.mockReturnValue(client);
    mockProcessAsaasEvent.mockResolvedValue(undefined);

    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const raw = Buffer.concat(chunks).toString('utf8');
      (request as any).body = raw ? JSON.parse(raw) : {};
      const adapter: any = {
        statusCode: 200,
        setHeader(name: string, value: unknown) { response.setHeader(name, String(value)); },
        status(code: number) { this.statusCode = code; return this; },
        json(payload: unknown) {
          response.statusCode = this.statusCode;
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(payload));
          return this;
        },
      };
      await handler(request as any, adapter);
    });

    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('HTTP test server did not bind a TCP port');
      const response = await fetch('http://127.0.0.1:' + address.port + '/api/webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'asaas-access-token': '0123456789abcdef0123456789abcdef',
        },
        body: JSON.stringify({
          id: 'evt-real-http-socket',
          event: 'PAYMENT_CREATED',
          dateCreated: '2026-12-17T14:00:00.000Z',
          payment: { id: 'pay-http-socket' },
        }),
      });
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toMatchObject({
        ok: true, received: true, duplicate: false, persisted: true,
        processed: true, id: 'evt-real-http-socket',
      });
      expect(mockProcessAsaasEvent).toHaveBeenCalledOnce();
      expect(mockProcessAsaasEvent).toHaveBeenCalledWith(expect.objectContaining({ id: 'evt-real-http-socket' }));
      expect(operations.filter(item => item.operation === 'insert')).toHaveLength(1);
      expect(operations.filter(item => item.operation === 'update')).toHaveLength(2);
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
});

describe('POST /api/webhook duplicate idempotency', () => {
  beforeEach(() => {
    vi.stubEnv('ASAAS_WEBHOOK_TOKEN', '0123456789abcdef0123456789abcdef');
    vi.stubEnv('SUPABASE_URL', 'https://eerqeimqzkgdpvutjfhm.supabase.co');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test_only_not_a_real_key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    mockGetAdminSupabase.mockReset();
    mockProcessAsaasEvent.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const payload = {
    id: 'evt-duplicate-test',
    event: 'PAYMENT_CREATED',
    payment: { id: 'pay-duplicate-test' },
    dateCreated: '2026-12-03T12:00:00.000Z',
  };

  function request() {
    return {
      method: 'POST',
      headers: { 'asaas-access-token': '0123456789abcdef0123456789abcdef' },
      body: payload,
    } as any;
  }

  it('acknowledges an already processed event without processing it again', async () => {
    const { client } = createDuplicateWebhookDatabaseMock({
      payload,
      processing_status: 'processed',
      attempts: 1,
      processing_started_at: null,
      received_at: '2026-12-03T11:59:00.000Z',
    });
    mockGetAdminSupabase.mockReturnValue(client);

    const res = createResponse();
    await handler(request(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ ok: true, duplicate: true, processed: true, id: payload.id });
    expect(mockProcessAsaasEvent).not.toHaveBeenCalled();
  });

  it('returns 202 for a duplicate whose processing lease is still active', async () => {
    const { client, operations } = createDuplicateWebhookDatabaseMock({
      payload,
      processing_status: 'processing',
      attempts: 1,
      processing_started_at: new Date(Date.now() - 30_000).toISOString(),
      received_at: new Date(Date.now() - 31_000).toISOString(),
    });
    mockGetAdminSupabase.mockReturnValue(client);

    const res = createResponse();
    await handler(request(), res);

    expect(res.statusCode).toBe(202);
    expect(res.body).toMatchObject({ ok: true, duplicate: true, processing: true, id: payload.id });
    expect(operations.filter((item) => item.operation === 'update')).toHaveLength(0);
    expect(mockProcessAsaasEvent).not.toHaveBeenCalled();
  });

  it('reclaims a stale duplicate lease and processes the stored payload once', async () => {
    const previousLease = new Date(Date.now() - 16 * 60_000).toISOString();
    const { client, operations } = createDuplicateWebhookDatabaseMock({
      payload,
      processing_status: 'processing',
      attempts: 4,
      processing_started_at: previousLease,
      received_at: previousLease,
    });
    mockGetAdminSupabase.mockReturnValue(client);
    mockProcessAsaasEvent.mockResolvedValue(undefined);

    const res = createResponse();
    await handler(request(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      received: false,
      duplicate: true,
      persisted: true,
      processed: true,
      id: payload.id,
    });
    expect(mockProcessAsaasEvent).toHaveBeenCalledOnce();
    expect(mockProcessAsaasEvent).toHaveBeenCalledWith(payload);
    const updates = operations.filter((item) => item.operation === 'update');
    expect(updates).toHaveLength(2);
    expect(updates[0].filters).toContainEqual(['processing_started_at', previousLease]);
    expect(updates[1].filters).toContainEqual(['processing_started_at', updates[0].payload?.processing_started_at]);
    expect(updates[0].payload?.attempts).toBe(5);
  });

  it('retries a previously failed duplicate while preserving attempt history', async () => {
    const { client, operations } = createDuplicateWebhookDatabaseMock({
      payload,
      processing_status: 'failed',
      attempts: 2,
      processing_started_at: null,
      received_at: '2026-12-03T11:59:00.000Z',
    });
    mockGetAdminSupabase.mockReturnValue(client);
    mockProcessAsaasEvent.mockResolvedValue(undefined);

    const res = createResponse();
    await handler(request(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ duplicate: true, processed: true });
    expect(mockProcessAsaasEvent).toHaveBeenCalledOnce();
    const claim = operations.find((item) => item.operation === 'update');
    expect(claim?.payload?.attempts).toBe(3);
    expect(claim?.filters).toContainEqual(['processing_status', ['failed']]);
  });
});
