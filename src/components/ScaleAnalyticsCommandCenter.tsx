import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calculator,
  DollarSign,
  Mic,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
  Video,
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import type { ReportPeriod } from '../types/finance';
import { formatBRL, PERIOD_LABELS } from '../utils/financeUtils';

interface UsageReport {
  ok: true;
  source: 'supabase_server';
  period: { type: ReportPeriod; referenceDate: string; start: string; end: string };
  summary: {
    registeredUsers: number;
    activeUsers: number;
    dau: number;
    wau: number;
    mau: number;
    sessions: number;
    newAccounts: number;
    activeSubscriptions: number;
    pendingSubscriptions: number;
    overdueSubscriptions: number;
    canceledSubscriptions: number;
    mrr: number;
    arrProjected: number;
    conversionRate: number;
    payingUsers: number;
    voiceCommands: number;
    financialRecordsCreated: number;
    calculatorUses: number;
    demoVideoPlays: number;
    paywallViews: number;
    receivedPayments: number;
    receivedGross: number;
    receivedNet: number;
    trialRadarCount: number;
    churnRiskCount: number;
    plans: { essencial: number; profissional: number; pro: number };
  };
  trialRadar: Array<{ userId: string; email: string; trialEndsAt: string; daysRemaining: number }>;
  churnRisk: Array<{ userId: string; email: string; lastActiveAt: string | null; accessStatus: string }>;
  acquisition: Array<{ source: string; sessions: number }>;
  completeness: { complete: boolean; truncatedSources: string[]; eventRows: number };
  historyNote: string;
  businessLimitPortfolio?: {
    year: number;
    optedInAccounts: number;
    incompleteProfiles: number;
    suppressed?: boolean;
    suppressedClassifications?: string[];
    incompleteProfilesSuppressed?: boolean;
    byClassification: Record<'autonomo' | 'nanoempreendedor' | 'mei' | 'me' | 'epp', {
      participants: number;
      actualAtOrAbove80: number;
      actualAtOrAbove100: number;
      projectedAtOrAbove80: number;
    }>;
  };
}

