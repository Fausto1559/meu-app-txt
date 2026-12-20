import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthenticatedUser } from './_lib/userAuth.js';
import { getCurrentInitialLegalAcceptance, TERMS_VERSION, PRIVACY_VERSION } from './_lib/initialLegalAcceptance.js';

function reply(res: VercelResponse, status: number, payload: Record<string, unknown>) {
  return res.status(status).json(payload);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return reply(res, 405, { ok: false, error: 'Method Not Allowed' });
  }

  try {
    const context = await getAuthenticatedUser(req);
    if (!context) return reply(res, 401, { ok: false, error: 'Sessão inválida ou expirada.' });

    const { supabase, user } = context;
    if (req.method === 'GET') {
      const acceptance = await getCurrentInitialLegalAcceptance(supabase, user.id);
      return reply(res, 200, {
        ok: true,
        accepted: Boolean(acceptance),
        acceptance,
        termsVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
      });
    }

    const body = typeof req.body === 'string'
      ? (() => { try { return JSON.parse(req.body || '{}'); } catch { return null; } })()
      : req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return reply(res, 400, { ok: false, error: 'Confirmação dos documentos inválida.' });
    }
    if (body.acknowledged !== true || body.termsVersion !== TERMS_VERSION || body.privacyVersion !== PRIVACY_VERSION) {
      return reply(res, 400, {
        ok: false,
        error: 'É necessário confirmar a versão vigente dos Termos de Uso e da Política de Privacidade.',
        termsVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
      });
    }

    const { data, error } = await supabase.rpc('register_initial_legal_acceptance', {
      p_user_id: user.id,
      p_terms_version: TERMS_VERSION,
      p_privacy_version: PRIVACY_VERSION,
    });
    if (error || !data || typeof data !== 'object') {
      console.error('Falha ao registrar aceite legal inicial:', error?.message || 'resposta inválida');
      return reply(res, 503, { ok: false, error: 'Não foi possível registrar seu aceite no servidor. O período gratuito não foi iniciado. Tente novamente.' });
    }

    const acceptance = await getCurrentInitialLegalAcceptance(supabase, user.id);
    if (!acceptance) {
      return reply(res, 503, { ok: false, error: 'O servidor não confirmou a gravação do aceite. O acesso permanece bloqueado.' });
    }

    return reply(res, 200, {
      ok: true,
      accepted: true,
      acceptance,
      trial: {
        startedAt: (data as Record<string, unknown>).trialStartedAt ?? null,
        endsAt: (data as Record<string, unknown>).trialEndsAt ?? null,
        accessStatus: (data as Record<string, unknown>).accessStatus ?? null,
      },
    });
  } catch (error) {
    const status = typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: number }).status) || 503
      : 503;
    return reply(res, status, {
      ok: false,
      error: error instanceof Error ? error.message : 'Serviço de aceite legal temporariamente indisponível.',
    });
  }
}
