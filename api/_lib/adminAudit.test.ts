import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetAdminSupabase, mockFrom, mockInsert } = vi.hoisted(() => ({
  mockGetAdminSupabase: vi.fn(),
  mockFrom: vi.fn(),
  mockInsert: vi.fn(),
}));

vi.mock('./adminSupabase.js', () => ({
  getAdminSupabase: mockGetAdminSupabase,
}));

import { writeAdminAuditLog } from './adminAudit.js';

const request = {
  headers: { 'x-vercel-id': 'audit-request-123' },
} as any;

const event = {
  adminUserId: 'owner-uuid',
  action: 'admin_access_granted',
  resource: 'admin_memberships',
  resourceId: 'owner-uuid',
  result: 'success' as const,
};

describe('writeAdminAuditLog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminSupabase.mockReturnValue({ from: mockFrom });
    mockFrom.mockReturnValue({ insert: mockInsert });
    mockInsert.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retorna true quando o Supabase confirma o insert', async () => {
    await expect(writeAdminAuditLog(request, event)).resolves.toBe(true);
    expect(mockFrom).toHaveBeenCalledWith('admin_audit_logs');
    expect(mockInsert).toHaveBeenCalledWith({
      admin_user_id: 'owner-uuid',
      action: 'admin_access_granted',
      resource: 'admin_memberships',
      resource_id: 'owner-uuid',
      result: 'success',
      request_id: 'audit-request-123',
    });
  });

  it('retorna false quando o Supabase devolve erro no insert', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockInsert.mockResolvedValue({ error: { message: 'insert rejected' } });
    await expect(writeAdminAuditLog(request, event)).resolves.toBe(false);
  });

  it('retorna false quando a chamada de auditoria lanca excecao', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockInsert.mockRejectedValue(new Error('network unavailable'));
    await expect(writeAdminAuditLog(request, event)).resolves.toBe(false);
  });
});