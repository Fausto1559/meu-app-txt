import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRequireAdmin } = vi.hoisted(() => ({ mockRequireAdmin: vi.fn() }));
vi.mock('../../../api/_lib/adminAuth.js', () => ({ requireAdmin: mockRequireAdmin }));

import handler from '../../../api/admin/me';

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

describe('GET /api/admin/me capability check', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns an explicit non-admin capability for an authenticated regular user', async () => {
    mockRequireAdmin.mockResolvedValue({ status: 403, error: 'Acesso administrativo não autorizado.' });
    const res = createResponse();

    await handler({ method: 'GET', headers: { authorization: 'Bearer user-jwt' } } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, isAdmin: false, admin: null });
  });

  it('returns the verified role for an authorized administrator', async () => {
    mockRequireAdmin.mockResolvedValue({ userId: 'admin-1', role: 'owner' });
    const res = createResponse();

    await handler({ method: 'GET', headers: { authorization: 'Bearer admin-jwt' } } as any, res as any);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, isAdmin: true, admin: { userId: 'admin-1', role: 'owner' } });
  });

  it('preserves authentication and infrastructure failures', async () => {
    mockRequireAdmin.mockResolvedValue({ status: 401, error: 'Sessão inválida ou expirada.' });
    const res = createResponse();

    await handler({ method: 'GET', headers: { authorization: 'Bearer expired-jwt' } } as any, res as any);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ ok: false, error: 'Sessão inválida ou expirada.' });
  });

  it('rejects methods other than GET', async () => {
    const res = createResponse();

    await handler({ method: 'POST', headers: {} } as any, res as any);

    expect(res.statusCode).toBe(405);
    expect(mockRequireAdmin).not.toHaveBeenCalled();
  });
});
