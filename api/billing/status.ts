import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthenticatedUser } from '../_lib/userAuth.js';
import { asaasRequest } from '../_lib/asaas.js';
import { getLegalSupplierProfile } from '../_lib/legalProfile.js';
import { getFirstChargeDate } from '../_lib/billingDate.js';
import { handleFinanceRecoveryAction, handleFinanceRecoveryRead } from '../_lib/financeRecovery.js';
import { handleFinancialRadarAction, handleFinancialRadarRead } from '../_lib/financialRadar.js';

function jsonError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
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

    const { supabase, user } = context;

    const financeResource = query?.resource;
    if (req.method === 'GET' && financeResource === 'checkout-preview') {
      const { data: account, error } = await supabase
        .from('billing_accounts')
        .select('trial_ends_at')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) {
        console.error('Falha ao consultar período gratuito para prévia do checkout:', error.message);
        return jsonError(res, 503, 'Não foi possível calcular a primeira data de cobrança.');
      }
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
      if (typeof body !== 'object' || body === null || Array.isArray(body) || !('action' in body) || typeof (body as {action?: unknown}).action !== 'string' || !(body as {action: string}).action.startsWith('finance_')) {
        return jsonError(res, 400, 'Operação financeira não reconhecida.');
      }
      const financeBody = body as Record<string, any>;
      if (financeBody.action === 'privacy_request_deletion') {
        const confirmation = financeBody.confirmation;
        if (confirmation !== 'SOLICITAR EXCLUSAO') {
          return jsonError(res, 400, 'Confirmação de solicitação inválida.');
        }

        const { data: activeSubscriptions, error: subscriptionError } = await supabase
          .from('subscriptions')
          .select('id,status')
          .eq('user_id', user.id)
          .in('status', ['active','pending','past_due','awaiting_payment']);
        if (subscriptionError) {
          console.error('Falha ao verificar contratos antes da solicitação de exclusão:', subscriptionError.message);
          return jsonError(res, 503, 'Não foi possível verificar a situação contratual.');
        }
        if (Array.isArray(activeSubscriptions) && activeSubscriptions.length > 0) {
          return jsonError(res, 409, 'Há uma contratação ou cobrança pendente vinculada à conta. Regularize ou solicite o cancelamento antes de prosseguir.');
        }

        const { data: existingRequest, error: existingError } = await supabase
          .from('privacy_deletion_requests')
          .select('id,status,requested_at')
          .eq('user_id', user.id)
          .in('status', ['received','under_review','scheduled'])
          .maybeSingle();
        if (existingError) {
          console.error('Falha ao consultar solicitação de exclusão existente:', existingError.message);
          return jsonError(res, 503, 'Não foi possível consultar sua solicitação.');
        }
        if (existingRequest) {
          return res.status(200).json({ ok: true, request: existingRequest, alreadyRequested: true });
        }

        const { data: deletionRequest, error: insertError } = await supabase
          .from('privacy_deletion_requests')
          .insert({ user_id: user.id, status: 'received' })
          .select('id,status,requested_at')
          .single();
        if (insertError || !deletionRequest) {
          console.error('Falha ao registrar solicitação de exclusão:', insertError?.message);
          return jsonError(res, 503, 'Não foi possível registrar sua solicitação.');
        }
        return res.status(201).json({ ok: true, request: deletionRequest, alreadyRequested: false });
      }
      if (await handleFinancialRadarAction(req, res, supabase, user.id, financeBody)) return;
      return await handleFinanceRecoveryAction(req, res, { supabase, user }, financeBody);
    }

    // The first authenticated request creates the authoritative trial window.
    const signupDate = typeof user.created_at === 'string' && Number.isFinite(Date.parse(user.created_at))
      ? new Date(user.created_at)
      : new Date();
    const trialStartedAt = signupDate.toISOString();
    const trialEndsAtIso = new Date(signupDate.getTime() + 30 * 86400000).toISOString();

    const { error: createError } = await supabase
      .from('billing_accounts')
      .upsert({
        user_id: user.id,
        trial_started_at: trialStartedAt,
        trial_ends_at: trialEndsAtIso,
      }, { onConflict: 'user_id', ignoreDuplicates: true });

    if (createError) {
      console.error('Falha ao inicializar conta de cobrança:', createError.message);
      return jsonError(res, 503, 'Não foi possível inicializar o período de avaliação.');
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
