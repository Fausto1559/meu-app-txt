import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';
import { getAdminSupabase } from '../_lib/adminSupabase.js';
import { asaasRequest, getAsaasEnvironment } from '../_lib/asaas.js';

type AsaasList<T> = { data?: T[]; totalCount?: number };
type AsaasCustomer = {
  id?: string;
  externalReference?: string;
  email?: string;
};
type AsaasSubscription = {
  id?: string;
  customer?: string;
  externalReference?: string;
  status?: string;
  nextDueDate?: string;
  value?: number;
  billingType?: string;
  cycle?: string;
  dateCreated?: string;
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
  dateCreated?: string;
};

function jsonError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
}

function httpStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) return null;
  const value = Number((error as { status?: number }).status);
  return Number.isFinite(value) && value > 0 ? value : null;
}

async function safeList<T>(path: string) {
  try {
    const result = await asaasRequest<AsaasList<T>>(path);
    return { ok: true as const, result };
  } catch (error) {
    return { ok: false as const, status: httpStatus(error) };
  }
}

function listCompleteness<T>(
  result: { ok: true; result: AsaasList<T> } | { ok: false; status: number | null },
): boolean | null {
  if (!result.ok) return false;
  const dataCount = result.result.data?.length ?? 0;
  if (typeof result.result.totalCount !== 'number') return null;
  return dataCount >= result.result.totalCount;
}

