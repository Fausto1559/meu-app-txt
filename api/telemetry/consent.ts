import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAdminSupabase } from '../_lib/adminSupabase.js';

function bearerToken(req: VercelRequest): string | null {
  const value = req.headers?.authorization;
  if (typeof value !== 'string') return null;
  const match = /^Bearer\\s+([^\\s]+)$/i.exec(value.trim());
  return match?.[1] ?? null;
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

  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
  if (typeof body.accepted !== 'boolean' || body.consentVersion !== 'saas-usage-v1') {
    return res.status(400).json({ ok: false, error: 'Consentimento inválido.' });
  }

  try {
    const supabase = getAdminSupabase();
    const { data, error } = await supabase.auth.getUser(token);
    const userId = data.user?.id;
    if (error || !userId) {
      return res.status(401).json({ ok: false, error: 'Sessão inválida ou expirada.' });
    }

    const now = new Date().toISOString();
    if (body.accepted) {
      const { error: writeError } = await supabase
        .from('saas_usage_consents')
        .upsert({
          user_id: userId,
          consent_version: 'saas-usage-v1',
          accepted_at: now,
          revoked_at: null,
          updated_at: now,
        }, { onConflict: 'user_id' });

      if (writeError) throw writeError;
    } else {
      const { error: revokeError } = await supabase
        .from('saas_usage_consents')
        .update({ revoked_at: now, updated_at: now })
        .eq('user_id', userId);

      if (revokeError) throw revokeError;
    }

    return res.status(200).json({ ok: true, accepted: body.accepted });
  } catch (error) {
    console.error(
      'Falha ao registrar consentimento de telemetria:',
      error instanceof Error ? error.message : 'erro desconhecido'
    );
    return res.status(503).json({ ok: false, error: 'Não foi possível salvar sua preferência de métricas.' });
  }
}
