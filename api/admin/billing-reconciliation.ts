import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';
import { getAdminSupabase } from '../_lib/adminSupabase.js';
import { asaasRequest, getAsaasEnvironment } from '../_lib/asaas.js';
import { processAsaasEvent } from '../_lib/processAsaasEvent.js';

type AsaasList<T> = { data?: T[]; totalCount?: number };
type AsaasCustomer = { id?: string; externalReference?: string; name?: string; email?: string };
type AsaasSubscription = {
  id?: string;
  customer?: string;
  externalReference?: string;
  status?: string;
  nextDueDate?: string;
  value?: number;
  billingType?: string;
};
type AsaasPayment = {
  id?: string;
  customer?: string;
  subscription?: string;
  externalReference?: string;
  status?: string;
  value?: number;
  billingType?: string;
  dueDate?: string;
  paymentDate?: string;
  clientPaymentDate?: string;
  confirmedDate?: string;
  dateCreated?: string;
  netValue?: number;
  invoiceUrl?: string;
};

const PLAN_VALUES: Record<string, number> = {
  essencial: 19.90,
  profissional: 29.90,
  pro: 39.90,
};

function jsonError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return jsonError(res, 405, 'Method Not Allowed');
  }

  const authorization = await requireAdmin(req, ['owner']);
  if ('status' in authorization) {
    return jsonError(res, authorization.status, authorization.error);
  }

  if (getAsaasEnvironment() !== 'sandbox') {
    return jsonError(res, 409, 'Conciliação bloqueada: esta rota aceita exclusivamente Asaas Sandbox.');
  }

  const supabase = getAdminSupabase();

  if (req.method === 'GET') {
    const { data, error } = await supabase
      .from('subscriptions')
      .select('id,user_id,provider_customer_id,provider_subscription_id,plan_key,status,value,billing_type,created_at,metadata')
      .eq('provider', 'asaas')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(100);

    if (error) {
      console.error('Falha ao consultar reservas de checkout:', error.message);
      return jsonError(res, 503, 'Não foi possível consultar as reservas pendentes.');
    }

    return res.status(200).json({
      ok: true,
      reservations: (data || [])
        .filter((item: any) => item.metadata?.checkoutReservation === true || Boolean(item.provider_subscription_id))
        .map((item: any) => ({
        id: item.id,
        userId: item.user_id,
        planKey: item.plan_key,
        value: item.value,
        billingType: item.billing_type,
        providerCustomerLinked: Boolean(item.provider_customer_id),
        providerSubscriptionLinked: Boolean(item.provider_subscription_id),
        result: item.metadata?.checkoutResult || 'awaiting_reconciliation',
        attemptAt: item.metadata?.checkoutAttemptAt || null,
        createdAt: item.created_at,
      })),
    });
  }

  let body: any;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
  } catch {
    return jsonError(res, 400, 'JSON inválido.');
  }

  const reservationId = typeof body?.reservationId === 'string' ? body.reservationId.trim() : '';
  if (!reservationId || reservationId.length > 100) {
    return jsonError(res, 400, 'Informe um ID de reserva válido.');
  }

  const { data: reservation, error: reservationError } = await supabase
    .from('subscriptions')
    .select('id,user_id,provider_customer_id,provider_subscription_id,plan_key,status,value,billing_type,metadata')
    .eq('id', reservationId)
    .eq('provider', 'asaas')
    .eq('status', 'pending')
    .maybeSingle();

  if (reservationError) {
    console.error('Falha ao consultar reserva para conciliação:', reservationError.message);
    return jsonError(res, 503, 'Não foi possível consultar a reserva.');
  }
  if (!reservation) return jsonError(res, 404, 'Reserva pendente não encontrada ou já conciliada.');
  if (reservation.metadata?.checkoutReservation !== true && !reservation.provider_subscription_id) {
    return jsonError(res, 404, 'Reserva pendente não está marcada para conciliação e não possui assinatura Asaas vinculada.');
  }

  const expectedValue = PLAN_VALUES[reservation.plan_key];
  if (!expectedValue || Math.abs(Number(reservation.value) - expectedValue) > 0.001) {
    return jsonError(res, 409, 'Plano ou valor da reserva não corresponde à tabela oficial. Nenhuma alteração foi feita.');
  }

  const externalReference = `copiloto:${reservation.user_id}:${reservation.plan_key}`;
  const customerReference = encodeURIComponent(reservation.user_id);
  const subscriptionReference = encodeURIComponent(externalReference);

  try {
    const [customerResult, subscriptionResult] = await Promise.all([
      asaasRequest<AsaasList<AsaasCustomer>>(
        `/customers?externalReference=${customerReference}&limit=100&offset=0`,
      ),
      asaasRequest<AsaasList<AsaasSubscription>>(
        `/subscriptions?externalReference=${subscriptionReference}&limit=100&offset=0&includeDeleted=true`,
      ),
    ]);
    const referenceCustomers = (customerResult?.data || []).filter(
      (item) => item.id && item.externalReference === reservation.user_id,
    );
    if (referenceCustomers.length > 1) {
      return res.status(200).json({
        ok: true,
        reconciled: false,
        reason: 'multiple_customers_found',
        matches: referenceCustomers.length,
        message: 'Mais de um cliente corresponde à referência exata. A reserva foi preservada para análise manual.',
      });
    }

    const subscriptions = (subscriptionResult?.data || []).filter(
      (item) => item.id && item.externalReference === externalReference,
    );
    if (subscriptions.length > 1) {
      return res.status(200).json({
        ok: true,
        reconciled: false,
        reason: 'multiple_subscriptions_found',
        matches: subscriptions.length,
        message: 'Mais de uma assinatura corresponde à referência. Nenhuma assinatura foi vinculada automaticamente.',
      });
    }

    const remoteSubscription = subscriptions[0] || null;
    const linkedCustomerId = reservation.provider_customer_id || null;
    const subscriptionCustomerId = remoteSubscription?.customer || null;
    if (linkedCustomerId && subscriptionCustomerId && linkedCustomerId !== subscriptionCustomerId) {
      return jsonError(res, 409, 'O cliente da assinatura Asaas diverge do vínculo local existente. Nenhuma alteração foi feita.');
    }
    if (
      referenceCustomers[0]?.id &&
      linkedCustomerId &&
      referenceCustomers[0].id !== linkedCustomerId
    ) {
      return jsonError(res, 409, 'O cliente encontrado pela referência diverge do vínculo local existente. Nenhuma alteração foi feita.');
    }

    const customerId = referenceCustomers[0]?.id || linkedCustomerId || subscriptionCustomerId;
    if (!customerId) {
      return res.status(200).json({
        ok: true,
        reconciled: false,
        reason: 'customer_not_found',
        matches: 0,
        message: 'Nenhum cliente com referência exata ou vínculo local verificável foi encontrado. A reserva foi preservada; nenhum cliente foi criado.',
      });
    }
    if (remoteSubscription && remoteSubscription.customer !== customerId) {
      return jsonError(res, 409, 'A assinatura encontrada pertence a outro cliente Asaas. Nenhuma alteração foi feita.');
    }

    let customer = referenceCustomers[0] || null;
    if (!customer?.name || !customer.email) {
      const customerById = await asaasRequest<AsaasCustomer>(
        `/customers/${encodeURIComponent(customerId)}`,
      );
      if (!customerById?.id || customerById.id !== customerId) {
        return jsonError(res, 409, 'O ID do cliente vinculado não foi confirmado pelo Asaas. Nenhuma alteração foi feita.');
      }
      customer = customerById;
    }
    if (!customer.name || !customer.email) {
      return jsonError(res, 409, 'O Asaas não retornou nome e e-mail do cliente. Nenhuma alteração foi feita.');
    }

    const saveCustomerLink = async () => supabase
      .from('billing_customers')
      .upsert({
        user_id: reservation.user_id,
        provider: 'asaas',
        provider_customer_id: customerId,
        customer_name: customer.name,
        customer_email: customer.email,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });

    if (subscriptions.length === 0) {
      const { error: customerSaveError } = await saveCustomerLink();
      if (customerSaveError) {
        console.error('Falha ao salvar cliente conciliado:', customerSaveError.message);
        return jsonError(res, 503, 'Cliente encontrado no Asaas, mas não foi possível salvar o vínculo local.');
      }
      const { error: updateError } = await supabase
        .from('subscriptions')
        .update({
          provider_customer_id: customerId,
          metadata: { ...reservation.metadata, checkoutResult: 'customer_reconciled_subscription_not_found', reconciledAt: new Date().toISOString() },
          updated_at: new Date().toISOString(),
        })
        .eq('id', reservation.id)
        .eq('status', 'pending');

      if (updateError) {
        console.error('Falha ao atualizar reserva conciliada:', updateError.message);
        return jsonError(res, 503, 'Cliente conciliado, mas não foi possível atualizar a reserva.');
      }

      return res.status(200).json({
        ok: true,
        reconciled: true,
        customerLinked: true,
        subscriptionLinked: false,
        message: 'Cliente Asaas vinculado. Nenhuma assinatura foi encontrada; a reserva continua bloqueando nova contratação para evitar cobrança duplicada.',
      });
    }

    if (!remoteSubscription) {
      return jsonError(res, 409, 'A assinatura Asaas não foi confirmada. Nenhuma alteração foi feita.');
    }
    if (typeof remoteSubscription.value !== 'number' || Math.abs(remoteSubscription.value - expectedValue) > 0.001) {
      return jsonError(res, 409, 'O valor da assinatura encontrada diverge do plano reservado. Nenhuma alteração foi feita.');
    }
    if (reservation.provider_subscription_id && reservation.provider_subscription_id !== remoteSubscription.id) {
      return jsonError(res, 409, 'A assinatura encontrada diverge do vínculo local existente. Nenhuma alteração foi feita.');
    }

    const remoteStatus = remoteSubscription.status === 'ACTIVE'
      ? 'pending'
      : remoteSubscription.status === 'EXPIRED'
        ? 'expired'
        : remoteSubscription.status === 'INACTIVE'
          ? 'canceled'
          : null;
    if (!remoteStatus) {
      return jsonError(res, 409, 'Status remoto não reconhecido. A reserva foi preservada sem vincular a assinatura.');
    }

    // A consulta é somente GET. Busca uma cobrança já existente da assinatura;
    // nenhuma cobrança, cliente ou assinatura é criada nesta conciliação.
    let latestMatchingPayment: AsaasPayment | null = null;
    let paidEventName: 'PAYMENT_CONFIRMED' | 'PAYMENT_RECEIVED' | null = null;
    if (remoteStatus === 'pending') {
      const [subscriptionPaymentsResult, referencedPaymentsResult] = await Promise.all([
        asaasRequest<AsaasList<AsaasPayment>>(
          `/subscriptions/${encodeURIComponent(remoteSubscription.id as string)}/payments?limit=100&offset=0`,
        ),
        asaasRequest<AsaasList<AsaasPayment>>(
          `/payments?externalReference=${encodeURIComponent(externalReference)}&limit=100&offset=0`,
        ),
      ]);
      if (
        Number(subscriptionPaymentsResult?.totalCount || 0) > 100 ||
        Number(referencedPaymentsResult?.totalCount || 0) > 100
      ) {
        return jsonError(res, 409, 'A reserva possui mais de 100 cobranças correspondentes. A conciliação automática foi bloqueada para evitar escolher uma cobrança incorreta.');
      }

      const allCandidatePayments = [
        ...(subscriptionPaymentsResult?.data || []),
        ...(referencedPaymentsResult?.data || []),
      ];
      const uniquePayments = new Map<string, AsaasPayment>();
      for (const item of allCandidatePayments) {
        if (
          item.id &&
          item.customer === customerId &&
          (!item.subscription || item.subscription === remoteSubscription.id) &&
          item.externalReference === externalReference &&
          typeof item.value === 'number' &&
          Math.abs(item.value - expectedValue) <= 0.001
        ) {
          uniquePayments.set(item.id, item);
        }
      }
      const subscriptionPayments = [...uniquePayments.values()];
      const paymentTimestamp = (item: AsaasPayment) => {
        const raw = item.dateCreated || item.dueDate || item.paymentDate || item.confirmedDate || '';
        const parsed = Date.parse(raw);
        return Number.isFinite(parsed) ? parsed : null;
      };
      const orderedPayments = [...subscriptionPayments].sort(
        (a, b) => (paymentTimestamp(b) ?? -1) - (paymentTimestamp(a) ?? -1),
      );

      if (orderedPayments.length > 0) {
        const newestPayment = orderedPayments[0];
        const newestTimestamp = paymentTimestamp(newestPayment);
        if (newestTimestamp === null) {
          return jsonError(res, 409, 'O Asaas não retornou uma data confiável para ordenar as cobranças. Nenhuma alteração foi feita.');
        }
        if (orderedPayments.length > 1 && paymentTimestamp(orderedPayments[1]) === newestTimestamp) {
          return jsonError(res, 409, 'Há cobranças com a mesma data de referência. A conciliação automática foi bloqueada para evitar selecionar a cobrança errada.');
        }

        latestMatchingPayment = newestPayment;
        if (newestPayment.status === 'CONFIRMED') paidEventName = 'PAYMENT_CONFIRMED';
        if (newestPayment.status === 'RECEIVED') paidEventName = 'PAYMENT_RECEIVED';
      }
    }

    const { error: customerSaveError } = await saveCustomerLink();
    if (customerSaveError) {
      console.error('Falha ao salvar cliente conciliado:', customerSaveError.message);
      return jsonError(res, 503, 'Cliente encontrado no Asaas, mas não foi possível salvar o vínculo local.');
    }

    const reconciliationAt = new Date().toISOString();
    // Keep the reservation discoverable until paid state is transactionally applied and verified.
    const keepReservationOpen = remoteStatus === 'pending';
    const { data: linked, error: linkError } = await supabase
      .from('subscriptions')
      .update({
        provider_customer_id: customerId,
        provider_subscription_id: remoteSubscription.id,
        status: remoteStatus,
        next_due_date: remoteSubscription.nextDueDate || null,
        metadata: {
          ...reservation.metadata,
          checkoutReservation: keepReservationOpen,
          checkoutResult: keepReservationOpen ? 'subscription_reconciled_waiting_payment' : 'reconciled',
          reconciledAt: reconciliationAt,
        },
        updated_at: reconciliationAt,
      })
      .eq('id', reservation.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (linkError || !linked) {
      console.error('Falha ao vincular assinatura conciliada:', linkError?.message);
      return jsonError(res, 503, 'Assinatura encontrada, mas não foi possível concluir o vínculo local.');
    }

    const { data: account, error: accountError } = await supabase
      .from('billing_accounts')
      .update({
        current_subscription_id: reservation.id,
        updated_at: reconciliationAt,
      })
      .eq('user_id', reservation.user_id)
      .select('user_id')
      .maybeSingle();

    if (accountError || !account) {
      console.error('Falha ao atualizar conta após conciliação:', accountError?.message);
      return jsonError(res, 503, 'Assinatura conciliada, mas falta atualizar o vínculo da conta.');
    }

    if (!latestMatchingPayment || !paidEventName) {
      return res.status(200).json({
        ok: true,
        reconciled: true,
        customerLinked: true,
        subscriptionLinked: true,
        subscriptionStatus: remoteStatus,
        paymentReconciled: false,
        accessActivated: false,
        reason: latestMatchingPayment ? 'latest_payment_not_paid' : 'payment_not_found',
        message: latestMatchingPayment
          ? `Cliente e assinatura vinculados. A cobrança mais recente está com status ${latestMatchingPayment.status || 'desconhecido'}; a reserva permanece aberta para nova conferência. Nenhum acesso pago foi liberado.`
          : 'Cliente e assinatura vinculados. Nenhuma cobrança correspondente foi localizada; a reserva permanece aberta para nova conferência. Nenhum acesso pago foi liberado.',
      });
    }

    // O Asaas confirmou/recebeu a cobrança em sua consulta GET. Converte esse
    // estado remoto em um evento interno de conciliação e reutiliza a mesma
    // transação idempotente que o webhook usa para gravar pagamento e acesso.
    const reconciliationEvent = {
      id: `admin-reconciliation:${latestMatchingPayment.id}:${latestMatchingPayment.status}`,
      event: paidEventName,
      dateCreated: reconciliationAt,
      subscription: { id: remoteSubscription.id, customer: customerId },
      payment: {
        ...latestMatchingPayment,
        subscription: remoteSubscription.id,
        customer: customerId,
      },
    };

    try {
      await processAsaasEvent(reconciliationEvent);
    } catch (error) {
      console.error('Falha ao aplicar pagamento confirmado na conciliação:', error instanceof Error ? error.message : 'erro desconhecido');
      return jsonError(res, 503, 'O pagamento foi confirmado no Asaas, mas a aplicação local não foi concluída. A reserva foi preservada para nova tentativa.');
    }

    const [
      appliedSubscriptionResult,
      appliedAccountResult,
      appliedPaymentResult,
    ] = await Promise.all([
      supabase.from('subscriptions')
        .select('id,status')
        .eq('id', reservation.id)
        .eq('user_id', reservation.user_id)
        .maybeSingle(),
      supabase.from('billing_accounts')
        .select('access_status,current_subscription_id')
        .eq('user_id', reservation.user_id)
        .maybeSingle(),
      supabase.from('payments')
        .select('provider_payment_id,status')
        .eq('provider', 'asaas')
        .eq('provider_payment_id', latestMatchingPayment.id)
        .maybeSingle(),
    ]);

    if (
      appliedSubscriptionResult.error ||
      appliedAccountResult.error ||
      appliedPaymentResult.error
    ) {
      console.error('Falha ao verificar o resultado da conciliação de pagamento.');
      return jsonError(res, 503, 'A aplicação foi solicitada, mas não foi possível verificar o resultado local. Consulte novamente antes de repetir.');
    }

    const expectedPaidStatus = paidEventName === 'PAYMENT_RECEIVED' ? 'received' : 'confirmed';
    const accessActivated =
      appliedSubscriptionResult.data?.status === 'active' &&
      appliedAccountResult.data?.access_status === 'active' &&
      appliedAccountResult.data?.current_subscription_id === reservation.id &&
      appliedPaymentResult.data?.provider_payment_id === latestMatchingPayment.id &&
      appliedPaymentResult.data?.status === expectedPaidStatus;

    if (!accessActivated) {
      return res.status(409).json({
        ok: false,
        reconciled: true,
        paymentReconciled: false,
        accessActivated: false,
        reason: 'payment_not_applied',
        message: 'A cobrança paga foi localizada, mas a regra transacional não confirmou a liberação do acesso. A reserva não foi encerrada; nenhuma liberação manual foi feita.',
      });
    }

    const { error: finalizeError } = await supabase
      .from('subscriptions')
      .update({
        metadata: {
          ...reservation.metadata,
          checkoutReservation: false,
          checkoutResult: 'payment_reconciled',
          reconciledAt: reconciliationAt,
          reconciledPaymentId: latestMatchingPayment.id,
        },
        updated_at: new Date().toISOString(),
      })
      .eq('id', reservation.id)
      .eq('user_id', reservation.user_id)
      .eq('status', 'active');

    if (finalizeError) {
      console.error('Falha ao concluir metadados da conciliação:', finalizeError.message);
      return jsonError(res, 503, 'O acesso foi validado, mas não foi possível finalizar os metadados da reserva.');
    }

    return res.status(200).json({
      ok: true,
      reconciled: true,
      customerLinked: true,
      subscriptionLinked: true,
      paymentReconciled: true,
      paymentId: latestMatchingPayment.id,
      paymentStatus: latestMatchingPayment.status,
      subscriptionStatus: 'active',
      accessActivated: true,
      message: 'Pagamento confirmado no Asaas, cobrança registrada localmente e acesso pago validado pela transação do banco.',
    });
  } catch (error) {
    console.error('Falha na conciliação Asaas:', error instanceof Error ? error.message : 'erro desconhecido');
    return jsonError(res, 502, 'Não foi possível consultar o Asaas. A reserva foi preservada sem alterações destrutivas.');
  }
}
