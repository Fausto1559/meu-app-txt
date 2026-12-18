import { afterEach, describe, expect, it, vi } from 'vitest';

const { mockGetAuthenticatedUser } = vi.hoisted(() => ({
  mockGetAuthenticatedUser: vi.fn(),
}));

vi.mock('../../../api/_lib/userAuth.js', () => ({
  getAuthenticatedUser: mockGetAuthenticatedUser,
}));

import handler from '../../../api/billing/status';

type DeletionTestOptions = {
  subscriptions?: Array<Record<string, unknown>>;
  payments?: Array<Record<string, unknown>>;
  subscriptionError?: unknown;
  paymentError?: unknown;
  requestInsertError?: unknown;
  deleteUserError?: unknown;
  sessionRevocationError?: unknown;
  completionError?: unknown;
  evidenceFiles?: Array<{ storage_path: string }>;
  storageFiles?: string[];
  storageListError?: unknown;
  storageRemoveError?: unknown;
  lateStorageFileAfterDelete?: string;
  adminAuditRows?: Array<{ id: string; resource_id: string | null }>;
  adminAuditScrubError?: unknown;
  adminAuditVerifyError?: unknown;
  subscriptionMetadataScrubError?: unknown;
};

function createSupabaseMock(options: DeletionTestOptions = {}) {
  const operations: Array<Record<string, unknown>> = [];
  let requestCounter = 0;
  let evidenceRows = [...(options.evidenceFiles ?? [])];
  const storageFiles = [...(options.storageFiles ?? [])];
  const adminAuditRows = (options.adminAuditRows ?? []).map((row) => ({ ...row }));
  const subscriptionRows = (options.subscriptions ?? []).map((row) => ({
    ...row,
    metadata: row.metadata && typeof row.metadata === 'object' ? { ...(row.metadata as Record<string, unknown>) } : row.metadata,
  }));

  const supabase = {
    auth: {
      admin: {
        signOut: vi.fn(async (token: string, scope: string) => {
          operations.push({ table: 'auth.sessions', operation: 'signOut', token, scope });
          return { data: null, error: options.sessionRevocationError ?? null };
        }),
        deleteUser: vi.fn(async (userId: string) => {
          operations.push({ table: 'auth.users', operation: 'deleteUser', userId });
          if (!options.deleteUserError) {
            evidenceRows = [];
            if (options.lateStorageFileAfterDelete) storageFiles.push(options.lateStorageFileAfterDelete);
          }
          return { data: options.deleteUserError ? null : { user: { id: userId } }, error: options.deleteUserError ?? null };
        }),
      },
    },
    storage: {
      from(bucket: string) {
        return {
          async list(folder: string, parameters: Record<string, unknown>) {
            operations.push({ table: 'storage.objects', operation: 'list', bucket, folder, parameters });
            if (options.storageListError) return { data: null, error: options.storageListError };
            const prefix = `${folder}/`;
            const children = new Map<string, { name: string; id: string | null }>();
            for (const path of storageFiles) {
              if (!path.startsWith(prefix)) continue;
              const remainder = path.slice(prefix.length);
              if (!remainder) continue;
              const [name, ...rest] = remainder.split('/');
              if (rest.length > 0) children.set(name, { name, id: null });
              else children.set(name, { name, id: 'storage-object-id' });
            }
            return { data: [...children.values()], error: null };
          },
          async remove(paths: string[]) {
            operations.push({ table: 'storage.objects', operation: 'remove', bucket, paths: [...paths] });
            if (options.storageRemoveError) return { data: null, error: options.storageRemoveError };
            for (let index = storageFiles.length - 1; index >= 0; index -= 1) {
              if (paths.includes(storageFiles[index])) storageFiles.splice(index, 1);
            }
            return { data: [], error: null };
          },
        };
      },
    },
    from(table: string) {
      let operation = 'select';
      let payload: Record<string, unknown> | null = null;
      const filters: Array<[string, unknown]> = [];
      const query: any = {
        select(columns?: string) {
          if (operation !== 'insert' && operation !== 'update') operation = 'select';
          query.columns = columns;
          return query;
        },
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
        async single() {
          operations.push({ table, operation, payload, filters: [...filters] });
          if (table === 'privacy_deletion_requests' && operation === 'insert') {
            requestCounter += 1;
            return options.requestInsertError
              ? { data: null, error: options.requestInsertError }
              : { data: { id: `request-${requestCounter}` }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          operations.push({ table, operation, payload, filters: [...filters] });
          let result: unknown;
          if (table === 'subscriptions' && operation === 'select') {
            const externalReferenceFilter = filters.find(([column]) => column === 'metadata->>externalReference')?.[1];
            const rows = externalReferenceFilter === undefined
              ? subscriptionRows
              : subscriptionRows.filter((row) =>
                  (row.metadata as Record<string, unknown> | undefined)?.externalReference === externalReferenceFilter
                );
            result = {
              data: rows,
              error: externalReferenceFilter === undefined
                ? options.subscriptionError ?? null
                : null,
            };
          } else if (table === 'subscriptions' && operation === 'update') {
            if (options.subscriptionMetadataScrubError) {
              result = { data: null, error: options.subscriptionMetadataScrubError };
            } else {
              const idFilter = filters.find(([column]) => column === 'id')?.[1];
              const matched = subscriptionRows.filter((row) => row.id === idFilter);
              for (const row of matched) row.metadata = payload?.metadata;
              result = { data: matched.map(({ id }) => ({ id })), error: null };
            }
          } else if (table === 'payments' && operation === 'select') {
            result = { data: options.payments ?? [], error: options.paymentError ?? null };
          } else if (table === 'contract_acceptances' && operation === 'select') {
            result = { data: [], error: null };
          } else if (table === 'evidence_files' && operation === 'select') {
            result = { data: evidenceRows, error: null };
          } else if (table === 'admin_audit_logs' && operation === 'update') {
            if (options.adminAuditScrubError) {
              result = { data: null, error: options.adminAuditScrubError };
            } else {
              const resourceFilter = filters.find(([column]) => column === 'resource_id')?.[1];
              const matched = adminAuditRows.filter((row) => row.resource_id === resourceFilter);
              for (const row of matched) row.resource_id = null;
              result = { data: matched.map(({ id }) => ({ id })), error: null };
            }
          } else if (table === 'admin_audit_logs' && operation === 'select') {
            if (options.adminAuditVerifyError) {
              result = { data: null, error: options.adminAuditVerifyError };
            } else {
              const resourceFilter = filters.find(([column]) => column === 'resource_id')?.[1];
              result = { data: adminAuditRows.filter((row) => row.resource_id === resourceFilter).map(({ id }) => ({ id })), error: null };
            }
          } else if (table === 'privacy_deletion_requests' && operation === 'update') {
            result = {
              data: null,
              error: payload?.status === 'completed' ? options.completionError ?? null : null,
            };
          } else {
            result = { data: null, error: null };
          }
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return query;
    },
  };

  return { supabase, operations, subscriptionRows };
}

function createRequest(confirmation = 'EXCLUIR MINHA CONTA') {
  return {
    method: 'POST',
    headers: { authorization: 'Bearer valid-test-token' },
    body: { action: 'privacy_request_deletion', confirmation },
  } as any;
}

function createResponse() {
  return {
    statusCode: 0,
    body: null as unknown,
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) {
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
}

afterEach(() => {
  mockGetAuthenticatedUser.mockReset();
});

describe('POST /api/billing/status — account deletion', () => {
  it('requires an authenticated session', async () => {
    mockGetAuthenticatedUser.mockResolvedValue(null);
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(401);
    expect(response.body).toEqual({ ok: false, error: 'Sessão inválida ou expirada.' });
  });

  it('requires the exact confirmation phrase before touching the database', async () => {
    const { supabase, operations } = createSupabaseMock();
    mockGetAuthenticatedUser.mockResolvedValue({ supabase, user: { id: '10000000-0000-4000-8000-000000000001' }, accessToken: 'valid-test-token' });
    const response = createResponse();

    await handler(createRequest('excluir minha conta'), response as any);

    expect(response.statusCode).toBe(400);
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(operations).toHaveLength(0);
  });

  it('blocks deletion while an Asaas recurring subscription is open', async () => {
    const { supabase, operations } = createSupabaseMock({
      subscriptions: [{ id: 'sub-1', status: 'active', provider_subscription_id: 'asaas-sub-1' }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({ supabase, user: { id: '10000000-0000-4000-8000-000000000001' }, accessToken: 'valid-test-token' });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({ ok: false });
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(operations.some((item) => item.table === 'privacy_deletion_requests' && item.operation === 'insert')).toBe(false);
  });

  it('fails closed when recurring subscription status cannot be verified', async () => {
    const { supabase } = createSupabaseMock({
      subscriptionError: { message: 'database unavailable' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(503);
    expect(supabase.auth.admin.signOut).not.toHaveBeenCalled();
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('blocks deletion while a one-off Pix or boleto payment is pending or overdue', async () => {
    const { supabase, operations } = createSupabaseMock({
      payments: [{ id: 'payment-1', status: 'pending', provider_payment_id: 'asaas-pay-1' }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({ supabase, user: { id: '10000000-0000-4000-8000-000000000001' }, accessToken: 'valid-test-token' });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({ ok: false });
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(operations.some((item) => item.table === 'privacy_deletion_requests' && item.operation === 'insert')).toBe(false);
  });

  it('blocks deletion while an Asaas payment is confirmed but not received', async () => {
    const { supabase } = createSupabaseMock({
      payments: [{ id: 'payment-confirmed', status: 'confirmed', provider_payment_id: 'asaas-pay-confirmed' }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(409);
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('fails closed for an unrecognized payment status', async () => {
    const { supabase } = createSupabaseMock({
      payments: [{ id: 'payment-unknown', status: 'provider_processing', provider_payment_id: 'asaas-pay-unknown' }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(409);
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('blocks deletion while a payment has an unresolved chargeback status', async () => {
    const { supabase } = createSupabaseMock({
      payments: [{ id: 'payment-dispute', status: 'chargeback', provider_payment_id: 'asaas-pay-dispute' }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(409);
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('blocks deletion while a subscription is suspended', async () => {
    const { supabase } = createSupabaseMock({
      subscriptions: [{ id: 'sub-suspended', status: 'suspended', provider_subscription_id: 'asaas-sub-suspended' }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(409);
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('fails closed when payment status cannot be verified', async () => {
    const { supabase } = createSupabaseMock({
      paymentError: { message: 'database unavailable' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({ supabase, user: { id: '10000000-0000-4000-8000-000000000001' }, accessToken: 'valid-test-token' });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(503);
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('does not delete the account when the deletion protocol cannot be recorded', async () => {
    const { supabase, operations } = createSupabaseMock({
      requestInsertError: { message: 'database unavailable' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({ supabase, user: { id: '10000000-0000-4000-8000-000000000001' }, accessToken: 'valid-test-token' });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(503);
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(operations.some((item) => item.table === 'privacy_deletion_requests' && item.operation === 'insert')).toBe(true);
  });

  it('preserves the account when global session revocation cannot be confirmed', async () => {
    const { supabase, operations } = createSupabaseMock({
      sessionRevocationError: { message: 'revocation unavailable' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(503);
    expect(supabase.auth.admin.signOut).toHaveBeenCalledWith('valid-test-token', 'global');
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'privacy_deletion_requests',
      operation: 'update',
      payload: expect.objectContaining({ status: 'under_review' }),
    }));
  });

  it('records the request for review and reports failure when Auth refuses deletion', async () => {
    const { supabase, operations } = createSupabaseMock({
      deleteUserError: { message: 'Auth deletion failed' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({ supabase, user: { id: '10000000-0000-4000-8000-000000000001' }, accessToken: 'valid-test-token' });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(503);
    expect(supabase.auth.admin.deleteUser).toHaveBeenCalledWith('10000000-0000-4000-8000-000000000001');
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'privacy_deletion_requests',
      operation: 'update',
      payload: expect.objectContaining({ status: 'under_review' }),
    }));
    expect(response.body).toMatchObject({ ok: false });
  });

  it('preserves the account when the private Storage inventory cannot be completed', async () => {
    const { supabase } = createSupabaseMock({
      storageListError: { message: 'storage unavailable' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(503);
    expect(supabase.auth.admin.signOut).not.toHaveBeenCalled();
    expect(supabase.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it('removes an upload that finishes between the pre-delete inventory and Auth deletion', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const latePath = `${userId}/late-upload.pdf`;
    const { supabase, operations } = createSupabaseMock({
      lateStorageFileAfterDelete: latePath,
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: userId },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      ok: true,
      accountDeleted: true,
      completed: true,
      deletedEvidenceFiles: 1,
    });
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'storage.objects',
      operation: 'remove',
      paths: [latePath],
    }));
    const removeOperation = operations.findIndex((operation) =>
      operation.table === 'storage.objects' &&
      operation.operation === 'remove' &&
      Array.isArray(operation.paths) &&
      operation.paths.includes(latePath)
    );
    expect(removeOperation).toBeGreaterThan(-1);
  });

  it('removes private evidence objects and confirms the Storage folder is empty', async () => {
    const { supabase, operations } = createSupabaseMock({
      storageFiles: ['10000000-0000-4000-8000-000000000001/proof.pdf'],
      evidenceFiles: [{ storage_path: '10000000-0000-4000-8000-000000000001/proof.pdf' }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ ok: true, completed: true, deletedEvidenceFiles: 1 });
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'storage.objects',
      operation: 'remove',
      paths: ['10000000-0000-4000-8000-000000000001/proof.pdf'],
    }));
  });

  it('marks the request for remediation when Storage removal fails after Auth deletion', async () => {
    const { supabase, operations } = createSupabaseMock({
      storageFiles: ['10000000-0000-4000-8000-000000000001/proof.pdf'],
      storageRemoveError: { message: 'storage delete failed' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(202);
    expect(response.body).toMatchObject({ ok: true, completed: false, cleanupPending: true });
    expect(supabase.auth.admin.deleteUser).toHaveBeenCalledOnce();
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'privacy_deletion_requests',
      operation: 'update',
      payload: expect.objectContaining({ status: 'under_review', retained_categories: ['private_storage_evidence'] }),
    }));
  });

  it('keeps retained billing evidence under review instead of claiming complete deletion', async () => {
    const { supabase, operations } = createSupabaseMock({
      payments: [{ id: 'paid-1', status: 'received', provider_payment_id: 'asaas-paid-1' }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(202);
    expect(response.body).toMatchObject({
      ok: true,
      completed: false,
      reviewRequired: true,
      retainedCategories: ['billing_payments'],
    });
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'privacy_deletion_requests',
      operation: 'update',
      payload: expect.objectContaining({ status: 'under_review', retained_categories: ['billing_payments'] }),
    }));
  });

  it('anonymizes only direct admin audit resource references and keeps the audit events', async () => {
    const { supabase, operations } = createSupabaseMock({
      adminAuditRows: [
        { id: 'audit-1', resource_id: '10000000-0000-4000-8000-000000000001' },
        { id: 'audit-2', resource_id: '10000000-0000-4000-8000-000000000001' },
        { id: 'audit-other', resource_id: '20000000-0000-4000-8000-000000000002' },
      ],
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(202);
    expect(response.body).toMatchObject({
      ok: true,
      accountDeleted: true,
      completed: false,
      adminAuditReferencesAnonymized: 2,
      retainedCategories: ['admin_audit_history_anonymized'],
    });
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'admin_audit_logs',
      operation: 'update',
      payload: { resource_id: null },
      filters: [['resource_id', '10000000-0000-4000-8000-000000000001']],
    }));
  });

  it('records admin audit scrubbing as pending when the restricted column update fails', async () => {
    const { supabase, operations } = createSupabaseMock({
      adminAuditRows: [{ id: 'audit-1', resource_id: '10000000-0000-4000-8000-000000000001' }],
      adminAuditScrubError: { message: 'column update denied' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: '10000000-0000-4000-8000-000000000001' },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(202);
    expect(response.body).toMatchObject({
      ok: true,
      accountDeleted: true,
      completed: false,
      reviewRequired: true,
      retainedCategories: ['admin_audit_log_references_pending'],
    });
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'privacy_deletion_requests',
      operation: 'update',
      payload: expect.objectContaining({ status: 'under_review', retained_categories: ['admin_audit_log_references_pending'] }),
    }));
  });

  it('removes only the exact Auth UUID from subscription externalReference and preserves reconciliation metadata', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const { supabase, operations, subscriptionRows } = createSupabaseMock({
      subscriptions: [{
        id: 'sub-canceled-1',
        status: 'canceled',
        metadata: {
          externalReference: userId,
          asaasEventId: 'evt-preserve-1',
          checkoutResult: 'reconciled',
        },
      }],
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: userId },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(202);
    expect(response.body).toMatchObject({
      ok: true,
      accountDeleted: true,
      completed: false,
      subscriptionMetadataReferencesAnonymized: 1,
      retainedCategories: ['billing_subscriptions', 'subscription_external_reference_anonymized'],
    });
    expect(subscriptionRows[0].metadata).toEqual({
      asaasEventId: 'evt-preserve-1',
      checkoutResult: 'reconciled',
    });
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'subscriptions',
      operation: 'update',
      payload: { metadata: { asaasEventId: 'evt-preserve-1', checkoutResult: 'reconciled' } },
      filters: [['id', 'sub-canceled-1']],
    }));
  });

  it('keeps subscription metadata references under review when the targeted update fails', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const { supabase, operations } = createSupabaseMock({
      subscriptions: [{
        id: 'sub-canceled-2',
        status: 'canceled',
        metadata: { externalReference: userId, asaasEventId: 'evt-preserve-2' },
      }],
      subscriptionMetadataScrubError: { message: 'metadata update denied' },
    });
    mockGetAuthenticatedUser.mockResolvedValue({
      supabase,
      user: { id: userId },
      accessToken: 'valid-test-token',
    });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(202);
    expect(response.body).toMatchObject({
      ok: true,
      accountDeleted: true,
      completed: false,
      reviewRequired: true,
      retainedCategories: ['billing_subscriptions', 'subscription_metadata_references_pending'],
    });
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'privacy_deletion_requests',
      operation: 'update',
      payload: expect.objectContaining({
        status: 'under_review',
        retained_categories: ['billing_subscriptions', 'subscription_metadata_references_pending'],
      }),
    }));
  });

  it('deletes only the authenticated account and marks the request completed', async () => {
    const { supabase, operations } = createSupabaseMock();
    mockGetAuthenticatedUser.mockResolvedValue({ supabase, user: { id: '10000000-0000-4000-8000-000000000001' }, accessToken: 'valid-test-token' });
    const response = createResponse();

    await handler(createRequest(), response as any);

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ ok: true, completed: true });
    expect(supabase.auth.admin.signOut).toHaveBeenCalledWith('valid-test-token', 'global');
    expect(operations.findIndex((item) => item.operation === 'signOut')).toBeLessThan(
      operations.findIndex((item) => item.operation === 'deleteUser'),
    );
    expect(supabase.auth.admin.deleteUser).toHaveBeenCalledOnce();
    expect(supabase.auth.admin.deleteUser).toHaveBeenCalledWith('10000000-0000-4000-8000-000000000001');
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'privacy_deletion_requests',
      operation: 'insert',
      payload: { user_id: '10000000-0000-4000-8000-000000000001', status: 'scheduled' },
    }));
    expect(operations).toContainEqual(expect.objectContaining({
      table: 'privacy_deletion_requests',
      operation: 'update',
      payload: expect.objectContaining({
        status: 'completed',
        retained_categories: [],
        retention_reason: expect.stringContaining('nenhuma categoria'),
      }),
    }));
  });
});
