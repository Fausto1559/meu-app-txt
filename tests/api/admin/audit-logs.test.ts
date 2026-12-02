import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRequireAdmin, mockGetAdminSupabase } = vi.hoisted(() => ({
  mockRequireAdmin: vi.fn(),
  mockGetAdminSupabase: vi.fn(),
}));

vi.mock('../../../api/_lib/adminAuth.js', () => ({ requireAdmin: mockRequireAdmin }));
vi.mock('../../../api/_lib/adminSupabase.js', () => ({ getAdminSupabase: mockGetAdminSupabase }));

import handler from '../../../api/admin/audit-logs';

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

function createSupabase(result = {
  data: [{
    id: 'log-1',
    admin_user_id: 'owner-1',
    action: 'admin_access_granted',
    resource: 'admin_memberships',
    resource_id: 'owner-1',
    result: 'success',
    request_id: 'req-123',
    created_at: '2026-12-02T14:54:42.833Z',
  }],
  error: null,
  count: 187,
}) {
  const calls: any[] = [];
  const query: any = {
    select: vi.fn((...args: any[]) => { calls.push(['select', ...args]); return query; }),
    order: vi.fn((...args: any[]) => { calls.push(['order', ...args]); return query; }),
    range: vi.fn(async (...args: any[]) => {
      calls.push(['range', ...args]);
      return result;
    }),
  };
  const supabase = {
    from: vi.fn((table: string) => {
      calls.push(['from', table]);
      return query;
    }),
  };
  return { supabase, calls };
}

describe('GET /api/admin/audit-logs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({ ok: true, userId: 'owner-1', role: 'owner' });
    mockGetAdminSupabase.mockReturnValue(createSupabase().supabase);
  });

  it('restringe a consulta ao papel owner antes de acessar o banco', async () => {
    mockRequireAdmin.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Acesso administrativo não autorizado.',
    });
    const from = vi.fn();
    mockGetAdminSupabase.mockReturnValue({ from });
    const res = createResponse();

    await handler({ method: 'GET', headers: {}, query: {} } as any, res as any);

    expect(mockRequireAdmin).toHaveBeenCalledWith(expect.anything(), ['owner']);
    expect(res.statusCode).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });

  it('retorna os eventos mais recentes com contagem e paginação', async () => {
    const { supabase, calls } = createSupabase();
    mockGetAdminSupabase.mockReturnValue(supabase);
    const res = createResponse();

    await handler({
      method: 'GET',
      headers: {},
      query: { limit: '50', offset: '50' },
    } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      logs: [{ id: 'log-1', action: 'admin_access_granted', result: 'success' }],
      page: { limit: 50, offset: 50, total: 187, hasMore: true },
    });
    expect(calls).toContainEqual(['from', 'admin_audit_logs']);
    expect(calls).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(calls).toContainEqual(['range', 50, 99]);
  });

  it('rejeita paginação fora dos limites', async () => {
    const from = vi.fn();
    mockGetAdminSupabase.mockReturnValue({ from });
    const res = createResponse();

    await handler({
      method: 'GET',
      headers: {},
      query: { limit: '500' },
    } as any, res as any);

    expect(res.statusCode).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it('responde 503 sem expor detalhes do banco em caso de falha', async () => {
    const { supabase } = createSupabase({
      data: null,
      error: { message: 'internal database diagnostic' },
      count: null,
    });
    mockGetAdminSupabase.mockReturnValue(supabase);
    const res = createResponse();

    await handler({ method: 'GET', headers: {}, query: {} } as any, res as any);

    expect(res.statusCode).toBe(503);
    expect(res.body.error).toMatch(/auditoria administrativa/i);
    expect(JSON.stringify(res.body)).not.toContain('internal database diagnostic');
  });

  it('recusa outros métodos HTTP', async () => {
    const from = vi.fn();
    mockGetAdminSupabase.mockReturnValue({ from });
    const res = createResponse();

    await handler({ method: 'POST', headers: {}, query: {} } as any, res as any);

    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toBe('GET');
    expect(mockRequireAdmin).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });
});
