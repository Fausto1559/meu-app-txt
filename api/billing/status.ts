import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthenticatedUser } from '../_lib/userAuth.js';
import { asaasRequest } from '../_lib/asaas.js';
import { getLegalSupplierProfile } from '../_lib/legalProfile.js';
import { getFirstChargeDate } from '../_lib/billingDate.js';
import { handleFinanceRecoveryAction, handleFinanceRecoveryRead } from '../_lib/financeRecovery.js';
import { handleFinancialRadarAction, handleFinancialRadarRead } from '../_lib/financialRadar.js';
import { collectUserEvidenceStoragePaths, removeUserEvidenceStoragePaths } from '../_lib/privacyStorage.js';
import { getCurrentInitialLegalAcceptance, TERMS_VERSION, PRIVACY_VERSION } from '../_lib/initialLegalAcceptance.js';

function jsonError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
}

async function handlePrivacyDeletionRequest(
  req: VercelRequest,
  res: VercelResponse,
  supabase: any,
  user: any,
  accessToken: string,
  financeBody: Record<string, any>,
) {

        if (financeBody.confirmation !== 'EXCLUIR MINHA CONTA') {
          return jsonError(res, 400, 'Para confirmar, informe exatamente EXCLUIR MINHA CONTA.');
        }

        const [subscriptionsResult, paymentsResult, acceptancesResult] = await Promise.all([
          supabase.from('subscriptions')
            .select('id,status,provider_subscription_id')
            .eq('user_id', user.id),
          supabase.from('payments')
            .select('id,status,provider_payment_id,subscription_id')
            .eq('user_id', user.id),
          supabase.from('contract_acceptances')
            .select('id')
            .eq('user_id', user.id),
        ]);

        if (subscriptionsResult.error || paymentsResult.error || acceptancesResult.error) {
          console.error('Falha ao verificar registros de cobrança/contrato antes da exclusão:', {
            subscriptions: subscriptionsResult.error?.message || null,
            payments: paymentsResult.error?.message || null,
            contractAcceptances: acceptancesResult.error?.message || null,
          });
          return jsonError(res, 503, 'Não foi possível verificar todos os registros vinculados. Nenhum dado foi apagado.');
        }

        const retainedCategories: string[] = [];
        if ((subscriptionsResult.data || []).length > 0) retainedCategories.push('billing_subscriptions');
        if ((paymentsResult.data || []).length > 0) retainedCategories.push('billing_payments');
        if ((acceptancesResult.data || []).length > 0) retainedCategories.push('contract_acceptance_evidence');

        const terminalSubscriptionStatuses = new Set(['canceled', 'expired']);
        const openSubscription = (subscriptionsResult.data || []).find((item: {status?: string}) =>
          !terminalSubscriptionStatuses.has(String(item.status || '').trim().toLowerCase())
        );
        if (openSubscription) {
          return jsonError(res, 409, 'Existe uma assinatura recorrente ativa ou em processamento, inclusive uma contratação ainda sem conciliação com o Asaas. Cancele ou concilie em Perfil > Minha assinatura antes de excluir a conta. Nenhuma informação foi apagada.');
        }

        const terminalPaymentStatuses = new Set([
          'received',
          'canceled',
          'refunded',
          'partially_refunded',
          'failed',
        ]);
        const openPayment = (paymentsResult.data || []).find((item: {status?: string}) =>
          !terminalPaymentStatuses.has(String(item.status || '').trim().toLowerCase())
        );
        if (openPayment) {
          return jsonError(res, 409, 'Existe uma cobrança avulsa pendente ou vencida vinculada a esta conta. Regularize-a ou solicite seu cancelamento ao suporte antes de excluir a conta. Nenhuma informação foi apagada.');
        }

        const { data: request, error: requestError } = await supabase
          .from('privacy_deletion_requests')
          .insert({ user_id: user.id, status: 'scheduled' })
          .select('id')
          .single();
        if (requestError || !request?.id) {
          console.error('Falha ao registrar solicitação de exclusão:', requestError?.message || 'sem identificador');
          return jsonError(res, 503, 'Não foi possível registrar a solicitação. Nenhum dado foi apagado.');
        }

        // Capture all objects under this UUID folder, including orphaned uploads.
        // If listing is incomplete, preserve the Auth account and stop.
        let evidencePaths: string[] = [];
        try {
          evidencePaths = await collectUserEvidenceStoragePaths(supabase, user.id);
        } catch (error) {
          await supabase.from('privacy_deletion_requests')
            .update({
              status: 'under_review',
              reviewed_at: new Date().toISOString(),
              operator_note: 'Inventário completo do Storage não confirmado; conta preservada para evitar exclusão parcial.',
            })
            .eq('id', request.id);
          console.error('Falha ao inventariar comprovantes antes da exclusão:', error instanceof Error ? error.message : 'erro desconhecido');
          return jsonError(res, 503, 'Não foi possível verificar todos os comprovantes. A conta não foi excluída.');
        }

        // Revoke refresh-token sessions before deleting the Auth user.
        // Previously issued access-token JWTs may remain valid until expiration.
        let sessionRevocationError: unknown = null;
        try {
          const result = await supabase.auth.admin.signOut(accessToken, 'global');
          sessionRevocationError = result.error;
        } catch (error) {
          sessionRevocationError = error;
        }
        if (sessionRevocationError) {
          await supabase.from('privacy_deletion_requests')
            .update({
              status: 'under_review',
              reviewed_at: new Date().toISOString(),
              operator_note: 'Revogação global das sessões não confirmada; conta preservada e requer análise operacional.',
            })
            .eq('id', request.id);
          console.error('Falha ao revogar sessões antes da exclusão:', sessionRevocationError instanceof Error ? sessionRevocationError.message : 'erro desconhecido');
          return jsonError(res, 503, 'Não foi possível encerrar todas as sessões com segurança. A conta não foi excluída.');
        }

        const { error: deleteError } = await supabase.auth.admin.deleteUser(user.id);
        if (deleteError) {
          await supabase.from('privacy_deletion_requests')
            .update({
              status: 'under_review',
              reviewed_at: new Date().toISOString(),
              operator_note: 'Exclusão automática não concluída; requer análise operacional.',
            })
            .eq('id', request.id);
          console.error('Falha ao excluir conta autenticada:', deleteError.message);
          return jsonError(res, 503, 'A solicitação foi registrada, mas a exclusão não foi concluída. Procure o suporte oficial.');
        }

        // Some historical subscription rows duplicate the Auth UUID in
        // metadata.externalReference. Remove only this exact value; preserve
        // provider IDs, event/reconciliation metadata and all other fields.
        let anonymizedSubscriptionMetadataRows = 0;
        let subscriptionMetadataScrubError: string | null = null;
        try {
          const { data: linkedSubscriptions, error: lookupError } = await supabase
            .from('subscriptions')
            .select('id,metadata')
            .eq('metadata->>externalReference', user.id);

          if (lookupError || !Array.isArray(linkedSubscriptions)) {
            throw new Error(lookupError?.message || 'Não foi possível verificar metadados de assinatura.');
          }

          for (const subscription of linkedSubscriptions) {
            if (!subscription?.id || !subscription.metadata || typeof subscription.metadata !== 'object' || Array.isArray(subscription.metadata)) {
              throw new Error('Metadado de assinatura inválido durante a limpeza de referência direta.');
            }
            if (subscription.metadata.externalReference !== user.id) continue;

            const metadata = { ...subscription.metadata };
            delete metadata.externalReference;

            const { data: updatedRows, error: updateError } = await supabase
              .from('subscriptions')
              .update({ metadata })
              .eq('id', subscription.id)
              .select('id');

            if (updateError || !Array.isArray(updatedRows) || updatedRows.length !== 1) {
              throw new Error(updateError?.message || 'Não foi possível remover referência direta dos metadados de assinatura.');
            }
            anonymizedSubscriptionMetadataRows += 1;
          }

          const { data: remainingMetadataReferences, error: verifyMetadataError } = await supabase
            .from('subscriptions')
            .select('id')
            .eq('metadata->>externalReference', user.id);

          if (verifyMetadataError || !Array.isArray(remainingMetadataReferences) || remainingMetadataReferences.length > 0) {
            throw new Error(verifyMetadataError?.message || 'Ainda existem referências diretas nos metadados de assinatura.');
          }
        } catch (error) {
          subscriptionMetadataScrubError = error instanceof Error
            ? error.message
            : 'Falha ao anonimizar referência direta dos metadados de assinatura.';
        }

        // Admin audit rows are retained, but their resource_id can contain the
        // deleted user's Auth UUID. Null only exact direct matches; keep the event
        // itself so the security audit trail is preserved without this link.
        let anonymizedAdminAuditRows = 0;
        let adminAuditScrubError: string | null = null;
        try {
          const { data: scrubbedRows, error: scrubError } = await supabase
            .from('admin_audit_logs')
            .update({ resource_id: null })
            .eq('resource_id', user.id)
            .select('id');
          if (scrubError) {
            adminAuditScrubError = scrubError.message || 'Falha ao remover referências diretas dos logs administrativos.';
          } else {
            anonymizedAdminAuditRows = Array.isArray(scrubbedRows) ? scrubbedRows.length : 0;
            const { data: remainingReferences, error: verifyError } = await supabase
              .from('admin_audit_logs')
              .select('id')
              .eq('resource_id', user.id);
            if (verifyError || !Array.isArray(remainingReferences) || remainingReferences.length > 0) {
              adminAuditScrubError = verifyError?.message || 'Ainda existem referências diretas nos logs administrativos.';
            }
          }
        } catch (error) {
          adminAuditScrubError = error instanceof Error ? error.message : 'Falha ao anonimizar referências de auditoria.';
        }

        // Deleting Auth removes evidence metadata by cascade, but not Storage objects.
        // Merge the pre-delete inventory with a post-delete scan, remove all paths,
        // and verify that the account folder is empty.
        let deletedEvidenceFiles = 0;
        try {
          const postDeletePaths = await collectUserEvidenceStoragePaths(supabase, user.id);
          const pathsToRemove = [...new Set([...evidencePaths, ...postDeletePaths])];
          deletedEvidenceFiles = await removeUserEvidenceStoragePaths(supabase, user.id, pathsToRemove);
          const leftovers = await collectUserEvidenceStoragePaths(supabase, user.id);
          if (leftovers.length > 0) {
            throw new Error('Ainda existem objetos privados no Storage depois da limpeza.');
          }
        } catch (error) {
          await supabase.from('privacy_deletion_requests')
            .update({
              status: 'under_review',
              reviewed_at: new Date().toISOString(),
              retained_categories: [...new Set([
                ...retainedCategories,
                ...(anonymizedAdminAuditRows > 0 ? ['admin_audit_history_anonymized'] : []),
                ...(adminAuditScrubError ? ['admin_audit_log_references_pending'] : []),
                ...(anonymizedSubscriptionMetadataRows > 0 ? ['subscription_external_reference_anonymized'] : []),
                ...(subscriptionMetadataScrubError ? ['subscription_metadata_references_pending'] : []),
                'private_storage_evidence',
              ])],
              operator_note: 'A conta Auth foi excluída, mas a remoção/verificação dos objetos privados falhou. Remediação operacional é necessária.',
              retention_reason: 'Limpeza técnica de comprovantes privados incompleta; não é retenção autorizada.',
            })
            .eq('id', request.id);
          console.error('Falha ao remover ou verificar comprovantes após exclusão:', error instanceof Error ? error.message : 'erro desconhecido');
          return res.status(202).json({
            ok: true,
            accountDeleted: true,
            completed: false,
            cleanupPending: true,
            deletedEvidenceFiles,
            message: 'A conta de acesso foi excluída, mas a limpeza dos arquivos privados precisa de revisão operacional.',
          });
        }

        if (anonymizedAdminAuditRows > 0) retainedCategories.push('admin_audit_history_anonymized');
        if (adminAuditScrubError) retainedCategories.push('admin_audit_log_references_pending');
        if (anonymizedSubscriptionMetadataRows > 0) retainedCategories.push('subscription_external_reference_anonymized');
        if (subscriptionMetadataScrubError) retainedCategories.push('subscription_metadata_references_pending');

        const completedAt = new Date().toISOString();
        const deletionCompleted = retainedCategories.length === 0;
        const { error: completionError } = await supabase
          .from('privacy_deletion_requests')
          .update({
            status: deletionCompleted ? 'completed' : 'under_review',
            completed_at: deletionCompleted ? completedAt : null,
            reviewed_at: completedAt,
            retained_categories: retainedCategories,
            retention_reason: deletionCompleted
              ? 'Dados operacionais da conta e arquivos privados removidos; nenhuma categoria de cobrança, contrato ou auditoria foi encontrada para retenção neste registro.'
              : 'Registros mínimos de cobrança, contrato e/ou trilha administrativa foram preservados. Referências diretas ao UUID do titular nos logs administrativos são removidas; ainda é necessária revisão formal da base legal, finalidade e prazo de cada categoria. Não declarar anonimização completa dos dados do provedor.',
            operator_note: deletionCompleted
              ? null
              : adminAuditScrubError
                ? 'A conta foi removida, mas a limpeza das referências diretas de auditoria não foi confirmada; revisar antes de encerrar a solicitação.'
                : 'Conta Auth e arquivos privados excluídos. Revisar necessidade, prazo e base legal dos registros preservados antes de marcar a solicitação como concluída.',
          })
          .eq('id', request.id);

        if (completionError) {
          console.error('Conta excluída, mas atualização do registro da solicitação falhou:', completionError.message);
          return res.status(202).json({
            ok: true,
            accountDeleted: true,
            completed: false,
            cleanupPending: true,
            deletedEvidenceFiles,
            message: 'A conta e os arquivos privados foram removidos, mas o registro da solicitação exige revisão operacional.',
          });
        }

        return res.status(deletionCompleted ? 200 : 202).json({
          ok: true,
          accountDeleted: true,
          completed: deletionCompleted,
          reviewRequired: !deletionCompleted,
          adminAuditReferencesAnonymized: anonymizedAdminAuditRows,
          subscriptionMetadataReferencesAnonymized: anonymizedSubscriptionMetadataRows,
          deletedEvidenceFiles,
          retainedCategories,
          message: deletionCompleted
            ? 'Conta e arquivos privados excluídos.'
            : 'Conta e arquivos privados excluídos. Registros mínimos de cobrança/contrato foram preservados sem vínculo user_id e precisam de revisão da base legal e do prazo de retenção; a solicitação permanece em análise.',
        });
      
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const query = (req as VercelRequest & {
    query?: Record<string, string | string[] | undefined>;
  }).query;
  const publicRoute = query?.public;
  if (req.method === 'GET' && (publicRoute === 'legal-profile' || (Array.isArray(publicRoute) && publicRoute.includes('legal-profile')))) {
    const supplier = getLegalSupplierProfile();
    if (!supplier.ready || !supplier.profile) {
      return jsonError(res, 503, 'Identificação pública do fornecedor ainda não está configurada.');
    }
    return res.status(200).json({ ok: true, supplier: supplier.profile });
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return jsonError(res, 405, 'Method Not Allowed');
  }

  try {
    const context = await getAuthenticatedUser(req);
    if (!context) return jsonError(res, 401, 'Sessão inválida ou expirada.');

    const { supabase, user, accessToken } = context;

    const financeResource = query?.resource;
    if (req.method === 'POST') {
      let parsedBody: unknown = req.body;
      if (typeof parsedBody === 'string') {
        try { parsedBody = JSON.parse(parsedBody || '{}'); } catch { return jsonError(res, 400, 'Dados financeiros inválidos.'); }
      }
      const action = typeof parsedBody === 'object' && parsedBody !== null && !Array.isArray(parsedBody)
        ? (parsedBody as Record<string, unknown>).action
        : null;
      if (action === 'privacy_request_deletion') {
        // Privacy rights remain available even when no legal acknowledgement is recorded.
        return await handlePrivacyDeletionRequest(req, res, supabase, user, accessToken, parsedBody as Record<string, any>);
      }
    }
    const acceptance = await getCurrentInitialLegalAcceptance(supabase, user.id);

    if (req.method === 'GET' && financeResource === 'initial-legal-acceptance') {
      return res.status(200).json({
        ok: true, accepted: Boolean(acceptance), acceptance,
        termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION,
      });
    }

    if (req.method === 'GET' && financeResource === 'checkout-preview') {
      if (!acceptance) return jsonError(res, 428, 'Confirme os documentos legais antes de contratar um plano.');
      const { data: account, error } = await supabase
        .from('billing_accounts')
        .select('trial_ends_at')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error || !account?.trial_ends_at) {
        console.error('Falha ao consultar período gratuito para prévia do checkout:', error?.message || 'trial ausente');
        return jsonError(res, 503, 'Não foi possível calcular a primeira data de cobrança.');
      }
      const trialEndsAt = account.trial_ends_at;
      return res.status(200).json({
        ok: true,
        trialEndsAt,
        firstChargeDate: getFirstChargeDate(trialEndsAt),
      });
    }
    if (!acceptance && !(req.method === 'POST')) {
      return jsonError(res, 428, 'Confirme os documentos legais antes de acessar os recursos financeiros.');
    }

    if (req.method === 'GET' && (financeResource === 'finance-radar' || (Array.isArray(financeResource) && financeResource.includes('finance-radar')))) {
      return await handleFinancialRadarRead(req, res, { supabase, user });
    }
    if (req.method === 'GET' && (financeResource === 'finance-recovery' || (Array.isArray(financeResource) && financeResource.includes('finance-recovery')))) {
      return await handleFinanceRecoveryRead(req, res, { supabase, user });
    }
    if (req.method === 'POST') {
      let body: unknown = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body || '{}'); } catch { return jsonError(res, 400, 'Dados financeiros inválidos.'); }
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body) || !('action' in body) || typeof (body as {action?: unknown}).action !== 'string' || (!(body as {action: string}).action.startsWith('finance_') && (body as {action: string}).action !== 'privacy_request_deletion' && (body as {action: string}).action !== 'register_initial_legal_acceptance')) {
        return jsonError(res, 400, 'Operação financeira não reconhecida.');
      }
      const financeBody = body as Record<string, any>;
      if (financeBody.action === 'register_initial_legal_acceptance') {
        if (financeBody.acknowledged !== true ||
            financeBody.termsVersion !== TERMS_VERSION ||
            financeBody.privacyVersion !== PRIVACY_VERSION) {
          return jsonError(res, 400, 'Confirme as versões vigentes dos Termos de Uso e da Política de Privacidade.');
        }
        const { data, error } = await supabase.rpc('register_initial_legal_acceptance', {
          p_user_id: user.id,
          p_terms_version: TERMS_VERSION,
          p_privacy_version: PRIVACY_VERSION,
        });
        if (error || !data || typeof data !== 'object') {
          console.error('Falha ao registrar aceite legal inicial:', error?.message || 'resposta inválida');
          return jsonError(res, 503, 'Não foi possível registrar o aceite. O período gratuito não foi iniciado.');
        }
        const confirmed = await getCurrentInitialLegalAcceptance(supabase, user.id);
        if (!confirmed) return jsonError(res, 503, 'O servidor não confirmou o registro do aceite.');
        return res.status(200).json({
          ok: true, accepted: true, acceptance: confirmed,
          trial: {
            startedAt: (data as Record<string, unknown>).trialStartedAt ?? null,
            endsAt: (data as Record<string, unknown>).trialEndsAt ?? null,
            accessStatus: (data as Record<string, unknown>).accessStatus ?? null,
          },
        });
      }
      if (financeBody.action !== 'privacy_request_deletion' && !acceptance) {
        return jsonError(res, 428, 'Confirme os documentos legais antes de executar operações financeiras.');
      }
      if (financeBody.action === 'register_initial_legal_acceptance') {
        return jsonError(res, 400, 'A confirmação dos documentos deve ser enviada pelo fluxo oficial de aceite.');
      }
            if (await handleFinancialRadarAction(req, res, supabase, user.id, financeBody)) return;
      return await handleFinanceRecoveryAction(req, res, { supabase, user }, financeBody);
    }

    // A billing account is created atomically by the legal-acceptance RPC only.
    if (!acceptance) {
      return res.status(200).json({
        ok: true,
        legalAcceptanceRequired: true,
        account: null,
      });
    }

    const { data: account, error: accountError } = await supabase
      .from('billing_accounts')
      .select('trial_started_at, trial_ends_at, access_status, current_plan_key, current_subscription_id')
      .eq('user_id', user.id)
      .single();

    if (accountError || !account) {
      console.error('Falha ao consultar conta de cobrança:', accountError?.message);
      return jsonError(res, 503, 'Não foi possível consultar o status da assinatura.');
    }

    let accessStatus = account.access_status;
    let currentPlanKey = account.current_plan_key;
    const now = Date.now();
    const trialEndsAt = new Date(account.trial_ends_at).getTime();
    let canceledAccessEndsAt: number | null = null;
    if (account.current_subscription_id) {
      const { data: linkedSubscription, error: linkedSubscriptionError } = await supabase
        .from('subscriptions')
        .select('status, metadata, current_period_end')
        .eq('id', account.current_subscription_id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (linkedSubscriptionError) {
        console.error('Falha ao validar o prazo de acesso após cancelamento:', linkedSubscriptionError.message);
        return jsonError(res, 503, 'Não foi possível validar o prazo de acesso da assinatura.');
      }
      if (linkedSubscription?.status === 'canceled') {
        const metadataEnd = typeof linkedSubscription.metadata?.accessEndsAt === 'string'
          ? Date.parse(linkedSubscription.metadata.accessEndsAt)
          : Number.NaN;
        const periodEnd = typeof linkedSubscription.current_period_end === 'string'
          ? Date.parse(linkedSubscription.current_period_end)
          : Number.NaN;
        canceledAccessEndsAt = Number.isFinite(metadataEnd)
          ? metadataEnd
          : Number.isFinite(periodEnd)
            ? periodEnd
            : now;
      }
    }

    const accessPeriodExpired = canceledAccessEndsAt !== null && now >= canceledAccessEndsAt;
    const trialExpired = accessStatus === 'trial' && now >= trialEndsAt;
    if ((accessPeriodExpired || trialExpired) && accessStatus !== 'expired') {
      const { error: updateError } = await supabase
        .from('billing_accounts')
        .update({ access_status: 'expired', current_plan_key: null, updated_at: new Date().toISOString() })
        .eq('user_id', user.id)
        .eq('access_status', accessStatus);
      if (updateError) {
        console.error('Falha ao encerrar o período de acesso:', updateError.message);
        return jsonError(res, 503, 'Não foi possível validar o encerramento do período de acesso.');
      }
      accessStatus = 'expired';
      currentPlanKey = null;
    }

    let planName: string | null = null;
    if (currentPlanKey) {
      planName = ({
        essencial: 'Essencial Básico',
        profissional: 'Copiloto Intermediário',
        pro: 'Copiloto PRO',
      } as Record<string, string>)[currentPlanKey] || null;
    }

    // Exibe a contratação vinculada à conta sem confundir assinatura criada
    // com pagamento confirmado. O vínculo é sempre limitado ao usuário autenticado.
    let subscriptionSummary: Record<string, unknown> | null = null;
    if (account.current_subscription_id) {
      const { data: subscription, error: subscriptionError } = await supabase
        .from('subscriptions')
        .select('id, plan_key, status, value, billing_type, next_due_date, provider_subscription_id, created_at, metadata, current_period_end')
        .eq('id', account.current_subscription_id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (subscriptionError) {
        console.error('Falha ao consultar assinatura vinculada:', subscriptionError.message);
        return jsonError(res, 503, 'Não foi possível consultar os detalhes da contratação.');
      }

      if (subscription) {
        const { data: payment, error: paymentError } = await supabase
          .from('payments')
          .select('id, provider_payment_id, status, value, billing_type, due_date, payment_date, invoice_url')
          .eq('subscription_id', subscription.id)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (paymentError) {
          console.error('Falha ao consultar cobrança da assinatura:', paymentError.message);
          return jsonError(res, 503, 'Não foi possível consultar a cobrança da contratação.');
        }

        let gatewayStatus: string | null = null;
        let gatewayPaymentStatus: string | null = null;
        let gatewayPaymentDate: string | null = null;
        let gatewayInvoiceUrl: string | null = null;
        // Consultas GET restritas aos IDs já vinculados à própria conta.
        // Se o Asaas estiver indisponível, os dados locais continuam visíveis.
        if (subscription.provider_subscription_id) {
          try {
            const remoteSubscription = await asaasRequest<{ status?: string }>(
              `/subscriptions/${encodeURIComponent(subscription.provider_subscription_id)}`,
            );
            gatewayStatus = remoteSubscription.status || null;
          } catch (error) {
            console.warn('Consulta de leitura da assinatura no Asaas indisponível:', error instanceof Error ? error.message : 'erro desconhecido');
          }
        }
        if (payment?.provider_payment_id) {
          try {
            const remotePayment = await asaasRequest<{ status?: string; paymentDate?: string; invoiceUrl?: string }>(
              `/payments/${encodeURIComponent(payment.provider_payment_id)}`,
            );
            gatewayPaymentStatus = remotePayment.status || null;
            gatewayPaymentDate = remotePayment.paymentDate || null;
            gatewayInvoiceUrl = remotePayment.invoiceUrl || null;
          } catch (error) {
            console.warn('Consulta de leitura da cobrança no Asaas indisponível:', error instanceof Error ? error.message : 'erro desconhecido');
          }
        }

        const subscriptionPlanName = ({
          essencial: 'Essencial Básico',
          profissional: 'Copiloto Intermediário',
          pro: 'Copiloto PRO',
        } as Record<string, string>)[subscription.plan_key] || subscription.plan_key;

        subscriptionSummary = {
          id: subscription.id,
          createdAt: subscription.created_at ?? null,
          planKey: subscription.plan_key,
          planName: subscriptionPlanName,
          status: subscription.status,
          currentPeriodEnd: subscription.current_period_end ?? null,
          accessEndsAt: typeof subscription.metadata?.accessEndsAt === 'string'
            ? subscription.metadata.accessEndsAt
            : null,
          gatewayStatus,
          value: subscription.value,
          billingType: subscription.billing_type,
          nextDueDate: subscription.next_due_date,
          providerSubscriptionId: subscription.provider_subscription_id,
          payment: payment ? {
            id: payment.id,
            providerPaymentId: payment.provider_payment_id,
            status: payment.status,
            gatewayStatus: gatewayPaymentStatus,
            value: payment.value,
            billingType: payment.billing_type,
            dueDate: payment.due_date,
            paymentDate: gatewayPaymentDate || payment.payment_date,
            invoiceUrl: gatewayInvoiceUrl || payment.invoice_url,
          } : null,
        };
      }
    }

    const legalSupplier = getLegalSupplierProfile();
    return res.status(200).json({
      ok: true,
      legalSupplierProfileReady: legalSupplier.ready,
      legalSupplierProfile: legalSupplier.profile,
      account: {
        trialStartedAt: account.trial_started_at,
        trialEndsAt: account.trial_ends_at,
        accessStatus,
        planKey: currentPlanKey,
        planName,
        currentSubscriptionId: account.current_subscription_id,
        subscription: subscriptionSummary,
        // Preserve the original trial countdown while a paid plan is active.
        // The access status controls entitlement; it must not erase the trial history.
        remainingTrialDays: ['trial', 'active'].includes(accessStatus)
          ? Math.max(0, Math.ceil((trialEndsAt - now) / 86400000))
          : 0,
      },
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'status' in error && Number((error as { status?: number }).status) === 429) {
      const retryAfter = 'retryAfterSeconds' in error ? Number((error as { retryAfterSeconds?: number }).retryAfterSeconds) : 60;
      res.setHeader('Retry-After', String(Math.max(1, Math.min(60, retryAfter || 60))));
      return jsonError(res, 429, error instanceof Error ? error.message : 'Limite de requisições atingido.');
    }
    console.error('Erro ao consultar status de cobrança:', error instanceof Error ? error.message : 'erro desconhecido');
    return jsonError(res, 503, 'Serviço de cobrança temporariamente indisponível.');
  }
}