interface Props {
  todayISO: string;
  currentUserEmail?: string | null;
  currentActivePlan?: string | null;
  currentDayOfUsage?: number;
  currentRecordsCount?: number;
  onNotify?: (message: string) => void;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return 'Sem atividade registrada';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Sem atividade registrada' :
    date.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export const ScaleAnalyticsCommandCenter: React.FC<Props> = ({ todayISO }) => {
  const [period, setPeriod] = useState<ReportPeriod>('diario');
  const [referenceDate, setReferenceDate] = useState(todayISO);
  const [refreshKey, setRefreshKey] = useState(0);
  const [report, setReport] = useState<UsageReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session?.access_token) {
        throw new Error('Sessão administrativa ausente ou expirada.');
      }
      const params = new URLSearchParams({ period, referenceDate });
      const response = await fetch('/api/admin/saas-reports?view=usage&' + params.toString(), {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + data.session.access_token },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        throw new Error(payload?.error || 'Não foi possível carregar os indicadores reais.');
      }
      setReport(payload as UsageReport);
    } catch (err) {
      setReport(null);
      setError(err instanceof Error ? err.message : 'Falha inesperada ao consultar indicadores.');
    } finally {
      setLoading(false);
    }
  }, [period, referenceDate]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const summary = report?.summary;
  const cards = useMemo(() => {
    if (!summary) return [];
    return [
      { label: 'DAU · Diário', value: String(summary.dau), detail: 'Usuários únicos ativos hoje', icon: Users },
      { label: 'WAU · Semanal', value: String(summary.wau), detail: 'Usuários únicos ativos na semana', icon: Users },
      { label: 'MAU · Mensal', value: String(summary.mau), detail: 'Usuários únicos ativos no mês', icon: Users },
      { label: 'Ativos no filtro', value: String(summary.activeUsers), detail: `${summary.registeredUsers} contas cadastradas`, icon: Activity },
      { label: 'Sessões', value: String(summary.sessions), detail: `${summary.newAccounts} novas contas no período`, icon: Activity },
      { label: 'MRR confirmado', value: formatBRL(summary.mrr), detail: `ARR projetado: ${formatBRL(summary.arrProjected)}`, icon: DollarSign },
      { label: 'Conversão', value: summary.conversionRate.toFixed(1) + '%', detail: `${summary.payingUsers} clientes com assinatura ativa`, icon: TrendingUp },
      { label: 'Comandos de voz', value: String(summary.voiceCommands), detail: 'Eventos registrados com consentimento', icon: Mic },
      { label: 'Lançamentos', value: String(summary.financialRecordsCreated), detail: 'Lançamentos criados no período', icon: Activity },
      { label: 'Calculadora', value: String(summary.calculatorUses), detail: 'Utilizações registradas', icon: Calculator },
      { label: 'Vídeo 15s', value: String(summary.demoVideoPlays), detail: 'Reproduções iniciadas', icon: Video },
    ];
  }, [summary]);

  return (
    <div className="space-y-6" data-testid="saas-usage-center">
      <section className="rounded-2xl border border-amber-500/40 bg-gradient-to-r from-[#0f172a] via-[#13203c] to-[#0f172a] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
              <ShieldCheck className="h-4 w-4" /> Central SaaS · dados reais
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-extrabold text-white">Relatórios de Uso e Escala</h1>
            <p className="mt-1 max-w-3xl text-xs text-slate-300">
              Indicadores provenientes das contas, assinaturas, pagamentos e eventos de utilização registrados no Supabase.
            </p>
          </div>
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-[#2b3b59] bg-[#17233d] px-3 py-2 text-xs font-bold text-slate-200 disabled:opacity-60">
            <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} /> Atualizar
          </button>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[#263653] pt-4">
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[#263653] bg-[#090e1a] p-1">
            {(['diario', 'semanal', 'mensal'] as ReportPeriod[]).map((value) => (
              <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}
                className={'rounded-md px-3 py-2 text-xs font-bold ' + (period === value ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-[#17233d]')}>
                {PERIOD_LABELS[value]}
              </button>
            ))}
          </div>
          <label className="grid gap-1 text-xs text-slate-400">
            Data de referência
            <input type="date" value={referenceDate} onChange={(event) => setReferenceDate(event.target.value)}
              className="rounded-lg border border-[#263653] bg-[#0b1120] px-3 py-2 text-xs text-white" />
          </label>
        </div>
      </section>

      {loading && <p role="status" className="rounded-lg border border-[#263653] bg-[#0b1120] p-4 text-sm text-slate-300">Consultando dados reais do Supabase…</p>}
      {error && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">{error}</p>}

      {report && summary && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>Período: <strong className="text-slate-200">{report.period.start} a {report.period.end}</strong></span>
            <span>Fonte: <strong className="text-emerald-300">Supabase · servidor</strong></span>
          </div>
          {!report.completeness.complete && (
            <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Consulta parcial: limite atingido em {report.completeness.truncatedSources.join(', ')}. Totais podem estar incompletos.
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((card) => {
              const Icon = card.icon;
              return (
                <article key={card.label} className="rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-400"><span>{card.label}</span><Icon className="h-4 w-4 text-amber-400" /></div>
                  <div className="text-2xl font-extrabold text-white tabular-nums">{card.value}</div>
                  <div className="text-[11px] text-slate-400">{card.detail}</div>
                </article>
              );
            })}
          </div>


          <section data-testid="business-limit-admin-portfolio" className="rounded-xl border border-sky-500/30 bg-[#111a2e] p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-sky-200">Termômetros de enquadramento da carteira · {report.businessLimitPortfolio?.year ?? referenceDate.slice(0, 4)}</h2>
                <p className="mt-1 text-[11px] text-slate-400">Somente contas que autorizaram indicadores agregados. Sem identificação ou faturamento individual.</p>
              </div>
              <span className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[10px] font-bold text-sky-200">{report.businessLimitPortfolio?.suppressed ? 'Base protegida' : report.businessLimitPortfolio?.optedInAccounts ? '5+ participantes' : '0 participantes'}</span>
            </div>
            {!report.businessLimitPortfolio || (!report.businessLimitPortfolio.optedInAccounts && !report.businessLimitPortfolio.suppressed) ? (
              <p className="rounded-lg border border-[#263653] bg-[#0b1120] p-3 text-xs text-slate-400">Nenhuma conta autorizou a participação até o momento. O indicador será preenchido conforme os usuários ativarem a autorização no P.E.R.</p>
            ) : report.businessLimitPortfolio.suppressed ? (
              <p className="rounded-lg border border-[#263653] bg-[#0b1120] p-3 text-xs text-slate-400">Os indicadores permanecem ocultos até existir uma base agregada de pelo menos 5 contas autorizadas. Nenhuma categoria ou faixa é exibida abaixo desse mínimo.</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
                {([
                  ['autonomo', 'Autônomos'],
                  ['nanoempreendedor', 'Nanoempreendedores'],
                  ['mei', 'MEIs'],
                  ['me', 'Microempresas · ME'],
                  ['epp', 'Empresas de Pequeno Porte · EPP'],
                ] as const).map(([key, label]) => {
                  const item = report.businessLimitPortfolio?.byClassification[key];
                  return (
                    <article key={key} className="rounded-lg border border-[#263653] bg-[#0b1120] p-3 space-y-2">
                      <h3 className="text-xs font-bold text-white">{label}</h3>
                      <p className="text-2xl font-extrabold tabular-nums text-sky-200">{item?.participants ?? 0}</p>
                      <p className="text-[10px] text-slate-400">contas participantes</p>
                      {report.businessLimitPortfolio?.suppressedClassifications?.includes(key) ? (
                        <p className="text-[10px] text-slate-500">Faixa protegida: menos de 5 contas nesta categoria.</p>
                      ) : key === 'autonomo' ? <p className="text-[10px] text-slate-500">Sem teto único por essa classificação.</p> : <>
                        <p className="text-[11px] text-amber-200">≥80% realizado: {item?.actualAtOrAbove80 ?? 0}</p>
                        <p className="text-[11px] text-rose-200">≥100% realizado: {item?.actualAtOrAbove100 ?? 0}</p>
                        <p className="text-[11px] text-sky-200">≥80% projetado: {item?.projectedAtOrAbove80 ?? 0}</p>
                      </>}
                    </article>
                  );
                })}
              </div>
            )}
            <p className="text-[10px] text-slate-500">Perfis incompletos com autorização: {report.businessLimitPortfolio?.incompleteProfilesSuppressed ? 'oculto (grupo menor que 5)' : report.businessLimitPortfolio?.incompleteProfiles ?? 0}. Faixas baseadas em dados informados pelo usuário; não representam fiscalização nem validação tributária.</p>
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <section className="rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">Assinaturas e recebimentos</h2>
              <div className="text-xs text-slate-300">Ativas: <strong className="text-emerald-300">{summary.activeSubscriptions}</strong></div>
              <div className="text-xs text-slate-300">Pendentes: <strong>{summary.pendingSubscriptions}</strong></div>
              <div className="text-xs text-slate-300">Em atraso: <strong className="text-rose-300">{summary.overdueSubscriptions}</strong></div>
              <div className="text-xs text-slate-300">Canceladas/expiradas: <strong>{summary.canceledSubscriptions}</strong></div>
              <div className="border-t border-[#263653] pt-3 text-xs text-slate-300">Recebido no período: <strong className="text-emerald-300">{formatBRL(summary.receivedGross)}</strong></div>
              <div className="text-xs text-slate-400">Líquido registrado: {formatBRL(summary.receivedNet)} · {summary.receivedPayments} pagamentos</div>
            </section>

            <section className="rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">Planos ativos</h2>
              <div className="flex justify-between text-xs text-slate-300"><span>Essencial · R$ 19,90</span><strong>{summary.plans.essencial}</strong></div>
              <div className="flex justify-between text-xs text-slate-300"><span>Intermediário · R$ 29,90</span><strong>{summary.plans.profissional}</strong></div>
              <div className="flex justify-between text-xs text-slate-300"><span>Pro · R$ 39,90</span><strong>{summary.plans.pro}</strong></div>
              <div className="border-t border-[#263653] pt-3 text-xs text-slate-400">Visualizações de paywall no período: {summary.paywallViews}</div>
            </section>

            <section className="rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">Origem de sessões</h2>
              {report.acquisition.length === 0 ? <p className="text-xs text-slate-400">Ainda não há origem UTM registrada com consentimento.</p> :
                report.acquisition.map((item) => <div key={item.source} className="flex justify-between gap-3 text-xs text-slate-300"><span className="truncate">{item.source}</span><strong>{item.sessions}</strong></div>)}
            </section>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-amber-500/30 bg-[#111a2e] p-4 space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-amber-300"><AlertTriangle className="h-4 w-4" /> Trial · próximos 7 dias ({summary.trialRadarCount})</h2>
              {report.trialRadar.length === 0 ? <p className="text-xs text-slate-400">Nenhuma conta em trial com vencimento nos próximos 7 dias.</p> :
                report.trialRadar.map((item) => <div key={item.userId} className="flex flex-wrap justify-between gap-2 border-t border-[#263653] pt-2 text-xs"><span className="text-slate-200">{item.email}</span><strong className="text-amber-300">{item.daysRemaining} dia(s)</strong></div>)}
            </section>
            <section className="rounded-xl border border-rose-500/30 bg-[#111a2e] p-4 space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-rose-300"><AlertTriangle className="h-4 w-4" /> Risco de inatividade ({summary.churnRiskCount})</h2>
              {report.churnRisk.length === 0 ? <p className="text-xs text-slate-400">Nenhuma conta ativa sem atividade recente identificada.</p> :
                report.churnRisk.map((item) => <div key={item.userId} className="flex flex-wrap justify-between gap-2 border-t border-[#263653] pt-2 text-xs"><span className="text-slate-200">{item.email}</span><span className="text-slate-400">{formatDate(item.lastActiveAt)}</span></div>)}
            </section>
          </div>
          <p className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs text-sky-100">{report.historyNote}</p>
        </>
      )}
    </div>
  );
};
