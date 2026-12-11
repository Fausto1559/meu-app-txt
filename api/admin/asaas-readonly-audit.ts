import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';
import { getAdminSupabase } from '../_lib/adminSupabase.js';
import { asaasRequest, getAsaasEnvironment } from '../_lib/asaas.js';
import { summarizeAsaasCustomerRelationship } from '../_lib/asaasAuditCustomerSummary.js';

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
  for (const query of relatedPaymentQueries) {
    if (query.result.ok) {
      for (const item of query.result.result.data ?? []) {
        if (
          item.id &&
          (item.externalReference === externalReference ||
            (item.subscription && subscriptions.has(item.subscription)))
        ) {
          payments.set(item.id, item);
        }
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

  const subscriptionQueriesByCustomer = new Map(relatedSubscriptionQueries.map(item => [item.customerId, item]));
  const paymentQueriesByCustomer = new Map(relatedPaymentQueries.map(item => [item.customerId, item]));
  const safeCustomers = [...customers.values()].map(item => {
    const customerId = item.id ?? '';
    const subscriptionQuery = subscriptionQueriesByCustomer.get(customerId);
    const paymentQuery = paymentQueriesByCustomer.get(customerId);
    const subscriptionList = subscriptionQuery?.result.ok ? subscriptionQuery.result.result : null;
    const paymentList = paymentQuery?.result.ok ? paymentQuery.result.result : null;
    const subscriptionsForCustomer = subscriptionList?.data ?? [];
    const paymentsForCustomer = paymentList?.data ?? [];
    const summary = summarizeAsaasCustomerRelationship({
      customer: item,
      subscriptions: subscriptionsForCustomer,
      payments: paymentsForCustomer,
      userId,
      email,
      localCustomerId: localCustomerResult.data?.provider_customer_id ?? null,
    });
    const subscriptionSearchComplete = Boolean(subscriptionList) &&
      (typeof subscriptionList?.totalCount === 'number'
        ? subscriptionList.totalCount <= subscriptionsForCustomer.length
        : subscriptionsForCustomer.length < 100);
    const paymentSearchComplete = Boolean(paymentList) &&
      (typeof paymentList?.totalCount === 'number'
        ? paymentList.totalCount <= paymentsForCustomer.length
        : paymentsForCustomer.length < 100);
    return { ...summary, relatedSearchComplete: subscriptionSearchComplete && paymentSearchComplete };
  });
  const safeSubscriptions = [...subscriptions.values()].map(item => ({
    id: item.id ?? null,
    customerId: item.customer ?? null,
    externalReference: item.externalReference ?? null,
    exactExternalReferenceMatch: item.externalReference === externalReference,
    status: item.status ?? null,
    value: item.value ?? null,
    billingType: item.billingType ?? null,
    cycle: item.cycle ?? null,
    nextDueDate: item.nextDueDate ?? null,
    dateCreated: item.dateCreated ?? null,
  }));
  const safePayments = [...payments.values()].map(item => ({
    id: item.id ?? null,
    customerId: item.customer ?? null,
    subscriptionId: item.subscription ?? null,
    externalReference: item.externalReference ?? null,
    exactExternalReferenceMatch: item.externalReference === externalReference,
    status: item.status ?? null,
    value: item.value ?? null,
    billingType: item.billingType ?? null,
    dueDate: item.dueDate ?? null,
    paymentDate: item.paymentDate ?? null,
    dateCreated: item.dateCreated ?? null,
  }));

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
        subscriptions: safeSubscriptions.length,
        subscriptionsWithExactExternalReference: safeSubscriptions.filter(item => item.exactExternalReferenceMatch).length,
        payments: safePayments.length,
        paymentsWithExactExternalReference: safePayments.filter(item => item.exactExternalReferenceMatch).length,
      },
      customers: safeCustomers,
      subscriptions: safeSubscriptions,
      payments: safePayments,
      incompleteSearches: [
        ...relatedSubscriptionQueries.filter(item => !item.result.ok ||
          (typeof item.result.result.totalCount === 'number'
            ? item.result.result.totalCount > (item.result.result.data ?? []).length
            : (item.result.result.data ?? []).length >= 100),
        ).map(item => `subscriptions_by_customer:${item.customerId}`),
        ...relatedPaymentQueries.filter(item => !item.result.ok ||
          (typeof item.result.result.totalCount === 'number'
            ? item.result.result.totalCount > (item.result.result.data ?? []).length
            : (item.result.result.data ?? []).length >= 100),
        ).map(item => `payments_by_customer:${item.customerId}`),
        ...relatedSubscriptionPaymentQueries.filter(item => !item.result.ok).map(item => `payments_by_subscription:${item.subscriptionId}`),
      ],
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
