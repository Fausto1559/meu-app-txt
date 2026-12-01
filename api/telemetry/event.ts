import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAdminSupabase } from '../_lib/adminSupabase.js';

const ALLOWED_EVENTS = new Set([
  'session_started',
  'financial_record_created',
  'voice_command_used',
  'calculator_used',
  'demo_video_played',
  'trial_paywall_viewed',
]);

function bearerToken(req: VercelRequest): string | null {
  const value = req.headers?.authorization;
  if (typeof value !== 'string') return null;
  const match = /^Bearer\\s+([^\\s]+)$/i.exec(value.trim());
  return match?.[1] ?? null;
}

function cleanMetadata(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const input = value as Record<string, unknown>;
  const output: Record<string, string> = {};
  const allowedKeys = ['field', 'utm_source', 'utm_medium', 'utm_campaign'];

  for (const key of allowedKeys) {
    const raw = input[key];
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().replace(/[<>\\r\\n]/g, '').slice(0, 80);
    if (!clean) continue;
    if (key === 'field' && !['vendas', 'receber', 'pagar'].includes(clean)) continue;
    output[key] = clean;
  }
  return output;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const token = bearerToken(req);
  if (!token) return res.status(401).json({ ok: false, error: 'Autenticação necessária.' });

  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > 2048) return res.status(413).json({ ok: false, error: 'Evento muito grande.' });

  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
  const eventName = typeof body.eventName === 'string' ? body.eventName : '';
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';

  if (!ALLOWED_EVENTS.has(eventName) || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
    return res.status(400).json({ ok: false, error: 'Evento inválido.' });
  }

  try {
    const supabase = getAdminSupabase();
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    const userId = authData.user?.id;
    if (authError || !userId) {
      return res.status(401).json({ ok: false, error: 'Sessão inválida ou expirada.' });
    }

    const { data: consent, error: consentError } = await supabase
      .from('saas_usage_consents')
      .select('accepted_at, revoked_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (consentError) throw consentError;
    if (!consent?.accepted_at || consent.revoked_at) {
      return res.status(403).json({ ok: false, error: 'Métricas de uso não autorizadas.' });
    }

    const { error: insertError } = await supabase.from('saas_usage_events').insert({
      user_id: userId,
      session_id: sessionId,
      event_name: eventName,
      metadata: cleanMetadata(body.metadata),
    });

    if (insertError) throw insertError;
    return res.status(202).json({ ok: true });
  } catch (error) {
    console.error(
      'Falha ao registrar evento SaaS:',
      error instanceof Error ? error.message : 'erro desconhecido'
    );
    return res.status(503).json({ ok: false, error: 'Telemetria temporariamente indisponível.' });
  }
}
