import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthenticatedUser } from '../_lib/userAuth.js';
import { AsaasApiError, asaasRequest, getAsaasEnvironment, isValidCpfCnpj } from '../_lib/asaas.js';
import { resolveAsaasCustomerRecovery } from '../_lib/asaasCustomerRecovery.js';

const PLANS = {
  essencial: { name: 'Essencial Básico', value: 19.90 },
  profissional: { name: 'Copiloto Intermediário', value: 29.90 },
  pro: { name: 'Copiloto PRO', value: 39.90 },
} as const;

type PlanKey = keyof typeof PLANS;
type BillingType = 'PIX' | 'BOLETO';

function getApprovedContractVersions() {
  return {
    termsVersion: (process.env.COPILOTO_APPROVED_TERMS_VERSION || '2026-12-10-draft-1').trim(),
    privacyVersion: (process.env.COPILOTO_APPROVED_PRIVACY_VERSION || '2026-12-10-draft-1').trim(),
  };
}
const isDraftContractVersion = (version: string) => /draft|minuta|rascunho/i.test(version);

// Runtime marker makes the deployed function revision verifiable independently of the frontend bundle.
const CHECKOUT_RUNTIME_REVISION = 'checkout-reconcile-2026-11-30-v2';

function sendError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
}

function describeAsaasFailure(error: unknown) {
  if (error instanceof AsaasApiError) {
    const rawMessage = error.message.replace(/^Asaas recusou a requisição: /i, '').trim();
    const detail = rawMessage.slice(0, 220);
    const hasProviderResponse = /^Asaas (?:recusou a requisição|retornou HTTP)/i.test(error.message);
    let message = 'Não foi possível confirmar a comunicação com o Asaas.';

    if (/Credencial do Asaas ausente/i.test(error.message)) {
      message = 'ASAAS_API_KEY não está configurada no ambiente desta implantação Preview.';
    } else if (/ASAAS_API_KEY não corresponde/i.test(error.message)) {
      message = error.message;
    } else if (error.status === 401) {
      message = 'O Asaas recusou a chave de API (HTTP 401). No Preview, ASAAS_ENVIRONMENT deve ser sandbox e ASAAS_API_KEY deve ser uma chave Sandbox ativa, iniciada por $aact_hmlg_.';
    } else if (error.status === 403) {
      message = 'O Asaas autenticou a requisição, mas negou a permissão (HTTP 403). Verifique as permissões e a situação da conta Sandbox.';
    } else if (error.status === 400 || error.status === 422) {
      message = `O Asaas rejeitou os dados enviados (HTTP ${error.status})${detail ? `: ${detail}` : '.'}`;
    } else if (error.status === 429) {
      message = 'O Asaas limitou temporariamente as requisições (HTTP 429). Aguarde antes de tentar novamente.';
    } else if (hasProviderResponse && error.status >= 500) {
      message = `O Asaas apresentou uma falha temporária (HTTP ${error.status}). O resultado será reconciliado antes de qualquer repetição.`;
    } else if (detail) {
      message = detail;
    }

    return {
      status: error.status >= 400 && error.status < 500 ? 502 : 503,
      definitive: error.status >= 400 && error.status < 500,
      providerHttpStatus: hasProviderResponse ? error.status : null,
      providerError: detail || error.message.slice(0, 220),
      message,
    };
  }

  return {
    status: 502,
    definitive: false,
    providerHttpStatus: null,
    providerError: 'Falha de comunicação sem resposta HTTP confirmada.',
    message: 'A conexão com o Asaas falhou sem uma resposta conclusiva. A reserva será mantida e consultada antes de qualquer nova criação.',
  };
}

function parseBody(body: unknown): Record<string, any> | null {
  try {
    const value = typeof body === 'string' ? JSON.parse(body || '{}') : body;
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, any> : null;
  } catch {
    return null;
  }
}

