import { supabase } from '../supabaseClient';

export type SaasUsageEvent =
  | 'session_started'
  | 'financial_record_created'
  | 'voice_command_used'
  | 'calculator_used'
  | 'demo_video_played'
  | 'trial_paywall_viewed';

const CONSENT_KEY = 'copiloto_saas_analytics_optin_v1';
const CONSENT_VERSION = 'saas-usage-v1';
const SESSION_KEY = 'copiloto_saas_analytics_session_v1';
const SESSION_STARTED_PREFIX = 'copiloto_saas_session_started_v1:';

function hasLocalConsent(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === 'true';
  } catch {
    return false;
  }
}

function getSessionId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const value =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
            const random = Math.floor(Math.random() * 16);
            return (char === 'x' ? random : (random & 0x3) | 0x8).toString(16);
          });
    sessionStorage.setItem(SESSION_KEY, value);
    return value;
  } catch {
    return null;
  }
}

async function getAccessToken(): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

async function postTelemetry(path: string, body: Record<string, unknown>): Promise<boolean> {
  const token = await getAccessToken();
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
 * Registers or revokes the optional usage-analytics consent on the server.
 * The regular LGPD agreement is separate; usage telemetry is opt-in.
 */
export async function setSaasTelemetryConsent(accepted: boolean): Promise<boolean> {
  // Revogação local é imediata: nenhuma nova coleta ocorre mesmo se a rede falhar.
  try {
    if (accepted) localStorage.setItem(CONSENT_KEY, 'true');
    else localStorage.removeItem(CONSENT_KEY);
  } catch {
    return false;
  }

  return postTelemetry('/api/admin/saas-reports', {
    action: 'consent',
    accepted,
    consentVersion: CONSENT_VERSION,
  });
}

export async function trackSaasEvent(
  eventName: SaasUsageEvent,
  metadata: Record<string, string | number | boolean | null> = {}
): Promise<void> {
  if (!hasLocalConsent()) return;
  const sessionId = getSessionId();
  if (!sessionId) return;
  await postTelemetry('/api/admin/saas-reports', { action: 'event',
    eventName,
    sessionId,
    metadata,
  });
}

/** One session-start event per browser tab session. */
export async function trackSaasSessionStart(): Promise<void> {
  if (!hasLocalConsent()) return;
  const sessionId = getSessionId();
  if (!sessionId) return;

  const marker = SESSION_STARTED_PREFIX + sessionId;
  try {
    if (sessionStorage.getItem(marker) === 'true') return;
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
  });

  if (ok) {
    try {
      sessionStorage.setItem(marker, 'true');
    } catch {
      // Ignore storage restrictions.
    }
  }
}
