import { supabase } from '../supabaseClient';

export type SaasUsageEvent =
  | 'session_started'
  | 'financial_record_created'
  | 'voice_command_used'
  | 'calculator_used'
  | 'demo_video_played'
  | 'trial_paywall_viewed';

const CONSENT_KEY_PREFIX = 'copiloto_saas_analytics_optin_v1:';
const LEGACY_CONSENT_KEY = 'copiloto_saas_analytics_optin_v1';
const CONSENT_VERSION = 'saas-usage-v1';
const SESSION_KEY_PREFIX = 'copiloto_saas_analytics_session_v1:';
const SESSION_STARTED_PREFIX = 'copiloto_saas_session_started_v1:';

function consentStorageKey(userId: string): string {
  return CONSENT_KEY_PREFIX + userId;
}

function sessionStorageKey(userId: string): string {
  return SESSION_KEY_PREFIX + userId;
}

/** Optional analytics consent is isolated per authenticated Supabase user. */
export function getSaasTelemetryConsent(userId: string | null): boolean {
  if (!userId || typeof window === 'undefined') return false;
  try {
    // A historical browser-wide opt-in must never authorize another account.
    window.localStorage.removeItem(LEGACY_CONSENT_KEY);
    return window.localStorage.getItem(consentStorageKey(userId)) === 'true';
  } catch {
    return false;
  }
}

function getSessionId(userId: string): string | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const key = sessionStorageKey(userId);
    const existing = window.sessionStorage.getItem(key);
    if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)) {
      return existing;
    }
    const value =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
            const random = Math.floor(Math.random() * 16);
            return (char === 'x' ? random : (random & 0x3) | 0x8).toString(16);
          });
    window.sessionStorage.setItem(key, value);
    return value;
  } catch {
    return null;
  }
}

async function getAccessToken(expectedUserId: string): Promise<string | null> {
  if (!expectedUserId) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error || data.session?.user?.id !== expectedUserId) return null;
    return data.session.access_token ?? null;
  } catch {
    return null;
  }
}

async function postTelemetry(
  path: string,
  body: Record<string, unknown>,
  userId: string,
  accessToken?: string
): Promise<boolean> {
  const token = accessToken ?? await getAccessToken(userId);
  if (!token) return false;

  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Registers or revokes optional usage analytics for one authenticated account.
 * The regular LGPD agreement is separate; usage telemetry remains opt-in.
 */
export async function setSaasTelemetryConsent(
  accepted: boolean,
  userId: string | null
): Promise<boolean> {
  if (!userId) return false;

  // Revoke locally first so collection stops immediately, even while offline.
  if (!accepted) {
    try {
      window.localStorage.removeItem(consentStorageKey(userId));
    } catch {
      return false;
    }
  }

  const token = await getAccessToken(userId);
  if (!token) return false;

  const saved = await postTelemetry('/api/admin/saas-reports', {
    action: 'consent',
    accepted,
    consentVersion: CONSENT_VERSION,
  }, userId, token);

  // A positive opt-in becomes locally active only after server confirmation.
  // Failed opt-ins remain disabled; revocation stays local-first above.
  if (accepted) {
    try {
      if (saved) window.localStorage.setItem(consentStorageKey(userId), 'true');
      else window.localStorage.removeItem(consentStorageKey(userId));
    } catch {
      return false;
    }
  }

  return saved;
}

export async function trackSaasEvent(
  eventName: SaasUsageEvent,
  userId: string | null,
  metadata: Record<string, string | number | boolean | null> = {}
): Promise<void> {
  if (!userId || !getSaasTelemetryConsent(userId)) return;
  const sessionId = getSessionId(userId);
  if (!sessionId) return;
  await postTelemetry('/api/admin/saas-reports', {
    action: 'event',
    eventName,
    sessionId,
    metadata,
  }, userId);
}

/** One session-start event per authenticated user and browser tab session. */
export async function trackSaasSessionStart(userId: string | null): Promise<void> {
  if (!userId || !getSaasTelemetryConsent(userId)) return;
  const sessionId = getSessionId(userId);
  if (!sessionId) return;

  const marker = SESSION_STARTED_PREFIX + userId + ':' + sessionId;
  try {
    if (window.sessionStorage.getItem(marker) === 'true') return;
  } catch {
    return;
  }

  const metadata: Record<string, string> = {};
  try {
    const params = new URLSearchParams(window.location.search);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
      const value = params.get(key)?.trim();
      if (value) metadata[key] = value.slice(0, 80);
    }
  } catch {
    // Tracking must never interrupt application startup.
  }

  const ok = await postTelemetry('/api/admin/saas-reports', {
    action: 'event',
    eventName: 'session_started',
    sessionId,
    metadata,
  }, userId);

  if (ok) {
    try {
      window.sessionStorage.setItem(marker, 'true');
    } catch {
      // Ignore storage restrictions.
    }
  }
}
