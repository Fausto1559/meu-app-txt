import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';
import { getAdminSupabase } from '../_lib/adminSupabase.js';
import { handleSaasUsageReport } from '../_lib/saasUsageReport.js';

type VercelRequestWithQuery = VercelRequest & {
  query?: Record<string, string | string[] | undefined>;
};

type ReportPeriod = 'diario' | 'semanal' | 'mensal';

const PAGE_SIZE = 500;
const MAX_ROWS = 5000;
const USER_PAGE_SIZE = 1000;
const MAX_USER_PAGES = 10;

function queryValue(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return null;
}

function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addDays(value: string, amount: number): string {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return date.toISOString().slice(0, 10);
}

function periodBounds(period: ReportPeriod, referenceDate: string) {
  let start = referenceDate;
  let endExclusive = addDays(referenceDate, 1);

  if (period === 'semanal') {
    const date = new Date(referenceDate + 'T00:00:00.000Z');
    const mondayOffset = (date.getUTCDay() + 6) % 7;
    start = addDays(referenceDate, -mondayOffset);
    endExclusive = addDays(start, 7);
  } else if (period === 'mensal') {
    const [year, month] = referenceDate.split('-').map(Number);
    start = year + '-' + String(month).padStart(2, '0') + '-01';
    const nextMonth = month === 12
      ? String(year + 1) + '-01-01'
      : String(year) + '-' + String(month + 1).padStart(2, '0') + '-01';
    endExclusive = nextMonth;
  }

  // Os períodos comerciais usam o calendário de Brasília (UTC-03:00).
  const startAt = new Date(start + 'T00:00:00-03:00').toISOString();
  const endAt = new Date(endExclusive + 'T00:00:00-03:00').toISOString();

  return {
    start,
    end: addDays(endExclusive, -1),
    startAt,
    endAt,
  };
}

function isWithinPeriod(value: string | null | undefined, startAt: string, endAt: string): boolean {
  if (!value) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) &&
    timestamp >= Date.parse(startAt) &&
    timestamp < Date.parse(endAt);
}

function isCheckoutReservation(item: any): boolean {
  return item?.metadata?.checkoutReservation === true ||
    item?.metadata?.checkoutReservation === 'true';
}

function hasAsaasSubscription(item: any): boolean {
  return typeof item?.provider_subscription_id === 'string' &&
    item.provider_subscription_id.trim().length > 0;
}

function isCanceledCheckoutAttempt(item: any): boolean {
  return !hasAsaasSubscription(item) &&
    ['canceled', 'expired', 'suspended'].includes(
      String(item?.status || '').trim().toLowerCase(),
    );
}

function normalizedPlanKey(value: unknown): 'essencial' | 'profissional' | 'pro' | 'outro' {
  const key = String(value || '').trim().toLowerCase();
  if (key === 'essencial') return 'essencial';
  if (key === 'profissional' || key === 'intermediario' || key === 'intermediário') return 'profissional';
  if (key === 'pro') return 'pro';
  return 'outro';
}

function planName(value: unknown): string {
  const key = normalizedPlanKey(value);
  if (key === 'essencial') return 'Essencial';
  if (key === 'profissional') return 'Intermediário';
  if (key === 'pro') return 'Pro';
  return String(value || 'Plano não identificado');
}

async function fetchAllRows(buildQuery: () => any) {
  const rows: any[] = [];
  let complete = true;

  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error('Falha ao consultar uma das fontes de cobrança.');
    const page = Array.isArray(data) ? data : [];
    rows.push(...page);

    if (page.length < PAGE_SIZE) break;
    if (offset + PAGE_SIZE >= MAX_ROWS) complete = false;
  }

  return { rows, complete };
}

async function fetchAuthUsers(supabase: any) {
  const users: any[] = [];
  let complete = true;

  for (let page = 1; page <= MAX_USER_PAGES; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: USER_PAGE_SIZE,
    });

    if (error) throw new Error('Falha ao consultar os e-mails das contas cadastradas.');
    const currentPage = Array.isArray(data?.users) ? data.users : [];
    users.push(...currentPage);

    if (currentPage.length < USER_PAGE_SIZE) break;
    if (page === MAX_USER_PAGES) complete = false;
  }

  return { users, complete };
}


const ALLOWED_EVENTS = new Set([
  'session_started', 'financial_record_created', 'voice_command_used',
  'calculator_used', 'demo_video_played', 'trial_paywall_viewed',
]);

function bearerToken(req: VercelRequest): string | null {
  const value = req.headers?.authorization;
  if (typeof value !== 'string') return null;
  const match = /^Bearer\\s+([^\\s]+)$/i.exec(value.trim());
  return match?.[1] ?? null;
}