function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('X-Copiloto-Checkout-Revision', CHECKOUT_RUNTIME_REVISION);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method Not Allowed');
  }

  try {
    const context = await getAuthenticatedUser(req);
    if (!context) return sendError(res, 401, 'Sessão inválida ou expirada.');

    const body = parseBody(req.body);
    if (!body) return sendError(res, 400, 'Dados de contratação inválidos.');

    const { supabase, user } = context;
    if (body.action === 'cancel_subscription') {
      const { data: account, error: accountError } = await supabase
        .from('billing_accounts')
        .select('current_subscription_id,trial_ends_at,access_status')
        .eq('user_id', user.id)
        .maybeSingle();
      if (accountError) return sendError(res, 503, 'Não foi possível consultar a assinatura desta conta.');
      if (!account?.current_subscription_id) return sendError(res, 404, 'Nenhuma assinatura vinculada foi encontrada para esta conta.');

      const { data: subscription, error: subscriptionError } = await supabase
        .from('subscriptions')
        .select('id, provider_subscription_id, status, metadata, current_period_end')
        .eq('id', account.current_subscription_id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (subscriptionError) return sendError(res, 503, 'Não foi possível consultar os detalhes da assinatura.');
      if (!subscription) return sendError(res, 404, 'A assinatura vinculada não foi encontrada.');
      if (subscription.status === 'canceled') {
        return res.status(200).json({ ok: true, canceled: true, alreadyCanceled: true });
      }
      if (!subscription.provider_subscription_id) {
        return sendError(res, 409, 'A contratação ainda não possui identificador confirmado no Asaas. É necessária conciliação antes do cancelamento; nenhuma alteração foi executada.');
      }

      try {
        await asaasRequest(`/subscriptions/${encodeURIComponent(subscription.provider_subscription_id)}`, {
          method: 'DELETE',
        });
      } catch (error) {
        // A missing remote subscription is already inactive; reconcile its local status.
        if (!(error instanceof AsaasApiError) || error.status !== 404) {
          const failure = describeAsaasFailure(error);
          console.error('Cancelamento Asaas não confirmado:', {
            providerHttpStatus: failure.providerHttpStatus,
            providerError: failure.providerError,
          });
          return sendError(res, failure.status, failure.message);
        }
      }

      const canceledAt = new Date().toISOString();
      const now = Date.parse(canceledAt);
      const paidPeriodEnd = subscription.current_period_end
        ? Date.parse(subscription.current_period_end)
        : Number.NaN;
      const trialEndsAt = account.trial_ends_at
        ? Date.parse(account.trial_ends_at)
        : Number.NaN;
      const accessEndsAtMs = Number.isFinite(paidPeriodEnd) && paidPeriodEnd > now
        ? paidPeriodEnd
        : Number.isFinite(trialEndsAt) && trialEndsAt > now
          ? trialEndsAt
          : now;
      const accessEndsAt = new Date(accessEndsAtMs).toISOString();

      const { error: saveCancellationError } = await supabase
        .from('subscriptions')
        .update({
          status: 'canceled',
          canceled_at: canceledAt,
          metadata: {
            ...(subscription.metadata || {}),
            canceledAt,
            accessEndsAt,
            cancellationRequestedBy: user.id,
            cancellationProvider: 'asaas',
          },
          updated_at: canceledAt,
        })
        .eq('id', subscription.id)
        .eq('user_id', user.id);
      if (saveCancellationError) {
        console.error('Asaas cancelou a assinatura, mas o estado local não foi atualizado:', saveCancellationError.message);
        return sendError(res, 503, 'O Asaas confirmou o cancelamento, mas o registro local não foi atualizado. Entre em contato com o suporte antes de repetir qualquer contratação.');
      }

      if (accessEndsAtMs <= now) {
        const { error: expireError } = await supabase
          .from('billing_accounts')
          .update({ access_status: 'expired', current_plan_key: null, updated_at: canceledAt })
          .eq('user_id', user.id)
          .eq('current_subscription_id', subscription.id);
        if (expireError) {
          console.error('Cancelamento confirmado, mas não foi possível expirar o acesso local:', expireError.message);
          return sendError(res, 503, 'O cancelamento foi confirmado no Asaas, mas o acesso ainda requer atualização pelo suporte.');
        }
      }

      return res.status(200).json({
        ok: true,
        canceled: true,
        canceledAt,
        accessEndsAt,
        message: 'Cancelamento confirmado pelo Asaas. As cobranças recorrentes futuras foram interrompidas; o acesso permanece até o fim do período já pago ou do teste gratuito, quando aplicável.',
      });
    }

    const planKey = String(body.planKey || '') as PlanKey;
    const plan = PLANS[planKey];
    if (!plan) return sendError(res, 400, 'Plano selecionado inválido.');

    const billingType = String(body.billingType || '') as BillingType;
    if (billingType !== 'PIX' && billingType !== 'BOLETO') {
      return sendError(res, 400, 'Forma de pagamento inválida. Escolha Pix ou boleto.');
    }

    const customerName = String(body.customerName || '').trim().slice(0, 120);
    const cpfCnpj = String(body.cpfCnpj || '').replace(/\D/g, '');
    if (customerName.length < 3 || !isValidCpfCnpj(cpfCnpj)) {
      return sendError(res, 400, 'Informe nome e CPF/CNPJ válidos para o cadastro de cobrança.');
    }

    const email = user.email;
    if (!email) return sendError(res, 400, 'A conta autenticada não possui e-mail confirmado.');

    // Read approval versions at request time so runtime configuration is authoritative.
    const approvedVersions = getApprovedContractVersions();

    // Fail closed: internal draft documents are not approved for public contracting.
    // Subscription cancellation is handled above and remains available to existing customers.
    if (
      process.env.COPILOTO_PUBLIC_CONTRACTS_APPROVED !== 'true' ||
      isDraftContractVersion(approvedVersions.termsVersion) ||
      isDraftContractVersion(approvedVersions.privacyVersion)
    ) {
      return sendError(res, 503, 'A contratação está temporariamente indisponível enquanto os documentos finais e a identificação do fornecedor não estiverem aprovados.');
    }
    if (
      body.contractAccepted !== true ||
      body.termsVersion !== approvedVersions.termsVersion ||
      body.privacyVersion !== approvedVersions.privacyVersion
    ) {
      return sendError(res, 400, 'O aceite dos documentos contratuais está ausente ou desatualizado. Revise os documentos e confirme novamente.');
    }

    const contractAcceptance = {
      termsVersion: approvedVersions.termsVersion,
      privacyVersion: approvedVersions.privacyVersion,
      acceptedAt: new Date().toISOString(),
      acceptanceMethod: 'explicit_checkout_checkbox',
      planKey,
      monthlyValue: plan.value,
      billingType,
    };

    // Validate environment and credentials before creating any local reservation.
    try {
      await asaasRequest('/myAccount/status/');
    } catch (error) {
      const failure = describeAsaasFailure(error);
      console.error('Pré-validação do Asaas falhou:', {
        providerHttpStatus: failure.providerHttpStatus,
        providerError: failure.providerError,
      });
      return sendError(res, failure.status, failure.message);
    }

    const signupDate = typeof user.created_at === 'string' && Number.isFinite(Date.parse(user.created_at))
      ? new Date(user.created_at)
      : new Date();
    const trialStartedAt = signupDate.toISOString();
    const trialEndsAt = new Date(signupDate.getTime() + 30 * 86400000).toISOString();

    const { error: accountCreateError } = await supabase
      .from('billing_accounts')
      .upsert({
        user_id: user.id,
        trial_started_at: trialStartedAt,
        trial_ends_at: trialEndsAt,
      }, { onConflict: 'user_id', ignoreDuplicates: true });
    if (accountCreateError) {
      console.error('Falha ao inicializar conta de cobrança:', accountCreateError.message);
      return sendError(res, 503, 'Não foi possível inicializar a conta de cobrança.');
    }

    const { data: account, error: accountError } = await supabase
      .from('billing_accounts')
      .select('trial_ends_at, access_status, current_subscription_id')
      .eq('user_id', user.id)
      .single();
    if (accountError || !account) return sendError(res, 503, 'Não foi possível consultar o período de avaliação.');

    const externalReference = `copiloto:${user.id}:${planKey}`;

    const { data: existingSubscription, error: existingSubscriptionError } = await supabase
      .from('subscriptions')
      .select('id, provider_subscription_id, provider_customer_id, status, plan_key, billing_type, metadata, next_due_date')
      .eq('user_id', user.id)
      .in('status', ['pending', 'active', 'overdue'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingSubscriptionError) {
      console.error('Falha ao verificar assinatura existente:', existingSubscriptionError.message);
      return sendError(res, 503, 'Não foi possível verificar uma assinatura anterior.');
    }

    let asaasCustomerLookupPerformed = false;
    if (existingSubscription) {
      const canReconcileCustomer = existingSubscription.status === 'pending'
        && !existingSubscription.provider_subscription_id
        && !existingSubscription.provider_customer_id
        && existingSubscription.metadata?.checkoutResult === 'customer_creation_unknown';
      const canReconcileSubscription = existingSubscription.status === 'pending'
        && !existingSubscription.provider_subscription_id
        && Boolean(existingSubscription.provider_customer_id);

      if (!canReconcileCustomer && !canReconcileSubscription) {
        return res.status(409).json({
          ok: false,
          error: 'Já existe uma assinatura ou contratação em aberto para esta conta.',
          subscriptionId: existingSubscription.provider_subscription_id,
          status: existingSubscription.status,
        });
      }

      if (canReconcileSubscription) {
        const previousExternalReference = `copiloto:${user.id}:${existingSubscription.plan_key}`;
        try {
          const subscriptionList = await asaasRequest<{
            data?: Array<{
              id?: string;
              customer?: string;
              externalReference?: string;
              nextDueDate?: string;
              billingType?: string;
              value?: number;
            }>;
          }>(`/subscriptions?externalReference=${encodeURIComponent(previousExternalReference)}&limit=100`);
          const matches = (subscriptionList.data ?? []).filter(
            remote => remote.id && remote.externalReference === previousExternalReference,
          );

          if (matches.length > 1) {
            return sendError(res, 409, 'Foram encontradas várias assinaturas Asaas para esta contratação. Nenhuma nova assinatura foi criada; é necessária conciliação.');
          }

          if (matches.length === 1) {
            const recovered = matches[0];
            const previousPlan = PLANS[existingSubscription.plan_key as PlanKey];
            const valueMatches = previousPlan && Number(recovered.value) === previousPlan.value;
            const customerMatches = !recovered.customer
              || recovered.customer === existingSubscription.provider_customer_id;
            const billingTypeMatches = !recovered.billingType
              || recovered.billingType === existingSubscription.billing_type;

            if (!valueMatches || !customerMatches || !billingTypeMatches) {
              return sendError(res, 409, 'A assinatura localizada no Asaas não corresponde integralmente à reserva local. Ela foi preservada para conciliação segura; nenhuma nova assinatura foi criada.');
            }

            const reconciledAt = new Date().toISOString();
            const { data: recoveredLocal, error: recoverSubscriptionError } = await supabase
              .from('subscriptions')
              .update({
                provider_subscription_id: recovered.id,
                provider_customer_id: existingSubscription.provider_customer_id,
                next_due_date: recovered.nextDueDate || existingSubscription.next_due_date,
                metadata: {
                  ...existingSubscription.metadata,
                  checkoutReservation: false,
                  checkoutResult: 'subscription_recovered_after_inconclusive_response',
                  reconciledAt,
                  ...(existingSubscription.plan_key === planKey ? { contractAcceptance } : {}),
                },
                updated_at: reconciledAt,
              })
              .eq('id', existingSubscription.id)
              .eq('user_id', user.id)
              .select('id')
              .single();

            if (recoverSubscriptionError || !recoveredLocal) {
              console.error('Falha ao vincular assinatura recuperada do Asaas:', recoverSubscriptionError?.message);
              return sendError(res, 503, 'A assinatura foi localizada no Asaas, mas não foi possível concluir o vínculo local. A reserva foi preservada para não duplicar a cobrança.');
            }

            const { error: recoveredAccountError } = await supabase
              .from('billing_accounts')
              .update({
                current_subscription_id: existingSubscription.id,
                current_plan_key: existingSubscription.plan_key,
                updated_at: reconciledAt,
              })
              .eq('user_id', user.id);

            if (recoveredAccountError) {
              console.error('Falha ao vincular conta à assinatura recuperada:', recoveredAccountError.message);
              return sendError(res, 503, 'A assinatura foi recuperada e vinculada localmente, mas falta concluir o vínculo da conta.');
            }

            if (existingSubscription.plan_key !== planKey) {
              return sendError(res, 409, `A contratação anterior do plano ${previousPlan.name} foi localizada e recuperada. Para evitar duas assinaturas, esta tentativa não criou outra.`);
            }

            const asaasEnvironment = getAsaasEnvironment();
            return res.status(201).json({
              ok: true,
              subscriptionId: recovered.id,
              planKey: existingSubscription.plan_key,
              planName: previousPlan.name,
              monthlyValue: previousPlan.value,
              billingType: existingSubscription.billing_type,
              nextDueDate: recovered.nextDueDate || existingSubscription.next_due_date,
              accessStatus: account.access_status,
              recovered: true,
              message: `Assinatura recuperada no Asaas ${asaasEnvironment === 'sandbox' ? 'Sandbox' : 'de Produção'}. O plano só será ativado após confirmação do pagamento pelo webhook.`,
            });
          }

          const reconciledAt = new Date().toISOString();
          const { error: oldReservationError } = await supabase
            .from('subscriptions')
            .update({
              status: 'canceled',
              canceled_at: reconciledAt,
              metadata: {
                ...existingSubscription.metadata,
                checkoutReservation: false,
                checkoutResult: 'subscription_not_found_before_retry',
                reconciledAt,
              },
              updated_at: reconciledAt,
            })
            .eq('id', existingSubscription.id)
            .eq('user_id', user.id);

          if (oldReservationError) {
            console.error('Falha ao encerrar reserva sem assinatura remota:', oldReservationError.message);
            return sendError(res, 503, 'A consulta ao Asaas não encontrou a assinatura, mas não foi possível regularizar a reserva local.');
          }
        } catch (error) {
          const failure = describeAsaasFailure(error);
          console.error('Falha ao consultar assinatura Asaas para conciliação:', {
            providerHttpStatus: failure.providerHttpStatus,
            providerError: failure.providerError,
          });
          return sendError(res, failure.status, `Não foi possível reconciliar a tentativa anterior com o Asaas. ${failure.message}`);
        }
      } else {
        // Recover an inconclusive customer creation only after validating both
        // the submitted CPF/CNPJ and the authenticated account email.
        try {
          const [byReference, byDocument] = await Promise.all([
            asaasRequest<{ data?: Array<{ id?: string }> }>(
              `/customers?externalReference=${encodeURIComponent(user.id)}&limit=100&offset=0`,
            ),
            asaasRequest<{ data?: Array<{ id?: string }> }>(
              `/customers?cpfCnpj=${encodeURIComponent(cpfCnpj)}&limit=100&offset=0`,
            ),
          ]);
          asaasCustomerLookupPerformed = true;
          const ids = [...new Set([
            ...(byReference.data ?? []).map(item => item.id),
            ...(byDocument.data ?? []).map(item => item.id),
          ].filter((id): id is string => Boolean(id)))];
          const details = await Promise.all(ids.map(id =>
            asaasRequest<{
              id?: string; cpfCnpj?: string; email?: string; externalReference?: string;
            }>(`/customers/${encodeURIComponent(id)}`),
          ));
          const recovery = resolveAsaasCustomerRecovery(details, cpfCnpj, email, user.id);
          if (recovery.status === 'conflict') {
            return sendError(res, 409, 'O Asaas encontrou cadastro(s) com dados conflitantes ou duplicados. Nenhum cliente foi vinculado, nenhuma reserva foi cancelada e nenhuma nova assinatura foi criada.');
          }
          if (recovery.status === 'matched') {
            const recoveredCustomerId = recovery.customerId;
            const { data: localCustomer, error: localCustomerError } = await supabase
              .from('billing_customers').select('provider_customer_id')
              .eq('user_id', user.id).eq('provider', 'asaas').maybeSingle();
            if (localCustomerError) {
              console.error('Falha ao consultar cliente local durante conciliação:', localCustomerError.message);
              return sendError(res, 503, 'O cliente foi validado no Asaas, mas não foi possível consultar o vínculo local. A reserva foi preservada.');
            }
            if (localCustomer && localCustomer.provider_customer_id !== recoveredCustomerId) {
              return sendError(res, 409, 'O cliente validado no Asaas diverge do vínculo local existente. A reserva foi preservada para conciliação segura.');
            }
            if (!localCustomer) {
              const { error: saveError } = await supabase.from('billing_customers').insert({
                user_id: user.id, provider: 'asaas', provider_customer_id: recoveredCustomerId,
                customer_name: customerName, customer_email: email, updated_at: new Date().toISOString(),
              });
              if (saveError) {
                console.error('Falha ao salvar cliente recuperado do Asaas:', saveError.message);
                return sendError(res, 503, 'O cliente foi validado no Asaas, mas não foi possível salvar o vínculo local. A reserva foi preservada.');
              }
            }
          }
          const reconciledAt = new Date().toISOString();
          const { error: reservationUpdateError } = await supabase.from('subscriptions').update({
            status: 'canceled', canceled_at: reconciledAt,
            metadata: {
              ...existingSubscription.metadata, checkoutReservation: false,
              checkoutResult: recovery.status === 'matched'
                ? 'customer_recovered_by_document_before_retry'
                : 'customer_not_found_before_retry',
              reconciledAt,
            },
            updated_at: reconciledAt,
          }).eq('id', existingSubscription.id).eq('user_id', user.id);
          if (reservationUpdateError) {
            console.error('Falha ao regularizar reserva após conciliação:', reservationUpdateError.message);
            return sendError(res, 503, 'A conciliação terminou, mas não foi possível atualizar a reserva anterior. Nenhuma nova cobrança foi solicitada.');
          }
        } catch (error) {
          const failure = describeAsaasFailure(error);
          console.error('Falha ao consultar cliente Asaas para conciliação:', {
            providerHttpStatus: failure.providerHttpStatus, providerError: failure.providerError,
          });
          return sendError(res, failure.status, `Não foi possível reconciliar a tentativa anterior com o Asaas. ${failure.message}`);
        }
      }
    }


    const today = new Date();
    const trialEnd = new Date(account.trial_ends_at);
    const dueDate = trialEnd.getTime() > today.getTime()
      ? trialEnd
      : new Date(today.getTime() + 86400000);

    // Reserve the user's single open subscription slot before creating or
    // looking up a remote customer. This serializes concurrent checkouts per user.
    const { data: reservation, error: reservationError } = await supabase
      .from('subscriptions')
      .insert({
        user_id: user.id,
        provider: 'asaas',
        provider_customer_id: null,
        plan_key: planKey,
        status: 'pending',
        billing_type: billingType,
        value: plan.value,
        next_due_date: dateOnly(dueDate),
        metadata: { externalReference, checkoutReservation: true, contractAcceptance },
        updated_at: new Date().toISOString(),
      })
      .select('id')
      .single();

    if (reservationError || !reservation) {
      if (reservationError?.code === '23505') {
        return sendError(res, 409, 'Já existe uma contratação em andamento para esta conta.');
      }
      console.error('Falha ao reservar contratação:', reservationError?.message);
      return sendError(res, 503, 'Não foi possível reservar a contratação.');
    }

    let customerId: string | null = null;
    const { data: storedCustomer, error: storedCustomerError } = await supabase
      .from('billing_customers')
      .select('provider_customer_id')
      .eq('user_id', user.id)
      .eq('provider', 'asaas')
      .maybeSingle();
    if (storedCustomerError) {
      await supabase.from('subscriptions').delete().eq('id', reservation.id).eq('user_id', user.id);
      console.error('Falha ao consultar cliente Asaas:', storedCustomerError.message);
      return sendError(res, 503, 'Não foi possível consultar o cadastro de cobrança.');
    }
    customerId = storedCustomer?.provider_customer_id ?? null;

    if (!customerId && !asaasCustomerLookupPerformed) {
      // Recover an earlier customer before issuing another POST. Asaas allows
      // duplicate customer records, so externalReference is the reconciliation key.
      try {
        const customerList = await asaasRequest<{
          data?: Array<{ id?: string; externalReference?: string }>;
        }>(`/customers?externalReference=${encodeURIComponent(user.id)}&limit=100`);
        const matches = (customerList.data ?? []).filter(
          customer => customer.id && customer.externalReference === user.id,
        );

        if (matches.length > 1) {
          const now = new Date().toISOString();
          await supabase.from('subscriptions')
            .update({
              status: 'canceled',
              canceled_at: now,
              metadata: { externalReference, checkoutReservation: false, checkoutResult: 'multiple_remote_customers_found', reconciledAt: now, contractAcceptance },
              updated_at: now,
            })
            .eq('id', reservation.id)
            .eq('user_id', user.id);
          return sendError(res, 409, 'Foram encontrados vários clientes Asaas vinculados a esta conta. Nenhum novo cliente foi criado; é necessária conciliação.');
        }

        if (matches.length === 1) {
          customerId = matches[0].id as string;
          const { error: recoveredSaveError } = await supabase
            .from('billing_customers')
            .insert({
              user_id: user.id,
              provider: 'asaas',
              provider_customer_id: customerId,
              customer_name: customerName,
              customer_email: email,
              updated_at: new Date().toISOString(),
            });
          if (recoveredSaveError) {
            const { data: reloadedCustomer } = await supabase
              .from('billing_customers')
              .select('provider_customer_id')
              .eq('user_id', user.id)
              .eq('provider', 'asaas')
              .maybeSingle();
            if (reloadedCustomer?.provider_customer_id !== customerId) {
              console.error('Falha ao salvar cliente Asaas recuperado:', recoveredSaveError.message);
              await supabase.from('subscriptions').delete().eq('id', reservation.id).eq('user_id', user.id);
              return sendError(res, 503, 'O cliente foi localizado no Asaas, mas não foi possível salvar seu vínculo local.');
            }
          }
        }
      } catch (lookupError) {
        const failure = describeAsaasFailure(lookupError);
        await supabase.from('subscriptions')
          .update({
            status: 'canceled',
            canceled_at: new Date().toISOString(),
            metadata: { externalReference, checkoutReservation: false, checkoutResult: 'customer_lookup_failed_before_create', providerHttpStatus: failure.providerHttpStatus, providerError: failure.providerError, contractAcceptance },
            updated_at: new Date().toISOString(),
          })
          .eq('id', reservation.id)
          .eq('user_id', user.id);
        console.error('Falha na busca prévia de cliente Asaas:', {
          providerHttpStatus: failure.providerHttpStatus,
          providerError: failure.providerError,
        });
        return sendError(res, failure.status, `Não foi possível verificar se o cliente já existe no Asaas. Nenhum novo cliente foi criado. ${failure.message}`);
      }
    }

    if (!customerId) {
      let createdCustomer: { id?: string };
      try {
        createdCustomer = await asaasRequest<{ id?: string }>('/customers', {
          method: 'POST',
          body: JSON.stringify({
            name: customerName,
            cpfCnpj,
            email,
            externalReference: user.id,
            notificationDisabled: false,
          }),
        });
      } catch (customerError) {
        const failure = describeAsaasFailure(customerError);
        const now = new Date().toISOString();
        await supabase.from('subscriptions')
          .update({
            status: failure.definitive ? 'canceled' : 'pending',
            ...(failure.definitive ? { canceled_at: now } : {}),
            metadata: {
              externalReference,
              checkoutReservation: !failure.definitive,
              checkoutResult: failure.definitive ? 'customer_creation_rejected' : 'customer_creation_unknown',
              checkoutAttemptAt: now,
              providerHttpStatus: failure.providerHttpStatus,
              providerError: failure.providerError,
              contractAcceptance,
            },
            updated_at: now,
          })
          .eq('id', reservation.id)
          .eq('user_id', user.id);
        console.error('Falha na criação do cliente Asaas:', {
          providerHttpStatus: failure.providerHttpStatus,
          providerError: failure.providerError,
          definitive: failure.definitive,
        });
        return sendError(res, failure.status, failure.message);
      }
      if (!createdCustomer?.id) {
        await supabase.from('subscriptions')
          .update({
            metadata: { externalReference, checkoutReservation: true, checkoutResult: 'customer_missing_provider_id', checkoutAttemptAt: new Date().toISOString(), contractAcceptance },
            updated_at: new Date().toISOString(),
          })
          .eq('id', reservation.id)
          .eq('user_id', user.id);
        return sendError(res, 502, 'O Asaas não confirmou o identificador do cliente. A reserva foi mantida; contate o suporte.');
      }

      customerId = createdCustomer.id;
      const { error: customerSaveError } = await supabase
        .from('billing_customers')
        .insert({
          user_id: user.id,
          provider: 'asaas',
          provider_customer_id: customerId,
          customer_name: customerName,
          customer_email: email,
          updated_at: new Date().toISOString(),
        });
      if (customerSaveError) {
        await supabase.from('subscriptions')
          .update({
            metadata: { externalReference, checkoutReservation: true, checkoutResult: 'customer_created_unlinked', checkoutAttemptAt: new Date().toISOString(), contractAcceptance },
            updated_at: new Date().toISOString(),
          })
          .eq('id', reservation.id)
          .eq('user_id', user.id);
        console.error('Falha ao salvar vínculo de cliente Asaas:', customerSaveError.message);
        return sendError(res, 503, 'Cliente foi criado no gateway, mas não foi possível salvar o vínculo local. A contratação ficou reservada; contate o suporte antes de tentar novamente.');
      }
    }

    const { error: reservationCustomerError } = await supabase
      .from('subscriptions')
      .update({
        provider_customer_id: customerId,
        metadata: { externalReference, checkoutReservation: true, contractAcceptance },
        updated_at: new Date().toISOString(),
      })
      .eq('id', reservation.id)
      .eq('user_id', user.id);
    if (reservationCustomerError) {
      console.error('Falha ao vincular cliente à reserva:', reservationCustomerError.message);
      return sendError(res, 503, 'O cliente foi identificado, mas não foi possível concluir a reserva local. Contate o suporte antes de tentar novamente.');
    }

    let createdSubscription: {
      id?: string;
      status?: string;
      nextDueDate?: string;
      value?: number;
      billingType?: string;
    };
    try {
      createdSubscription = await asaasRequest('/subscriptions', {
        method: 'POST',
        body: JSON.stringify({
          customer: customerId,
          billingType,
          value: plan.value,
          nextDueDate: dateOnly(dueDate),
          cycle: 'MONTHLY',
          description: `Copiloto Financeiro - Plano ${plan.name}`,
          externalReference,
        }),
      });
    } catch (gatewayError) {
      const failure = describeAsaasFailure(gatewayError);
      const now = new Date().toISOString();
      const { error: markerError } = await supabase
        .from('subscriptions')
        .update({
          status: failure.definitive ? 'canceled' : 'pending',
          ...(failure.definitive ? { canceled_at: now } : {}),
          metadata: {
            externalReference,
            checkoutReservation: !failure.definitive,
            checkoutResult: failure.definitive ? 'subscription_creation_rejected' : 'unknown',
            checkoutAttemptAt: now,
            providerHttpStatus: failure.providerHttpStatus,
            providerError: failure.providerError,
            contractAcceptance,
          },
          updated_at: now,
        })
        .eq('id', reservation.id)
        .eq('user_id', user.id);
      if (markerError) console.error('Falha ao registrar o resultado da assinatura Asaas:', markerError.message);
      console.error('Falha na criação da assinatura Asaas:', {
        providerHttpStatus: failure.providerHttpStatus,
        providerError: failure.providerError,
        definitive: failure.definitive,
      });
      return sendError(res, failure.status, failure.message);
    }

    if (!createdSubscription?.id) {
      await supabase
        .from('subscriptions')
        .update({
          metadata: {
            externalReference,
            checkoutReservation: true,
            checkoutResult: 'missing_provider_id',
            checkoutAttemptAt: new Date().toISOString(),
            contractAcceptance,
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', reservation.id)
        .eq('user_id', user.id);
      return sendError(res, 502, 'O Asaas não confirmou o identificador da assinatura. A reserva foi mantida para impedir uma cobrança duplicada; contate o suporte.');
    }

    const { data: localSubscription, error: subscriptionSaveError } = await supabase
      .from('subscriptions')
      .update({
        provider_subscription_id: createdSubscription.id,
        provider_customer_id: customerId,
        next_due_date: createdSubscription.nextDueDate || dateOnly(dueDate),
        metadata: { externalReference, checkoutReservation: false, contractAcceptance },
        updated_at: new Date().toISOString(),
      })
      .eq('id', reservation.id)
      .eq('user_id', user.id)
      .select('id')
      .single();

    if (subscriptionSaveError || !localSubscription) {
      console.error('Falha ao vincular assinatura Asaas à reserva:', subscriptionSaveError?.message);
      try {
        await asaasRequest(`/subscriptions/${encodeURIComponent(createdSubscription.id)}`, { method: 'DELETE' });
        await supabase.from('subscriptions').delete().eq('id', reservation.id).eq('user_id', user.id);
      } catch (cancelError) {
        console.error('Falha ao cancelar assinatura sem vínculo local:', cancelError instanceof Error ? cancelError.message : 'erro desconhecido');
      }
      return sendError(res, 503, 'A assinatura foi criada no gateway, mas não foi possível concluir o vínculo local. O sistema tentou cancelar a assinatura para evitar cobrança sem vínculo.');
    }

    const { error: accountUpdateError } = await supabase
      .from('billing_accounts')
      .update({
        current_subscription_id: localSubscription.id,
        current_plan_key: planKey,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);

    if (accountUpdateError) {
      console.error('Falha ao vincular assinatura à conta:', accountUpdateError.message);
      return sendError(res, 503, 'Assinatura salva, mas falta concluir o vínculo da conta. Contate o suporte.');
    }

    const asaasEnvironment = getAsaasEnvironment();
    return res.status(201).json({
      ok: true,
      subscriptionId: createdSubscription.id,
      planKey,
      planName: plan.name,
      monthlyValue: plan.value,
      billingType,
      nextDueDate: createdSubscription.nextDueDate || dateOnly(dueDate),
      accessStatus: account.access_status,
      message: `Assinatura criada no Asaas ${asaasEnvironment === 'sandbox' ? 'Sandbox' : 'de Produção'}. O plano só será ativado após confirmação de pagamento pelo webhook.`,
    });
  } catch (error) {
    const status = typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: number }).status) || 502
      : 502;
    if (status === 429) {
      const retryAfter = typeof error === 'object' && error !== null && 'retryAfterSeconds' in error
        ? Number((error as { retryAfterSeconds?: number }).retryAfterSeconds)
        : 60;
      res.setHeader('Retry-After', String(Math.max(1, Math.min(60, retryAfter || 60))));
    }
    console.error('Erro ao criar assinatura:', error instanceof Error ? error.message : 'erro desconhecido');
    return sendError(res, status >= 400 && status < 600 ? status : 502, error instanceof Error ? error.message : 'Não foi possível criar a assinatura.');
  }
}
