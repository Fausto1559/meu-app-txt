import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: mockGetSession,
    },
  },
}));

import {
  getSaasTelemetryConsent,
  setSaasTelemetryConsent,
  trackSaasEvent,
  trackSaasSessionStart,
} from './saasTelemetry';

const LEGACY_KEY = 'copiloto_saas_analytics_optin_v1';
const USER_ONE = 'user-11111111-1111-4111-8111-111111111111';
const USER_TWO = 'user-22222222-2222-4222-8222-222222222222';
const USER_ONE_KEY = `copiloto_saas_analytics_optin_v1:${USER_ONE}`;
const USER_TWO_KEY = `copiloto_saas_analytics_optin_v1:${USER_TWO}`;

function authenticatedSession(userId = USER_ONE) {
  return {
    data: { session: { user: { id: userId }, access_token: 'access-token-for-' + userId } },
    error: null,
  };
}

describe('SaaS telemetry account-scoped consent', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue(authenticatedSession());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 202 }));
  });

  it('does not inherit the legacy browser-wide opt-in across accounts', () => {
    localStorage.setItem(LEGACY_KEY, 'true');

    expect(getSaasTelemetryConsent(null)).toBe(false);
    expect(getSaasTelemetryConsent(USER_ONE)).toBe(false);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();

    localStorage.setItem(USER_ONE_KEY, 'true');
    expect(getSaasTelemetryConsent(USER_ONE)).toBe(true);
    expect(getSaasTelemetryConsent(USER_TWO)).toBe(false);
  });

  it('persists consent for the matching authenticated user only after server confirmation', async () => {
    const saved = await setSaasTelemetryConsent(true, USER_ONE);

    expect(saved).toBe(true);
    expect(localStorage.getItem(USER_ONE_KEY)).toBe('true');
    expect(localStorage.getItem(USER_TWO_KEY)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/admin/saas-reports', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({
        Authorization: 'Bearer access-token-for-' + USER_ONE,
      }),
    }));
  });

  it('does not persist opt-in when the server rejects it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));

    const saved = await setSaasTelemetryConsent(true, USER_ONE);

    expect(saved).toBe(false);
    expect(localStorage.getItem(USER_ONE_KEY)).toBeNull();
  });

  it('rejects a session belonging to another account', async () => {
    mockGetSession.mockResolvedValue(authenticatedSession(USER_TWO));

    const saved = await setSaasTelemetryConsent(true, USER_ONE);

    expect(saved).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(localStorage.getItem(USER_ONE_KEY)).toBeNull();
  });

  it('revokes local opt-in immediately even if the server is unavailable', async () => {
    localStorage.setItem(USER_ONE_KEY, 'true');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network offline')));

    const saved = await setSaasTelemetryConsent(false, USER_ONE);

    expect(saved).toBe(false);
    expect(localStorage.getItem(USER_ONE_KEY)).toBeNull();
  });

  it('does not send usage events without the current account opt-in', async () => {
    localStorage.setItem(USER_ONE_KEY, 'true');
    await trackSaasEvent('calculator_used', USER_TWO);

    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends events only for the account with an explicit opt-in', async () => {
    localStorage.setItem(USER_ONE_KEY, 'true');

    await trackSaasEvent('financial_record_created', USER_ONE, { field: 'vendas' });

    expect(fetch).toHaveBeenCalledTimes(1);
    const request = vi.mocked(fetch).mock.calls[0];
    const body = JSON.parse(String(request[1]?.body));
    expect(body).toMatchObject({
      action: 'event',
      eventName: 'financial_record_created',
      metadata: { field: 'vendas' },
    });
    expect(body.sessionId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(request[1]?.headers).toMatchObject({
      Authorization: 'Bearer access-token-for-' + USER_ONE,
    });
  });

  it('records a session-start marker per account and tab only after the server accepts the event', async () => {
    localStorage.setItem(USER_ONE_KEY, 'true');

    await trackSaasSessionStart(USER_ONE);
    await trackSaasSessionStart(USER_ONE);

    expect(fetch).toHaveBeenCalledTimes(1);
    const markerPrefix = 'copiloto_saas_session_started_v1:' + USER_ONE + ':';
    const keys = Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index));
    expect(keys.some((key) => key?.startsWith(markerPrefix))).toBe(true);
  });
});