function cleanEventMetadata(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const input = value as Record<string, unknown>;
  const output: Record<string, string> = {};
  for (const key of ['field', 'utm_source', 'utm_medium', 'utm_campaign']) {
    const raw = input[key];
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().replace(/[<>\\r\\n]/g, '').slice(0, 80);
    if (!clean) continue;
    if (key === 'field' && !['vendas', 'receber', 'pagar'].includes(clean)) continue;
    output[key] = clean;
  }
  return output;
}

async function handleTelemetryPost(req: VercelRequest, res: VercelResponse) {
  const token = bearerToken(req);
  if (!token) return jsonError(res, 401, 'Autenticação necessária.');
  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
  try {
    const supabase = getAdminSupabase();
    const { data, error } = await supabase.auth.getUser(token);
    const userId = data.user?.id;
    if (error || !userId) return jsonError(res, 401, 'Sessão inválida ou expirada.');

    if (body.action === 'consent') {
      if (typeof body.accepted !== 'boolean' || body.consentVersion !== 'saas-usage-v1') {
        return jsonError(res, 400, 'Consentimento inválido.');
      }
      const now = new Date().toISOString();
      if (body.accepted) {
        const { error: writeError } = await supabase.from('saas_usage_consents').upsert({
          user_id: userId, consent_version: 'saas-usage-v1',
          accepted_at: now, revoked_at: null, updated_at: now,
        }, { onConflict: 'user_id' });
        if (writeError) throw writeError;
      } else {
        const { error: revokeError } = await supabase.from('saas_usage_consents')
          .update({ revoked_at: now, updated_at: now }).eq('user_id', userId);
        if (revokeError) throw revokeError;
      }
      return res.status(200).json({ ok: true, accepted: body.accepted });
    }

    if (body.action === 'event') {
      const eventName = typeof body.eventName === 'string' ? body.eventName : '';
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
      if (!ALLOWED_EVENTS.has(eventName) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
        return jsonError(res, 400, 'Evento inválido.');
      }
      const { data: consent, error: consentError } = await supabase.from('saas_usage_consents')
        .select('accepted_at,revoked_at').eq('user_id', userId).maybeSingle();
      if (consentError) throw consentError;
      if (!consent?.accepted_at || consent.revoked_at) {
        return jsonError(res, 403, 'Métricas de uso não autorizadas.');
      }
      const { error: insertError } = await supabase.from('saas_usage_events').insert({
        user_id: userId, session_id: sessionId, event_name: eventName,
        metadata: cleanEventMetadata(body.metadata),
      });
      if (insertError) throw insertError;
      return res.status(202).json({ ok: true });
    }

    return jsonError(res, 400, 'Ação de telemetria inválida.');
  } catch (error) {
    console.error('Falha na telemetria SaaS:', error instanceof Error ? error.message : 'erro desconhecido');
    return jsonError(res, 503, 'Serviço de métricas temporariamente indisponível.');
  }
}

