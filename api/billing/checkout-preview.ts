import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthenticatedUser } from '../_lib/userAuth.js';
import { getFirstChargeDate } from '../_lib/billingDate.js';

/** Read-only checkout preview. It never creates customers, reservations or charges. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const context = await getAuthenticatedUser(req);
    if (!context) return res.status(401).json({ ok: false, error: 'Sessão inválida ou expirada.' });

    const { supabase, user } = context;
    const { data: account, error } = await supabase
      .from('billing_accounts')
      .select('trial_ends_at')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      console.error('Falha ao consultar período gratuito para prévia do checkout:', error.message);
      return res.status(503).json({ ok: false, error: 'Não foi possível calcular a primeira data de cobrança.' });
    }

    // Match checkout initialization without writing or creating a billing account.
    const signupDate = typeof user.created_at === 'string' && Number.isFinite(Date.parse(user.created_at))
      ? new Date(user.created_at)
      : new Date();
    const trialEndsAt = account?.trial_ends_at
      || new Date(signupDate.getTime() + 30 * 86400000).toISOString();

    return res.status(200).json({
      ok: true,
      trialEndsAt,
      firstChargeDate: getFirstChargeDate(trialEndsAt),
    });
  } catch (error) {
    console.error('Falha na prévia da primeira cobrança:', error instanceof Error ? error.message : 'erro desconhecido');
    return res.status(503).json({ ok: false, error: 'Não foi possível calcular a primeira data de cobrança.' });
  }
}
