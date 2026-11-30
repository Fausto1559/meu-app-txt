import type { VercelRequest, VercelResponse } from '@vercel/node';
import { asaasRequest, getAsaasEnvironment } from './_lib/asaas.js';

const TARGET_USER_ID = '0d995f92-6d8f-4111-b8a6-a0c92e1eb596';
const TARGET_EMAIL = 'faustoefiscal@gmail.com';
const TARGET_EXTERNAL_REFERENCE = `copiloto:${TARGET_USER_ID}:essencial';

type List<T> = { data?: T[]; totalCount?: number };
type Customer = {
  id?: string; externalReference?: string; email?: string;
  name?: string; cpfCnpj?: string;
};
type Subscription = {
  id?: string; customer?: string; externalReference?: string;
  status?: string; nextDueDate?: string; value?: number;
  billingType?: string; cycle?: string; dateCreated?: string;
  description?: string;
};
type Payment = {
  id?: string; customer?: string; subscription?: string;
  externalReference?: string; status?: string; value?: number;
  billingType?: string; dueDate?: string; paymentDate?: string;
  dateCreated?: string;
};

function safeError(error: unknown) {
  const status = typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status?: number }).status) || null
    : null;
  return { ok: false, httpStatus: status };
}

async function list<T>(path: string): Promise<{ ok: true; result: List<T> } | { ok: false; error: { ok: false; httpStatus: number | null } }> {
  try {
    return { ok: true, result: await asaasRequest<List<T>>(path) };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('X-Copiloto-Audit', 'temporary-read-only-2026-11-30');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    const environment = getAsaasEnvironment();
    if (environment !== 'sandbox') {
      return res.status(409).json({ ok: false, error: 'Audit endpoint is restricted to Sandbox.' });
    }

    const account = await asaasRequest<{ id?: string }>('/myAccount/status/');
    if (!account?.id) {
      return res.status(502).json({ ok: false, error: 'Sandbox account identity was not confirmed.' });
    }

    const [byReference, byEmail, subscriptionsByReference, paymentsByReference] = await Promise.all([
      list<Customer>(`/customers?externalReference=${encodeURIComponent(TARGET_USER_ID)}&limit=100&offset=0`),
      list<Customer>(`/customers?email=${encodeURIComponent(TARGET_EMAIL)}&limit=100&offset=0`),
      list<Subscription>(`/subscriptions?externalReference=${encodeURIComponent(TARGET_EXTERNAL_REFERENCE)}&limit=100&offset=0&includeDeleted=true`),
      list<Payment>(`/payments?externalReference=${encodeURIComponent(TARGET_EXTERNAL_REFERENCE)}&limit=100&offset=0`),
    ]);

    if (!byReference.ok || !byEmail.ok || !subscriptionsByReference.ok || !paymentsByReference.ok) {
      return res.status(502).json({
        ok: false,
        environment: 'sandbox',
        accountAuthenticated: true,
        failures: {
          customersByReference: byReference.ok ? null : byReference.error,
          customersByEmail: byEmail.ok ? null : byEmail.error,
          subscriptionsByReference: subscriptionsByReference.ok ? null : subscriptionsByReference.error,
          paymentsByReference: paymentsByReference.ok ? null : paymentsByReference.error,
        },
      });
    }

    const customerMap = new Map<string, Customer>();
    for (const customer of [...(byReference.result.data ?? []), ...(byEmail.result.data ?? [])]) {
      if (customer.id) customerMap.set(customer.id, customer);
    }
    const customers = [...customerMap.values()];
    const exactReferenceCustomers = customers.filter(c => c.externalReference === TARGET_USER_ID);

    const subscriptionsMap = new Map<string, Subscription>();
    for (const sub of subscriptionsByReference.result.data ?? []) {
      if (sub.id && sub.externalReference === TARGET_EXTERNAL_REFERENCE) subscriptionsMap.set(sub.id, sub);
    }

    const customerSubscriptions = await Promise.all(customers.map(async customer => {
      if (!customer.id) return { customerId: null, result: null };
      const result = await list<Subscription>(
        `/subscriptions?customer=${encodeURIComponent(customer.id)}&limit=100&offset=0&includeDeleted=true`,
      );
      return { customerId: customer.id, result };
    }));

    for (const entry of customerSubscriptions) {
      if (entry.result?.ok) {
        for (const sub of entry.result.result.data ?? []) {
          if (sub.id && sub.externalReference === TARGET_EXTERNAL_REFERENCE) subscriptionsMap.set(sub.id, sub);
        }
      }
    }

    const subscriptions = [...subscriptionsMap.values()];
    const payments = new Map<string, Payment>();
    for (const payment of paymentsByReference.result.data ?? []) {
      if (payment.id) payments.set(payment.id, payment);
    }

    const subscriptionPayments = await Promise.all(subscriptions.map(async sub => {
      if (!sub.id) return { subscriptionId: null, result: null };
      const result = await list<Payment>(`/subscriptions/${encodeURIComponent(sub.id)}/payments`);
      return { subscriptionId: sub.id, result };
    }));

    for (const entry of subscriptionPayments) {
      if (entry.result?.ok) {
        for (const payment of entry.result.result.data ?? []) {
          if (payment.id) payments.set(payment.id, payment);
        }
      }
    }

    const customerPaymentResults = await Promise.all(customers.map(async customer => {
      if (!customer.id) return null;
      return list<Payment>(`/payments?customer=${encodeURIComponent(customer.id)}&limit=100&offset=0`);
    }));

    for (const result of customerPaymentResults) {
      if (result?.ok) {
        for (const payment of result.result.data ?? []) {
          if (payment.id && (payment.subscription || payment.externalReference === TARGET_EXTERNAL_REFERENCE)) {
            payments.set(payment.id, payment);
          }
        }
      }
    }

    const safeCustomers = customers.map(c => ({
      id: c.id ?? null,
      externalReferenceMatches: c.externalReference === TARGET_USER_ID,
      emailMatches: (c.email ?? '').toLowerCase() === TARGET_EMAIL,
      hasExternalReference: Boolean(c.externalReference),
    }));

    const safeSubscriptions = subscriptions.map(s => ({
      id: s.id ?? null,
      customerId: s.customer ?? null,
      externalReferenceMatches: s.externalReference === TARGET_EXTERNAL_REFERENCE,
      status: s.status ?? null,
      value: s.value ?? null,
      billingType: s.billingType ?? null,
      cycle: s.cycle ?? null,
      nextDueDate: s.nextDueDate ?? null,
      dateCreated: s.dateCreated ?? null,
    }));

    const safePayments = [...payments.values()].map(p => ({
      id: p.id ?? null,
      customerId: p.customer ?? null,
      subscriptionId: p.subscription ?? null,
      externalReferenceMatches: p.externalReference === TARGET_EXTERNAL_REFERENCE,
      status: p.status ?? null,
      value: p.value ?? null,
      billingType: p.billingType ?? null,
      dueDate: p.dueDate ?? null,
      paymentDate: p.paymentDate ?? null,
      dateCreated: p.dateCreated ?? null,
    }));

    return res.status(200).json({
      ok: true,
      readOnly: true,
      environment: 'sandbox',
      accountAuthenticated: true,
      accountIdPresent: Boolean(account.id),
      target: {
        userId: TARGET_USER_ID,
        plan: 'essencial',
        expectedValue: 19.90,
        expectedBillingType: 'PIX',
        expectedCycle: 'MONTHLY',
        externalReference: TARGET_EXTERNAL_REFERENCE,
      },
      search: {
        customersByReference: byReference.result.totalCount ?? (byReference.result.data ?? []).length,
        customersByEmail: byEmail.result.totalCount ?? (byEmail.result.data ?? []).length,
        uniqueCustomers: safeCustomers.length,
        exactReferenceCustomers: exactReferenceCustomers.length,
        exactReferenceSubscriptions: safeSubscriptions.length,
        uniquePayments: safePayments.length,
        subscriptionPaymentQueries: subscriptionPayments.map(x => ({
          subscriptionId: x.subscriptionId,
          ok: x.result?.ok ?? false,
          count: x.result?.ok ? (x.result.result.data ?? []).length : null,
          error: x.result?.ok ? null : x.result?.error,
        })),
        customerPaymentQueries: customerPaymentResults.map(x => ({
          ok: x?.ok ?? false,
          count: x?.ok ? (x.result.data ?? []).length : null,
          error: x?.ok ? null : x?.error,
        })),
      },
      customers: safeCustomers,
      subscriptions: safeSubscriptions,
      payments: safePayments,
    });
  } catch (error) {
    const safe = safeError(error);
    return res.status(503).json({
      ok: false,
      environment: 'sandbox',
      accountAuthenticated: false,
      error: safe,
    });
  }
}