function jsonError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'POST') return handleTelemetryPost(req, res);
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST');
    return jsonError(res, 405, 'Method Not Allowed');
  }
  const query = (req as VercelRequestWithQuery).query;
  if (queryValue(query?.view) === 'usage') {
    return handleSaasUsageReport(req, res);
  }

  const authorization = await requireAdmin(req, ['owner']);
  if ('status' in authorization) {
    return jsonError(res, authorization.status, authorization.error);
  }

  const periodValue = queryValue(query?.period) || 'mensal';
  const referenceDate = queryValue(query?.referenceDate) ||
    new Date().toISOString().slice(0, 10);

  if (!['diario', 'semanal', 'mensal'].includes(periodValue)) {
    return jsonError(res, 400, 'Periodicidade inválida.');
  }
  if (!isValidISODate(referenceDate)) {
    return jsonError(res, 400, 'Data de referência inválida. Use AAAA-MM-DD.');
  }

  const period = periodValue as ReportPeriod;
  const bounds = periodBounds(period, referenceDate);

  try {
    const supabase = getAdminSupabase();

    const [subscriptionResult, paymentResult, accountResult, customerResult, authUserResult, adminMembershipResult] =
      await Promise.all([
        fetchAllRows(() => supabase
          .from('subscriptions')
          .select('id,user_id,provider,provider_subscription_id,plan_key,status,value,billing_type,created_at,metadata')
          .eq('provider', 'asaas')
          .order('created_at', { ascending: false })),
        fetchAllRows(() => supabase
          .from('payments')
          .select('id,user_id,subscription_id,provider,provider_payment_id,provider_subscription_id,status,billing_type,value,net_value,due_date,payment_date,created_at')
          .eq('provider', 'asaas')
          .order('created_at', { ascending: false })),
        fetchAllRows(() => supabase
          .from('billing_accounts')
          .select('user_id,access_status,current_plan_key,current_subscription_id,created_at')),
        fetchAllRows(() => supabase
          .from('billing_customers')
          .select('user_id,customer_name,customer_email')
          .eq('provider', 'asaas')),
        fetchAuthUsers(supabase),
        fetchAllRows(() => supabase
          .from('admin_memberships')
          .select('user_id,role,is_active')
          .order('created_at', { ascending: false })),
      ]);

    const subscriptions = subscriptionResult.rows;
    const payments = paymentResult.rows;
    const accounts = accountResult.rows;
    const billingCustomers = customerResult.rows;
    const authUsers = authUserResult.users;
    const adminMemberships = adminMembershipResult.rows;

    const truncatedSources: string[] = [];
    if (!subscriptionResult.complete) truncatedSources.push('assinaturas');
    if (!paymentResult.complete) truncatedSources.push('pagamentos');
    if (!accountResult.complete) truncatedSources.push('contas');
    if (!customerResult.complete) truncatedSources.push('clientes vinculados');
    if (!authUserResult.complete) truncatedSources.push('usuários');
    if (!adminMembershipResult.complete) truncatedSources.push('equipe administrativa');

    // Usuários com vínculo administrativo ativo são equipe, não clientes.
    // A exclusão é por UUID e vale para todos os indicadores comerciais.
    const activeAdminUserIds = new Set(
      adminMemberships
        .filter((item) => item?.is_active === true && typeof item?.user_id === 'string')
        .map((item) => item.user_id),
    );
    const customerAuthUsers = authUsers.filter((user) => !activeAdminUserIds.has(user?.id));
    const customerAccounts = accounts.filter((item) => !activeAdminUserIds.has(item?.user_id));
    const customerSubscriptions = subscriptions.filter((item) => !activeAdminUserIds.has(item?.user_id));

    const emailByUserId = new Map<string, string>();
    for (const user of authUsers) {
      if (user?.id && user?.email) emailByUserId.set(user.id, user.email);
    }

    const customerByUserId = new Map<string, any>();
    for (const customer of billingCustomers) {
      if (customer?.user_id) customerByUserId.set(customer.user_id, customer);
    }

    // Só existe contratação efetiva quando o Asaas forneceu um ID remoto de assinatura.
    // Isso vale inclusive se a assinatura estiver vinculada à conta usada pela equipe administrativa:
    // a identidade administrativa é excluída da base de clientes, mas não apaga uma contratação real.
    const actualSubscriptions = subscriptions.filter(hasAsaasSubscription);
    const actualSubscriptionIds = new Set(actualSubscriptions.map((item) => item.id));
    const actualProviderSubscriptionIds = new Set(
      actualSubscriptions.map((item) => item.provider_subscription_id).filter(Boolean),
    );
    // Pagamentos avulsos (sem vínculo com uma assinatura real) não entram na receita recorrente.
    const subscriptionPayments = payments.filter((item) =>
      (item.subscription_id && actualSubscriptionIds.has(item.subscription_id)) ||
      (item.provider_subscription_id && actualProviderSubscriptionIds.has(item.provider_subscription_id))
    );
    const reservations = customerSubscriptions.filter((item) =>
      !hasAsaasSubscription(item) &&
      isCheckoutReservation(item) &&
      String(item?.status || '').trim().toLowerCase() === 'pending'
    );
    const canceledCheckoutAttempts = customerSubscriptions.filter(isCanceledCheckoutAttempt).length;
    const periodSubscriptions = actualSubscriptions
      .filter((item) => isWithinPeriod(item.created_at, bounds.startAt, bounds.endAt))
      .sort((a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || ''));

    const periodPayments = subscriptionPayments.filter((item) =>
      (item.status === 'confirmed' || item.status === 'received') &&
      isWithinPeriod(item.payment_date, bounds.startAt, bounds.endAt)
    );

    const latestPaymentBySubscription = new Map<string, any>();
    const subscriptionIdByProviderId = new Map<string, string>();
    for (const subscription of actualSubscriptions) {
      if (subscription.provider_subscription_id) {
        subscriptionIdByProviderId.set(subscription.provider_subscription_id, subscription.id);
      }
    }
    const orderedPayments = [...subscriptionPayments].sort((a, b) =>
      Date.parse(b.payment_date || b.created_at || '') -
      Date.parse(a.payment_date || a.created_at || '')
    );
    for (const payment of orderedPayments) {
      const localId = payment.subscription_id ||
        subscriptionIdByProviderId.get(payment.provider_subscription_id || '');
      if (localId && !latestPaymentBySubscription.has(localId)) {
        latestPaymentBySubscription.set(localId, payment);
      }
    }

    const plans = {
      essencial: 0,
      profissional: 0,
      pro: 0,
    };
    let newSubscriptionValue = 0;
    for (const subscription of periodSubscriptions) {
      const key = normalizedPlanKey(subscription.plan_key);
      if (key !== 'outro') plans[key] += 1;
      newSubscriptionValue += Number(subscription.value || 0);
    }

    const activeSubscriptions = actualSubscriptions.filter((item) => item.status === 'active');
    const pendingSubscriptions = actualSubscriptions.filter((item) => item.status === 'pending');
    const overdueSubscriptions = actualSubscriptions.filter((item) => item.status === 'overdue');
    const canceledSubscriptions = actualSubscriptions.filter((item) =>
      item.status === 'canceled' || item.status === 'expired' || item.status === 'suspended'
    );
    const mrr = activeSubscriptions.reduce((total, item) => total + Number(item.value || 0), 0);

    const accountStatusCounts = {
      trial: customerAccounts.filter((item) => item.access_status === 'trial').length,
      active: customerAccounts.filter((item) => item.access_status === 'active').length,
      expired: customerAccounts.filter((item) => item.access_status === 'expired').length,
      past_due: customerAccounts.filter((item) => item.access_status === 'past_due').length,
      suspended: customerAccounts.filter((item) => item.access_status === 'suspended').length,
    };

    const newAccounts = customerAccounts.filter((item) =>
      isWithinPeriod(item.created_at, bounds.startAt, bounds.endAt)
    );

    const paymentsReceivedGross = periodPayments.reduce(
      (total, item) => total + Number(item.value || 0), 0
    );
    const paymentsReceivedNet = periodPayments.reduce(
      (total, item) => total + Number(item.net_value ?? item.value ?? 0), 0
    );

    const subscriptionRows = periodSubscriptions.map((item) => {
      const customer = customerByUserId.get(item.user_id);
      const payment = latestPaymentBySubscription.get(item.id);
      return {
        id: item.id,
        customerName: customer?.customer_name || null,
        customerEmail: customer?.customer_email || emailByUserId.get(item.user_id) || 'Não identificado',
        planKey: normalizedPlanKey(item.plan_key),
        planName: planName(item.plan_key),
        status: item.status,
        value: Number(item.value || 0),
        billingType: item.billing_type || null,
        createdAt: item.created_at || null,
        providerSubscriptionId: item.provider_subscription_id || null,
        latestPayment: payment ? {
          status: payment.status,
          value: Number(payment.value || 0),
          paymentDate: payment.payment_date || null,
          dueDate: payment.due_date || null,
          billingType: payment.billing_type || null,
        } : null,
      };
    });

    return res.status(200).json({
      ok: true,
      source: 'supabase_server',
      period: {
        type: period,
        referenceDate,
        start: bounds.start,
        end: bounds.end,
      },
      summary: {
        registeredClients: customerAuthUsers.length,
        newAccounts: newAccounts.length,
        newSubscriptions: periodSubscriptions.length,
        newSubscriptionValue,
        plans,
        reservations: reservations.length,
        canceledCheckoutAttempts,
        activeSubscriptions: activeSubscriptions.length,
        pendingSubscriptions: pendingSubscriptions.length,
        overdueSubscriptions: overdueSubscriptions.length,
        canceledSubscriptions: canceledSubscriptions.length,
        mrr,
        paymentsReceivedCount: periodPayments.length,
        paymentsReceivedGross,
        paymentsReceivedNet,
        accountStatusCounts,
      },
      subscriptions: subscriptionRows,
      completeness: {
        complete: truncatedSources.length === 0,
        truncatedSources,
        counts: {
          subscriptions: subscriptions.length,
          payments: payments.length,
          billingAccounts: accounts.length,
          billingCustomers: billingCustomers.length,
          authUsers: authUsers.length,
          adminMemberships: adminMemberships.length,
        },
      },
    });
  } catch (error) {
    console.error(
      'Falha ao gerar relatório comercial SaaS:',
      error instanceof Error ? error.message : 'erro desconhecido'
    );
    return jsonError(res, 503, 'Não foi possível consultar os dados comerciais no servidor. Nenhum dado foi alterado.');
  }
}
