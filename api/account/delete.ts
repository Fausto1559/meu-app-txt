import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthenticatedUser } from '../_lib/userAuth.js';

function fail(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
}

/**
 * Authenticated account deletion. Operational/financial rows with CASCADE are
 * removed; legally relevant payment/contract rows are retained with user_id NULL.
 * No customer account is deleted at the payment provider.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return fail(res, 405, 'Method Not Allowed');
  }

  try {
    const context = await getAuthenticatedUser(req);
    if (!context) return fail(res, 401, 'Sessão inválida ou expirada.');
    const { supabase, user } = context;

    let body: unknown = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body || '{}'); } catch { return fail(res, 400, 'Confirmação inválida.'); }
    }
    if (!body || typeof body !== 'object' || !('confirmation' in body) || body.confirmation !== 'EXCLUIR MINHA CONTA') {
      return fail(res, 400, 'Para confirmar, envie exatamente EXCLUIR MINHA CONTA.');
    }

    const { data: subscriptions, error: subscriptionError } = await supabase
      .from('subscriptions')
      .select('id,status,provider_subscription_id')
      .eq('user_id', user.id);
    if (subscriptionError) {
      console.error('Falha ao verificar assinaturas antes da exclusão:', subscriptionError.message);
      return fail(res, 503, 'Não foi possível verificar cobranças recorrentes. Tente novamente.');
    }

    const openSubscription = (subscriptions || []).find((item: {status?: string; provider_subscription_id?: string | null}) =>
      Boolean(item.provider_subscription_id) && ['active','pending','past_due','overdue','awaiting_payment'].includes(String(item.status || '').toLowerCase())
    );
    if (openSubscription) {
      return fail(res, 409, 'Existe uma assinatura ou cobrança recorrente vinculada. Cancele-a primeiro em Perfil > Minha assinatura e aguarde a confirmação do provedor. Nenhuma informação foi apagada.');
    }

    const { data: request, error: requestError } = await supabase
      .from('privacy_deletion_requests')
      .insert({ user_id: user.id, status: 'scheduled' })
      .select('id')
      .single();
    if (requestError || !request?.id) {
      console.error('Falha ao registrar solicitação de exclusão:', requestError?.message || 'sem identificador');
      return fail(res, 503, 'Não foi possível registrar a solicitação de exclusão. Nenhum dado foi apagado.');
    }

    const { error: deleteError } = await supabase.auth.admin.deleteUser(user.id);
    if (deleteError) {
      await supabase.from('privacy_deletion_requests')
        .update({ status: 'under_review', reviewed_at: new Date().toISOString(), operator_note: 'Exclusão automática não concluída; requer análise operacional.' })
        .eq('id', request.id);
      console.error('Falha ao excluir conta autenticada:', deleteError.message);
      return fail(res, 503, 'A solicitação foi registrada, mas a exclusão não foi concluída. Entre em contato com o suporte usando o canal oficial.');
    }

    const completedAt = new Date().toISOString();
    const { error: completionError } = await supabase
      .from('privacy_deletion_requests')
      .update({ status: 'completed', completed_at: completedAt, reviewed_at: completedAt, retention_reason: 'Registros mínimos de pagamentos e aceites contratuais preservados sem vínculo ao usuário, sujeitos a obrigação legal e exercício regular de direitos.' })
      .eq('id', request.id);
    if (completionError) {
      console.error('Conta excluída, mas atualização do registro de solicitação falhou:', completionError.message);
    }

    return res.status(200).json({
      ok: true,
      completed: true,
      message: 'Conta excluída. Dados operacionais vinculados à conta foram removidos conforme as relações do banco. Registros mínimos de pagamentos e aceites contratuais podem ser preservados sem vínculo à sua conta quando exigidos por lei.',
    });
  } catch (error) {
    console.error('Serviço de exclusão de conta indisponível:', error instanceof Error ? error.message : 'erro desconhecido');
    return fail(res, 503, 'Serviço de exclusão temporariamente indisponível. Nenhuma exclusão foi confirmada.');
  }
}
