import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  mockResetBillingAccount();
});

const { mockGetAuthenticatedUser, mockSetBillingAccount, mockResetBillingAccount } = vi.hoisted(() => {
  const initialAccount = {
    trial_started_at: '2026-11-24T00:00:00.000Z',
    trial_ends_at: '2026-12-24T00:00:00.000Z',
    access_status: 'trial',
    current_plan_key: null,
    current_subscription_id: null,
  };
  const account = { ...initialAccount };
  const query = {
    upsert: vi.fn(async () => ({ error: null })),
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        single: vi.fn(async () => ({ data: account, error: null })),
      })),
    })),
  };
  const supabase = { from: vi.fn(() => query) };
  return {
    mockGetAuthenticatedUser: vi.fn(async (req: any) =>
      req.headers?.authorization
        ? { supabase, user: { id: 'user-test-001', created_at: '2026-11-24T00:00:00.000Z' } }
        : null
    ),
    mockSetBillingAccount: (patch: Partial<typeof account>) => Object.assign(account, patch),
    mockResetBillingAccount: () => Object.assign(account, initialAccount),
  };
});

vi.mock('../../../api/_lib/userAuth.js', () => ({
  getAuthenticatedUser: mockGetAuthenticatedUser,
}));

vi.mock('../../../api/_lib/initialLegalAcceptance.js', () => ({
  getCurrentInitialLegalAcceptance: vi.fn(async () => ({
    acceptedAt: '2026-12-20T00:00:00.000Z',
    termsVersion: '2026-12-13',
    privacyVersion: '2026-12-13',
  })),
  TERMS_VERSION: '2026-12-13',
  PRIVACY_VERSION: '2026-12-13',
}));

import handler from '../../../api/billing/status';

function createResponse() {
  const response: any = {
    statusCode: 0,
    body: null,
    setHeader: vi.fn(),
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

describe('GET /api/billing/status', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
  });

  it('rejects requests without a bearer session before accessing privileged Supabase config', async () => {
    const req = { method: 'GET', headers: {} } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ ok: false, error: 'Sessão inválida ou expirada.' });
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store, max-age=0');
  });

  it('returns the authoritative trial status for an authenticated user', async () => {
    const req = { method: 'GET', headers: { authorization: 'Bearer valid-test-token' } } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.account.accessStatus).toBe('trial');
    expect(res.body.account.trialStartedAt).toBe('2026-11-24T00:00:00.000Z');
    expect(res.body.account.planName).toBeNull();
    expect(res.body.legalSupplierProfileReady).toBe(false);
    expect(res.body.legalSupplierProfile).toBeNull();
  });

  it('keeps the original trial countdown visible while a paid subscription is active', async () => {
    const trialEndsAt = new Date(Date.now() + 8 * 86400000 + 30000).toISOString();
    mockSetBillingAccount({
      trial_started_at: '2026-11-19T11:44:39.513566Z',
      trial_ends_at: trialEndsAt,
      access_status: 'active',
      current_plan_key: 'essencial',
      current_subscription_id: null,
    });

    const req = { method: 'GET', headers: { authorization: 'Bearer valid-test-token' } } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.account.accessStatus).toBe('active');
    expect(res.body.account.planName).toBe('Essencial Básico');
    expect(res.body.account.remainingTrialDays).toBeGreaterThan(0);
    expect(res.body.account.remainingTrialDays).toBe(
      Math.max(0, Math.ceil((Date.parse(trialEndsAt) - Date.now()) / 86400000)),
    );
  });

  it('serves the configured public supplier profile without requiring a session', async () => {
    vi.stubEnv('COPILOT_LEGAL_ENTITY_NAME', 'Fornecedor de Teste');
    vi.stubEnv('COPILOT_LEGAL_ENTITY_TAX_ID', '529.982.247-25');
    vi.stubEnv('COPILOT_LEGAL_ENTITY_ADDRESS', 'Rua de Teste, 100, Centro, Valparaíso-SP');
    vi.stubEnv('COPILOT_LEGAL_CONTACT_EMAIL', 'legal@example.com');
    vi.stubEnv('COPILOT_LEGAL_SUPPORT_CONTACT', 'suporte@example.com');
    mockGetAuthenticatedUser.mockClear();

    const req = { method: 'GET', headers: {}, query: { public: 'legal-profile' } } as any;
    const res = createResponse();
    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      supplier: {
        name: 'Fornecedor de Teste',
        document: '529.982.247-25',
        address: 'Rua de Teste, 100, Centro, Valparaíso-SP',
        contactEmail: 'legal@example.com',
        supportEmail: 'suporte@example.com',
      },
    });
    expect(mockGetAuthenticatedUser).not.toHaveBeenCalled();
  });

  it('rejects methods other than GET and POST', async () => {
    const req = { method: 'PUT', headers: {} } as any;
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(405);
    expect(res.body).toEqual({ ok: false, error: 'Method Not Allowed' });
  });
});
