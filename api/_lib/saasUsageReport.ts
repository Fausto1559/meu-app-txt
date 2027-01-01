import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from './adminAuth.js';
import { getAdminSupabase } from './adminSupabase.js';

type VercelRequestWithQuery = VercelRequest & {
  query?: Record<string, string | string[] | undefined>;
};

type Period = 'diario' | 'semanal' | 'mensal';
const PAGE = 1000;
const MAX_PAGES = 10;

function valueOf(input: unknown): string | null {
  if (typeof input === 'string') return input;
  if (Array.isArray(input) && typeof input[0] === 'string') return input[0];
  return null;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function addDays(value: string, amount: number): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

function bounds(period: Period, reference: string) {
  let start = reference;
  let endExclusive = addDays(reference, 1);
  if (period === 'semanal') {
    const day = new Date(reference + 'T00:00:00Z').getUTCDay();
    start = addDays(reference, -((day + 6) % 7));
    endExclusive = addDays(start, 7);
  } else if (period === 'mensal') {
    const [year, month] = reference.split('-').map(Number);
    start = year + '-' + String(month).padStart(2, '0') + '-01';
    endExclusive = month === 12
      ? String(year + 1) + '-01-01'
      : String(year) + '-' + String(month + 1).padStart(2, '0') + '-01';
  }
  return {
    start,
    end: addDays(endExclusive, -1),
    startAt: new Date(start + 'T00:00:00-03:00').toISOString(),
    endAt: new Date(endExclusive + 'T00:00:00-03:00').toISOString(),
  };
}

function inside(value: string | null | undefined, startAt: string, endAt: string): boolean {
  if (!value) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && time >= Date.parse(startAt) && time < Date.parse(endAt);
}

async function fetchAll(build: () => any) {
  const rows: any[] = [];
  let complete = true;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE;
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw new Error('Falha ao consultar dados de telemetria.');
    const current = Array.isArray(data) ? data : [];
    rows.push(...current);
    if (current.length < PAGE) break;
    if (page === MAX_PAGES - 1) complete = false;
  }
  return { rows, complete };
}

async function fetchUsers(supabase: any) {
  const users: any[] = [];
  let complete = true;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error('Falha ao consultar contas cadastradas.');
    const current = Array.isArray(data?.users) ? data.users : [];
    users.push(...current);
    if (current.length < PAGE) break;
    if (page === MAX_PAGES) complete = false;
  }
  return { users, complete };
}