function combineCompleteness(values: Array<boolean | null>): boolean | null {
  if (values.some(value => value === false)) return false;
  if (values.some(value => value === null)) return null;
  return true;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return jsonError(res, 405, 'Method Not Allowed');
  }

  const authorization = await requireAdmin(req, ['owner']);
  if ('status' in authorization) {
    return jsonError(res, authorization.status, authorization.error);
  }

  if (getAsaasEnvironment() !== 'sandbox') {
    return jsonError(res, 409, 'Auditoria bloqueada: esta rota aceita exclusivamente Asaas Sandbox.');
  }

  const supabase = getAdminSupabase();
  const { data: userResult, error: userError } = await supabase.auth.admin.getUserById(authorization.userId);
  if (userError || !userResult.user?.email) {
    console.error('Auditoria Asaas: não foi possível obter o e-mail da conta autenticada.');
    return jsonError(res, 503, 'Não foi possível identificar a conta administrativa para a conciliação.');
  }

  const userId = authorization.userId;
  const email = userResult.user.email.toLowerCase();
  const externalReference = `copiloto:${userId}:essencial`;

  const [
    accountResult,
    localSubscriptionsResult,
    localCustomerResult,
    customersByReference,
    customersByEmail,
    subscriptionsByReference,
    paymentsByReference,
  ] = await Promise.all([
    supabase.from('billing_accounts')
      .select('access_status,trial_started_at,trial_ends_at,current_plan_key,current_subscription_id')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase.from('subscriptions')
      .select('id,provider_customer_id,provider_subscription_id,plan_key,status,billing_type,value,next_due_date,created_at,metadata')
      .eq('user_id', userId)
      .eq('provider', 'asaas')
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.from('billing_customers')
      .select('provider_customer_id,customer_name,customer_email')
      .eq('user_id', userId)
      .eq('provider', 'asaas')
      .maybeSingle(),
    safeList<AsaasCustomer>(`/customers?externalReference=${encodeURIComponent(userId)}&limit=100&offset=0`),
    safeList<AsaasCustomer>(`/customers?email=${encodeURIComponent(email)}&limit=100&offset=0`),
    safeList<AsaasSubscription>(`/subscriptions?externalReference=${encodeURIComponent(externalReference)}&limit=100&offset=0&includeDeleted=true`),
    safeList<AsaasPayment>(`/payments?externalReference=${encodeURIComponent(externalReference)}&limit=100&offset=0`),
  ]);

  if (accountResult.error || localSubscriptionsResult.error || localCustomerResult.error) {
    console.error('Auditoria Asaas: falha ao consultar o estado local de cobrança.');
    return jsonError(res, 503, 'Não foi possível consultar integralmente os registros locais de cobrança.');
  }

  if (!customersByReference.ok || !customersByEmail.ok || !subscriptionsByReference.ok || !paymentsByReference.ok) {
    return res.status(502).json({
      ok: false,
      readOnly: true,
      environment: 'sandbox',
      asaasApi: 'partial',
      remoteFailures: {
        customersByReference: customersByReference.ok ? null : customersByReference.status,
        customersByEmail: customersByEmail.ok ? null : customersByEmail.status,
        subscriptionsByReference: subscriptionsByReference.ok ? null : subscriptionsByReference.status,
        paymentsByReference: paymentsByReference.ok ? null : paymentsByReference.status,
      },
      message: 'A autenticação foi aceita, mas uma ou mais consultas de leitura ao Asaas falharam.',
    });
  }

  const customers = new Map<string, AsaasCustomer>();
  for (const item of [
    ...(customersByReference.result.data ?? []),
    ...(customersByEmail.result.data ?? []),
  ]) {
    if (item.id) customers.set(item.id, item);
  }

  const customerIds = [...customers.keys()];
  const localCustomerId = localCustomerResult.data?.provider_customer_id ?? null;
  const emailCandidateCustomerIds = new Set(
    (customersByEmail.result.data ?? [])
      .filter(item => item.id && item.id !== localCustomerId && item.externalReference !== userId)
      .map(item => item.id as string),
  );

  const relatedSubscriptionQueries = await Promise.all(customerIds.map(async customerId => ({
    customerId,
    result: await safeList<AsaasSubscription>(
      `/subscriptions?customer=${encodeURIComponent(customerId)}&limit=100&offset=0&includeDeleted=true`,
    ),
  })));

  const subscriptions = new Map<string, AsaasSubscription>();
  for (const item of subscriptionsByReference.result.data ?? []) {
    if (item.id) subscriptions.set(item.id, item);
  }
  for (const query of relatedSubscriptionQueries) {
    if (query.result.ok) {
      for (const item of query.result.result.data ?? []) {
        if (item.id) subscriptions.set(item.id, item);
      }
    }
  }

  const payments = new Map<string, AsaasPayment>();
  for (const item of paymentsByReference.result.data ?? []) {
    if (item.id) payments.set(item.id, item);
  }

  const relatedPaymentQueries = await Promise.all(customerIds.map(async customerId => ({
    customerId,
    result: await safeList<AsaasPayment>(
      `/payments?customer=${encodeURIComponent(customerId)}&limit=100&offset=0`,
    ),
  })));
  // Retain all payments for the discovered customers. Classification below
  // keeps email-only candidates separate and never links them to the account.
  for (const query of relatedPaymentQueries) {
    if (query.result.ok) {
      for (const item of query.result.result.data ?? []) {
        if (item.id) payments.set(item.id, item);
      }
    }
  }

  const relatedSubscriptionPaymentQueries = await Promise.all([...subscriptions.keys()].map(async subscriptionId => ({
    subscriptionId,
    result: await safeList<AsaasPayment>(
      `/subscriptions/${encodeURIComponent(subscriptionId)}/payments?limit=100&offset=0`,
    ),
  })));
  for (const query of relatedSubscriptionPaymentQueries) {
    if (query.result.ok) {
      for (const item of query.result.result.data ?? []) {
        if (item.id) payments.set(item.id, item);
      }
    }
  }

  const localSubscriptions = (localSubscriptionsResult.data ?? []).map(item => ({
    id: item.id,
    customerId: item.provider_customer_id,
    subscriptionId: item.provider_subscription_id,
    planKey: item.plan_key,
    status: item.status,
    billingType: item.billing_type,
    value: Number(item.value),
    nextDueDate: item.next_due_date,
    createdAt: item.created_at,
    checkoutResult: item.metadata?.checkoutResult ?? null,
    checkoutReservation: item.metadata?.checkoutReservation ?? false,
    externalReference: item.metadata?.externalReference ?? null,
  }));
  const localSubscriptionByProviderId = new Map(
    localSubscriptions
      .filter(item => item.subscriptionId)
      .map(item => [item.subscriptionId as string, item]),
  );

  const safeSubscriptions = [...subscriptions.values()].map(item => {
    const localSubscription = item.id
      ? localSubscriptionByProviderId.get(item.id) ?? null
      : null;
    const exactExternalReferenceMatch = item.externalReference === externalReference;
    const localCustomerMatch = Boolean(localCustomerId && item.customer === localCustomerId);
    const emailCandidateOnly = Boolean(
      item.customer &&
      emailCandidateCustomerIds.has(item.customer) &&
      !exactExternalReferenceMatch &&
      !localCustomerMatch,
    );
    const referenceCustomerConflict = Boolean(
      exactExternalReferenceMatch &&
      localCustomerId &&
      item.customer &&
      item.customer !== localCustomerId,
    );
    const accountLinked = !referenceCustomerConflict && (
      localCustomerMatch ||
      (exactExternalReferenceMatch && (!localCustomerId || item.customer === localCustomerId))
    );

    return {
      id: item.id ?? null,
      customerId: item.customer ?? null,
      externalReference: item.externalReference ?? null,
      exactExternalReferenceMatch,
      accountLinked,
      relationship: referenceCustomerConflict
        ? 'reference_customer_conflict'
        : accountLinked
          ? exactExternalReferenceMatch ? 'exact_reference_and_local_customer' : 'local_customer_link'
          : emailCandidateOnly
            ? 'email_candidate_only'
            : 'unmatched',
      localSubscriptionId: localSubscription?.id ?? null,
      localNextDueDate: localSubscription?.nextDueDate ?? null,
      scheduleMismatch: Boolean(
        localSubscription &&
        item.nextDueDate &&
        localSubscription.nextDueDate !== item.nextDueDate
      ),
      status: item.status ?? null,
      value: item.value ?? null,
      billingType: item.billingType ?? null,
      cycle: item.cycle ?? null,
      nextDueDate: item.nextDueDate ?? null,
      dateCreated: item.dateCreated ?? null,
    };
  });
  const safeSubscriptionById = new Map(
    safeSubscriptions.filter(item => item.id).map(item => [item.id as string, item]),
  );

  const safePayments = [...payments.values()].map(item => {
    const parentSubscription = item.subscription
      ? safeSubscriptionById.get(item.subscription) ?? null
      : null;
    const resolvedCustomerId = item.customer ?? parentSubscription?.customerId ?? null;
    const localCustomerMatch = Boolean(localCustomerId && resolvedCustomerId === localCustomerId);
    const exactExternalReferenceMatch = item.externalReference === externalReference;
    const emailCandidateOnly = Boolean(
      resolvedCustomerId &&
      emailCandidateCustomerIds.has(resolvedCustomerId) &&
      !exactExternalReferenceMatch,
    );

    const paymentCustomerConflict = Boolean(
      item.customer &&
      localCustomerId &&
      item.customer !== localCustomerId &&
      exactExternalReferenceMatch
    );
    const subscriptionCustomerConflict = Boolean(
      parentSubscription?.accountLinked &&
      item.customer &&
      item.customer !== parentSubscription.customerId
    );

    let classification: string;
    if (
      parentSubscription?.accountLinked &&
      !subscriptionCustomerConflict
    ) {
      classification = 'subscription';
    } else if (
      parentSubscription?.relationship === 'reference_customer_conflict' ||
      paymentCustomerConflict ||
      subscriptionCustomerConflict
    ) {
      classification = 'reference_conflict';
    } else if (parentSubscription?.relationship === 'email_candidate_only' || emailCandidateOnly) {
      classification = 'email_candidate';
    } else if (!item.subscription && (localCustomerMatch || exactExternalReferenceMatch)) {
      classification = 'independent';
    } else {
      classification = 'unmatched';
    }

    return {
      id: item.id ?? null,
      customerId: resolvedCustomerId,
      subscriptionId: item.subscription ?? null,
      externalReference: item.externalReference ?? null,
      exactExternalReferenceMatch,
      classification,
      status: item.status ?? null,
      value: item.value ?? null,
      billingType: item.billingType ?? null,
      dueDate: item.dueDate ?? null,
      paymentDate: item.paymentDate ?? null,
      dateCreated: item.dateCreated ?? null,
    };
  });

  const subscriptionQueryByCustomer = new Map(
    relatedSubscriptionQueries.map(item => [item.customerId, item.result]),
  );
  const paymentQueryByCustomer = new Map(
    relatedPaymentQueries.map(item => [item.customerId, item.result]),
  );
  const subscriptionPaymentQueryById = new Map(
    relatedSubscriptionPaymentQueries.map(item => [item.subscriptionId, item.result]),
  );
  const baseCustomerSearchCompleteness = [
    listCompleteness(customersByReference),
    listCompleteness(customersByEmail),
  ];

  const safeCustomers = [...customers.values()].map(item => {
    const itemId = item.id ?? '';
    const customerSubscriptions = safeSubscriptions.filter(subscription => subscription.customerId === itemId);
    const customerPayments = safePayments.filter(payment => payment.customerId === itemId);
    const completenessValues: Array<boolean | null> = [
      ...baseCustomerSearchCompleteness,
      listCompleteness(subscriptionQueryByCustomer.get(itemId) ?? { ok: false, status: null }),
      listCompleteness(paymentQueryByCustomer.get(itemId) ?? { ok: false, status: null }),
      ...customerSubscriptions
        .filter(subscription => subscription.id)
        .map(subscription => listCompleteness(
          subscriptionPaymentQueryById.get(subscription.id as string) ?? { ok: false, status: null },
        )),
    ];
    const exactExternalReferenceMatch = item.externalReference === userId;
    const localLinked = Boolean(itemId && itemId === localCustomerId);
    const emailOnly = emailCandidateCustomerIds.has(itemId) && !localLinked && !exactExternalReferenceMatch;

    return {
      id: itemId || null,
      externalReferenceMatches: exactExternalReferenceMatch,
      emailMatches: (item.email ?? '').toLowerCase() === email,
      localLinked,
      relationship: localLinked
        ? 'local_link_confirmed'
        : exactExternalReferenceMatch
          ? 'exact_external_reference'
          : emailOnly
            ? 'email_candidate_only'
            : 'unmatched',
      subscriptionCount: customerSubscriptions.length,
      activeSubscriptionCount: customerSubscriptions.filter(subscription => subscription.status === 'ACTIVE').length,
      paymentCount: customerPayments.length,
      receivedPaymentCount: customerPayments.filter(payment => payment.status === 'RECEIVED').length,
      paymentStatuses: [...new Set(customerPayments.map(payment => payment.status).filter(Boolean))],
      searchComplete: combineCompleteness(completenessValues),
    };
  });

  const completenessLabels = [
    ['customers_by_reference', customersByReference],
    ['customers_by_email', customersByEmail],
    ...relatedSubscriptionQueries.map(item => [`subscriptions_by_customer:${item.customerId}`, item.result] as const),
    ...relatedPaymentQueries.map(item => [`payments_by_customer:${item.customerId}`, item.result] as const),
    ...relatedSubscriptionPaymentQueries.map(item => [`payments_by_subscription:${item.subscriptionId}`, item.result] as const),
  ];
  const incompleteSearches = completenessLabels
    .filter(([, result]) => listCompleteness(result as any) !== true)
    .map(([label, result]) => {
      const completeness = listCompleteness(result as any);
      return `${label}:${completeness === false ? 'incomplete_or_failed' : 'total_count_unavailable'}`;
    });

  return res.status(200).json({
    ok: true,
    readOnly: true,
    environment: 'sandbox',
    accountAuthenticated: true,
    matchingRule: {
      customerExternalReference: userId,
      subscriptionExternalReference: externalReference,
      emailSearchPerformed: true,
    },
    local: {
      account: accountResult.data ? {
        accessStatus: accountResult.data.access_status,
        trialStartedAt: accountResult.data.trial_started_at,
        trialEndsAt: accountResult.data.trial_ends_at,
        currentPlanKey: accountResult.data.current_plan_key,
        currentSubscriptionId: accountResult.data.current_subscription_id,
      } : null,
      customer: localCustomerResult.data ? {
        customerId: localCustomerResult.data.provider_customer_id,
        linked: true,
      } : { linked: false, customerId: null },
      subscriptions: localSubscriptions,
    },
    remote: {
      counts: {
        customers: safeCustomers.length,
        customersWithExactExternalReference: safeCustomers.filter(item => item.externalReferenceMatches).length,
        customersLocallyLinked: safeCustomers.filter(item => item.localLinked).length,
        subscriptions: safeSubscriptions.length,
        linkedSubscriptions: safeSubscriptions.filter(item => item.accountLinked).length,
        subscriptionsWithExactExternalReference: safeSubscriptions.filter(item => item.exactExternalReferenceMatch).length,
        payments: safePayments.length,
        subscriptionPayments: safePayments.filter(item => item.classification === 'subscription').length,
        independentPayments: safePayments.filter(item => item.classification === 'independent').length,
        emailCandidatePayments: safePayments.filter(item => item.classification === 'email_candidate').length,
        unmatchedPayments: safePayments.filter(item => ['unmatched', 'reference_conflict'].includes(item.classification)).length,
        paymentsWithExactExternalReference: safePayments.filter(item => item.exactExternalReferenceMatch).length,
      },
      customers: safeCustomers,
      subscriptions: safeSubscriptions,
      payments: safePayments,
      incompleteSearches,
      searchComplete: incompleteSearches.length === 0,
      listLimitPerQuery: 100,
    },
    conclusion: safeSubscriptions.some(item => item.exactExternalReferenceMatch)
      ? 'subscription_found'
      : safeCustomers.some(item => item.externalReferenceMatches)
        ? 'customer_found_subscription_not_found'
        : safeCustomers.length > 0
          ? 'customer_candidates_found_reference_not_confirmed'
          : 'no_customer_or_subscription_found',
  });
}