export async function handleSaasUsageReport(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const authorization = await requireAdmin(req, ['owner']);
  if ('status' in authorization) {
    return res.status(authorization.status).json({ ok: false, error: authorization.error });
  }

  const query = (req as VercelRequestWithQuery).query;
  const periodInput = valueOf(query?.period) || 'mensal';
  const referenceDate = valueOf(query?.referenceDate) || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  if (!['diario', 'semanal', 'mensal'].includes(periodInput)) {
    return res.status(400).json({ ok: false, error: 'Periodicidade inválida.' });
  }
  if (!validDate(referenceDate)) {
    return res.status(400).json({ ok: false, error: 'Data de referência inválida.' });
  }

  try {
    const supabase = getAdminSupabase();
    const range = bounds(periodInput as Period, referenceDate);
    const [eventsResult, accountsResult, subscriptionsResult, paymentsResult, usersResult, consentsResult, adminMembershipsResult] = await Promise.all([
      fetchAll(() => supabase.from('saas_usage_events')
        .select('user_id,session_id,event_name,metadata,occurred_at')
        .gte('occurred_at', range.startAt)
        .lt('occurred_at', range.endAt)
        .order('occurred_at', { ascending: false })),
      fetchAll(() => supabase.from('billing_accounts')
        .select('user_id,trial_started_at,trial_ends_at,access_status,current_plan_key,created_at')),
      fetchAll(() => supabase.from('subscriptions')
        .select('id,user_id,plan_key,status,value,created_at,provider')
        .eq('provider', 'asaas')),
      fetchAll(() => supabase.from('payments')
        .select('user_id,status,value,net_value,payment_date,created_at,provider')
        .eq('provider', 'asaas')),
      fetchUsers(supabase),
      fetchAll(() => supabase.from('saas_usage_consents')
        .select('user_id,accepted_at,revoked_at')),
      fetchAll(() => supabase.from('admin_memberships')
        .select('user_id,role,is_active')
        .eq('is_active', true)),
    ]);

    const events = eventsResult.rows;
    const accounts = accountsResult.rows;
    const subscriptions = subscriptionsResult.rows;
    const payments = paymentsResult.rows;
    const users = usersResult.users;
    const activeAdminUserIds = new Set(adminMembershipsResult.rows
      .filter((item) => item?.is_active === true && typeof item?.user_id === 'string')
      .map((item) => item.user_id));
    const activeConsentUserIds = new Set(consentsResult.rows
      .filter((item) => item.accepted_at && !item.revoked_at)
      .map((item) => item.user_id));

    const activeUserIds = new Set(events.map((event) => event.user_id));
    const sessionIds = new Set(events.filter((event) => event.event_name === 'session_started').map((event) => event.session_id));
    const countEvent = (name: string) => events.filter((event) => event.event_name === name).length;
    const userById = new Map(users.map((user) => [user.id, user]));

    const activeSubscriptions = subscriptions.filter((item) => item.status === 'active');
    const pendingSubscriptions = subscriptions.filter((item) => item.status === 'pending');
    const overdueSubscriptions = subscriptions.filter((item) => item.status === 'overdue');
    const canceledSubscriptions = subscriptions.filter((item) => ['canceled', 'expired', 'suspended'].includes(item.status));
    const mrr = activeSubscriptions.reduce((sum, item) => sum + Number(item.value || 0), 0);
    const paidUserIds = new Set(activeSubscriptions.map((item) => item.user_id));
    const conversionBase = accounts.filter((item) => item.access_status !== 'suspended').length;
    const conversionRate = conversionBase > 0 ? Number((paidUserIds.size / conversionBase * 100).toFixed(1)) : 0;

    const paidPayments = payments.filter((item) =>
      ['confirmed', 'received'].includes(item.status) && inside(item.payment_date, range.startAt, range.endAt)
    );
    const receivedGross = paidPayments.reduce((sum, item) => sum + Number(item.value || 0), 0);
    const receivedNet = paidPayments.reduce((sum, item) => sum + Number(item.net_value ?? item.value ?? 0), 0);

    const today = new Date(referenceDate + 'T12:00:00-03:00');
    const trialRadar = accounts.filter((account) => {
      if (account.access_status !== 'trial' || !account.trial_ends_at) return false;
      const remaining = (Date.parse(account.trial_ends_at) - today.getTime()) / 86400000;
      return remaining >= 0 && remaining <= 6;
    }).map((account) => {
      const user = userById.get(account.user_id);
      return {
        userId: account.user_id,
        email: user?.email || 'Não identificado',
        trialEndsAt: account.trial_ends_at,
        daysRemaining: Math.max(0, Math.ceil((Date.parse(account.trial_ends_at) - today.getTime()) / 86400000)),
      };
    });

    const lastActivityByUser = new Map<string, string>();
    const allActivityResult = await fetchAll(() => supabase.from('saas_usage_events')
      .select('user_id,occurred_at')
      .order('occurred_at', { ascending: false }));
    for (const event of allActivityResult.rows) {
      if (!lastActivityByUser.has(event.user_id)) lastActivityByUser.set(event.user_id, event.occurred_at);
    }
    const dailyBounds = bounds('diario', referenceDate);
    const weeklyBounds = bounds('semanal', referenceDate);
    const monthlyBounds = bounds('mensal', referenceDate);
    const uniqueActiveUsers = (startAt: string, endAt: string) => new Set(
      allActivityResult.rows
        .filter((event) => inside(event.occurred_at, startAt, endAt))
        .map((event) => event.user_id)
    ).size;
    const dau = uniqueActiveUsers(dailyBounds.startAt, dailyBounds.endAt);
    const wau = uniqueActiveUsers(weeklyBounds.startAt, weeklyBounds.endAt);
    const mau = uniqueActiveUsers(monthlyBounds.startAt, monthlyBounds.endAt);

    const churnRisk = accounts.filter((account) => {
      if (!['trial', 'active'].includes(account.access_status)) return false;
      if (!activeConsentUserIds.has(account.user_id)) return false;
      const last = lastActivityByUser.get(account.user_id);
      // Sem telemetria anterior não é possível classificar inatividade; não inventar risco.
      if (!last) return false;
      return Date.parse(last) < Date.now() - 7 * 86400000;
    }).map((account) => {
      const user = userById.get(account.user_id);
      return {
        userId: account.user_id,
        email: user?.email || 'Não identificado',
        lastActiveAt: lastActivityByUser.get(account.user_id) || null,
        accessStatus: account.access_status,
      };
    });

    const businessLimitYear = Number(referenceDate.slice(0, 4));
    const businessLimitPortfolio = {
      year: businessLimitYear,
      optedInAccounts: 0,
      incompleteProfiles: 0,
      suppressed: false,
      suppressedClassifications: [] as string[],
      incompleteProfilesSuppressed: false,
      byClassification: {
        autonomo: { participants: 0, actualAtOrAbove80: 0, actualAtOrAbove100: 0, projectedAtOrAbove80: 0 },
        nanoempreendedor: { participants: 0, actualAtOrAbove80: 0, actualAtOrAbove100: 0, projectedAtOrAbove80: 0 },
        mei: { participants: 0, actualAtOrAbove80: 0, actualAtOrAbove100: 0, projectedAtOrAbove80: 0 },
        me: { participants: 0, actualAtOrAbove80: 0, actualAtOrAbove100: 0, projectedAtOrAbove80: 0 },
        epp: { participants: 0, actualAtOrAbove80: 0, actualAtOrAbove100: 0, projectedAtOrAbove80: 0 },
      },
    };
    const validClassifications = ['autonomo', 'nanoempreendedor', 'mei', 'me', 'epp'];
    for (const user of users) {
      // Contas internas da equipe não integram a carteira de clientes, mesmo que exista opt-in.
      if (activeAdminUserIds.has(user.id)) continue;
      const monitor = user.user_metadata?.business_limit_monitor;
      if (monitor?.version !== 1 || monitor?.shareAggregate !== true || Number(monitor.year) !== businessLimitYear) continue;
      businessLimitPortfolio.optedInAccounts += 1;
      if (!validClassifications.includes(monitor.classification)) {
        businessLimitPortfolio.incompleteProfiles += 1;
        continue;
      }
      const bucket = businessLimitPortfolio.byClassification[monitor.classification as keyof typeof businessLimitPortfolio.byClassification];
      bucket.participants += 1;
      if (monitor.actualAtOrAbove80 === true) bucket.actualAtOrAbove80 += 1;
      if (monitor.actualBand === 'atOrAbove100') bucket.actualAtOrAbove100 += 1;
      if (monitor.projectedAtOrAbove80 === true) bucket.projectedAtOrAbove80 += 1;
    }

    const minimumGroupSize = 5;
    const actualOptedInAccounts = businessLimitPortfolio.optedInAccounts;
    if (actualOptedInAccounts > 0 && actualOptedInAccounts < minimumGroupSize) {
      businessLimitPortfolio.suppressed = true;
      businessLimitPortfolio.incompleteProfiles = 0;
      businessLimitPortfolio.incompleteProfilesSuppressed = true;
      businessLimitPortfolio.suppressedClassifications = Object.keys(businessLimitPortfolio.byClassification);
      for (const bucket of Object.values(businessLimitPortfolio.byClassification)) {
        bucket.participants = 0;
        bucket.actualAtOrAbove80 = 0;
        bucket.actualAtOrAbove100 = 0;
        bucket.projectedAtOrAbove80 = 0;
      }
    } else {
      for (const [classification, bucket] of Object.entries(businessLimitPortfolio.byClassification)) {
        if (bucket.participants > 0 && bucket.participants < minimumGroupSize) {
          businessLimitPortfolio.suppressedClassifications.push(classification);
          bucket.participants = 0;
          bucket.actualAtOrAbove80 = 0;
          bucket.actualAtOrAbove100 = 0;
          bucket.projectedAtOrAbove80 = 0;
        }
      }
      if (businessLimitPortfolio.incompleteProfiles > 0 &&
          businessLimitPortfolio.incompleteProfiles < minimumGroupSize) {
        businessLimitPortfolio.incompleteProfiles = 0;
        businessLimitPortfolio.incompleteProfilesSuppressed = true;
      }
    }
    // Expose only the minimum-cohort signal, never the exact total opt-in count.
    businessLimitPortfolio.optedInAccounts = actualOptedInAccounts >= minimumGroupSize ? minimumGroupSize : 0;

    const planCounts = {
      essencial: activeSubscriptions.filter((item) => item.plan_key === 'essencial').length,
      profissional: activeSubscriptions.filter((item) => ['profissional', 'intermediario'].includes(item.plan_key)).length,
      pro: activeSubscriptions.filter((item) => item.plan_key === 'pro').length,
    };

    const acquisition = new Map<string, number>();
    for (const event of events) {
      if (event.event_name !== 'session_started') continue;
      const source = typeof event.metadata?.utm_source === 'string' ? event.metadata.utm_source : 'Acesso direto / origem não informada';
      acquisition.set(source, (acquisition.get(source) || 0) + 1);
    }

    return res.status(200).json({
      ok: true,
      source: 'supabase_server',
      period: { type: periodInput, referenceDate, start: range.start, end: range.end },
      businessLimitPortfolio,
      summary: {
        registeredUsers: users.length,
        activeUsers: activeUserIds.size,
        dau,
        wau,
        mau,
        sessions: sessionIds.size,
        newAccounts: accounts.filter((account) => inside(account.created_at, range.startAt, range.endAt)).length,
        activeSubscriptions: activeSubscriptions.length,
        pendingSubscriptions: pendingSubscriptions.length,
        overdueSubscriptions: overdueSubscriptions.length,
        canceledSubscriptions: canceledSubscriptions.length,
        mrr,
        arrProjected: mrr * 12,
        conversionRate,
        payingUsers: paidUserIds.size,
        voiceCommands: countEvent('voice_command_used'),
        financialRecordsCreated: countEvent('financial_record_created'),
        calculatorUses: countEvent('calculator_used'),
        demoVideoPlays: countEvent('demo_video_played'),
        paywallViews: countEvent('trial_paywall_viewed'),
        receivedPayments: paidPayments.length,
        receivedGross,
        receivedNet,
        trialRadarCount: trialRadar.length,
        churnRiskCount: churnRisk.length,
        plans: planCounts,
      },
      trialRadar,
      churnRisk,
      acquisition: Array.from(acquisition.entries()).map(([source, sessions]) => ({ source, sessions })),
      completeness: {
        complete: eventsResult.complete && accountsResult.complete && subscriptionsResult.complete &&
          paymentsResult.complete && usersResult.complete && consentsResult.complete &&
          adminMembershipsResult.complete && allActivityResult.complete,
        truncatedSources: [
          ...(!eventsResult.complete ? ['eventos do período'] : []),
          ...(!accountsResult.complete ? ['contas'] : []),
          ...(!subscriptionsResult.complete ? ['assinaturas'] : []),
          ...(!paymentsResult.complete ? ['pagamentos'] : []),
          ...(!usersResult.complete ? ['usuários'] : []),
          ...(!consentsResult.complete ? ['consentimentos'] : []),
          ...(!adminMembershipsResult.complete ? ['equipe administrativa'] : []),
          ...(!allActivityResult.complete ? ['histórico de atividade'] : []),
        ],
        eventRows: events.length,
      },
      historyNote: 'Eventos de utilização são contabilizados a partir da ativação da telemetria com consentimento. Não existe reconstrução de histórico anterior.',
    });
  } catch (error) {
    console.error('Falha ao gerar relatório de uso SaaS:', error instanceof Error ? error.message : 'erro desconhecido');
    return res.status(503).json({ ok: false, error: 'Não foi possível consultar os indicadores de uso no servidor.' });
  }
}
