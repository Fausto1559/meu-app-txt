import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import type { ReportPeriod } from '../types/finance';
import { PERIOD_LABELS, formatBRL } from '../utils/financeUtils';
import { apiFetch } from '../utils/apiTransport';

type PlanKey = 'essencial' | 'profissional' | 'pro';

interface CommercialSubscriptionRow {
  id: string;
  customerName: string | null;
  customerEmail: string;
  planKey: PlanKey | 'outro';
  planName: string;
  status: string;
  value: number;
  billingType: string | null;
  createdAt: string | null;
  providerSubscriptionId: string | null;
  latestPayment: {
    status: string;
    value: number;
    paymentDate: string | null;
    dueDate: string | null;
    billingType: string | null;
  } | null;
}

interface CommercialReport {
  ok: true;
  period: {
    type: ReportPeriod;
    referenceDate: string;
    start: string;
    end: string;
  };
  summary: {
    registeredClients: number;
    newAccounts: number;
    newSubscriptions: number;
    newSubscriptionValue: number;
    plans: Record<PlanKey, number>;
    reservations: number;
    canceledCheckoutAttempts: number;
    activeSubscriptions: number;
    pendingSubscriptions: number;
    overdueSubscriptions: number;
    canceledSubscriptions: number;
    mrr: number;
    paymentsReceivedCount: number;
    paymentsReceivedGross: number;
    paymentsReceivedNet: number;
    accountStatusCounts: {
      trial: number;
      active: number;
      expired: number;
      past_due: number;
      suspended: number;
    };
  };
  subscriptions: CommercialSubscriptionRow[];
  completeness: {
    complete: boolean;
    truncatedSources: string[];
    counts: Record<string, number>;
  };
}

interface AdminAuditLog {
  id: string;
  admin_user_id: string | null;
  action: string;
  resource: string;
  resource_id: string | null;
  result: 'success' | 'denied' | 'error';
  request_id: string | null;
  created_at: string;
}

interface AdminAuditPage {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

interface AdministrativeReportsCenterProps {
  todayISO: string;
  financeReports: React.ReactNode;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';

  // Datas de relatório (YYYY-MM-DD) representam dias civis, não instantes UTC.
  // Formatar como Date em America/Sao_Paulo deslocava o rótulo para o dia anterior.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    return dateOnly[3] + '/' + dateOnly[2] + '/' + dateOnly[1];
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function formatAuditDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'medium',
  });
}

function auditResultLabel(result: AdminAuditLog['result']): string {
  const labels: Record<AdminAuditLog['result'], string> = {
    success: 'Sucesso',
    denied: 'Negado',
    error: 'Erro',
  };
  return labels[result] || result;
}

function subscriptionStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    active: 'Ativa',
    pending: 'Pendente',
    overdue: 'Em atraso',
    canceled: 'Cancelada',
    expired: 'Expirada',
    suspended: 'Suspensa',
  };
  return labels[status] || status || 'Não informado';
}

function paymentStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Sem cobrança registrada';
  const labels: Record<string, string> = {
    confirmed: 'Confirmado',
    received: 'Recebido',
    pending: 'Pendente',
    overdue: 'Em atraso',
    canceled: 'Cancelado',
    refunded: 'Estornado',
    partially_refunded: 'Parcialmente estornado',
    chargeback: 'Contestação',
    failed: 'Falhou',
  };
  return labels[status] || status;
}

function downloadCsv(report: CommercialReport) {
  const rows: string[][] = [
    ['Data da contratação', 'Cliente', 'E-mail', 'Plano', 'Valor recorrente', 'Situação da assinatura', 'Último pagamento', 'Data do pagamento', 'Valor do pagamento'],
    ...report.subscriptions.map((item) => [
      formatDate(item.createdAt),
      item.customerName || '',
      item.customerEmail,
      item.planName,
      Number(item.value).toFixed(2).replace('.', ','),
      subscriptionStatusLabel(item.status),
      paymentStatusLabel(item.latestPayment?.status),
      formatDate(item.latestPayment?.paymentDate),
      item.latestPayment ? Number(item.latestPayment.value).toFixed(2).replace('.', ',') : '',
    ]),
  ];
  const csv = '\uFEFF' + rows.map((row) =>
    row.map((cell) => '"' + String(cell).replace(/"/g, '""') + '"').join(';')
  ).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'relatorio-comercial-saas-' + report.period.start + '-a-' + report.period.end + '.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const AdministrativeReportsCenter: React.FC<AdministrativeReportsCenterProps> = ({
  todayISO,
  financeReports,
}) => {
  const [activeSection, setActiveSection] = useState<'financeiro' | 'comercial' | 'auditoria'>('comercial');
  const [period, setPeriod] = useState<ReportPeriod>('mensal');
  const [referenceDate, setReferenceDate] = useState(todayISO);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [report, setReport] = useState<CommercialReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [auditPage, setAuditPage] = useState<AdminAuditPage>({
    limit: 50,
    offset: 0,
    total: 0,
    hasMore: false,
  });
  const [auditOffset, setAuditOffset] = useState(0);
  const [auditRefreshCounter, setAuditRefreshCounter] = useState(0);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !data.session?.access_token) {
          throw new Error('Sessão administrativa ausente ou expirada. Entre novamente.');
        }

        const params = new URLSearchParams({
          period,
          referenceDate,
        });
        const response = await apiFetch('/api/admin/saas-reports?' + params.toString(), {
          method: 'GET',
          headers: { Authorization: 'Bearer ' + data.session.access_token },
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.ok !== true) {
          throw new Error(payload?.error || 'Não foi possível carregar o relatório comercial.');
        }

        if (!cancelled) setReport(payload as CommercialReport);
      } catch (loadError) {
        if (!cancelled) {
          setReport(null);
          setError(loadError instanceof Error ? loadError.message : 'Falha inesperada ao consultar o relatório.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [period, referenceDate, refreshCounter]);

  useEffect(() => {
    if (activeSection !== 'auditoria') return;

    let cancelled = false;
    const loadAuditLogs = async () => {
      setAuditLoading(true);
      setAuditError(null);
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !data.session?.access_token) {
          throw new Error('Sessão administrativa ausente ou expirada. Entre novamente.');
        }

        const params = new URLSearchParams({
          limit: '50',
          offset: String(auditOffset),
        });
        const response = await apiFetch('/api/admin/audit-logs?' + params.toString(), {
          method: 'GET',
          headers: { Authorization: 'Bearer ' + data.session.access_token },
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.ok !== true ||
          !Array.isArray(payload?.logs) || !payload?.page) {
          throw new Error(payload?.error || 'Não foi possível carregar a auditoria administrativa.');
        }

        if (!cancelled) {
          setAuditLogs(payload.logs as AdminAuditLog[]);
          setAuditPage(payload.page as AdminAuditPage);
        }
      } catch (loadError) {
        if (!cancelled) {
          setAuditLogs([]);
          setAuditError(
            loadError instanceof Error
              ? loadError.message
              : 'Falha inesperada ao consultar a auditoria administrativa.',
          );
        }
      } finally {
        if (!cancelled) setAuditLoading(false);
      }
    };

    void loadAuditLogs();
    return () => {
      cancelled = true;
    };
  }, [activeSection, auditOffset, auditRefreshCounter]);

  const planRows = useMemo(() => {
    if (!report) return [];
    return [
      { key: 'essencial', label: 'Essencial', count: report.summary.plans.essencial, monthlyValue: 19.9 },
      { key: 'profissional', label: 'Intermediário', count: report.summary.plans.profissional, monthlyValue: 29.9 },
      { key: 'pro', label: 'Pro', count: report.summary.plans.pro, monthlyValue: 39.9 },
    ];
  }, [report]);

  const summary = report?.summary;

  return (
    <main className="space-y-5">
      <section className="rounded-xl border border-amber-500/30 bg-[#111a2e] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-300">
              <ShieldCheck className="h-4 w-4" />
              Central administrativa · acesso restrito
            </div>
            <h1 className="mt-1 text-xl font-extrabold text-white">Central Administrativa de Relatórios SaaS</h1>
            <p className="mt-1 text-xs text-slate-400">
              Relatórios financeiros do Copiloto e desempenho comercial dos planos contratados.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setActiveSection('financeiro')}
              aria-pressed={activeSection === 'financeiro'}
              className={'rounded-lg px-3 py-2 text-xs font-bold ' + (
                activeSection === 'financeiro'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-[#2b3b59] bg-[#0b1120] text-slate-200'
              )}
            >
              Relatórios financeiros
            </button>
            <button
              type="button"
              onClick={() => {
                setAuditOffset(0);
                setActiveSection('auditoria');
              }}
              aria-pressed={activeSection === 'auditoria'}
              className={'rounded-lg px-3 py-2 text-xs font-bold ' + (
                activeSection === 'auditoria'
                  ? 'bg-sky-400 text-slate-950'
                  : 'border border-[#2b3b59] bg-[#0b1120] text-slate-200'
              )}
            >
              Auditoria administrativa
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('comercial')}
              aria-pressed={activeSection === 'comercial'}
              className={'rounded-lg px-3 py-2 text-xs font-bold ' + (
                activeSection === 'comercial'
                  ? 'bg-amber-500 text-slate-950'
                  : 'border border-[#2b3b59] bg-[#0b1120] text-slate-200'
              )}
            >
              Comercial · planos contratados
            </button>
          </div>
        </div>
      </section>

      {activeSection === 'financeiro' ? (
        <section className="space-y-3">
          <p className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-4 py-3 text-xs text-sky-100">
            Estes relatórios usam os lançamentos financeiros da conta administrativa conectada. Os dados financeiros privados de outras empresas não são reunidos nem expostos neste painel.
          </p>
          {financeReports}
        </section>
      ) : activeSection === 'auditoria' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4">
            <div>
              <h2 className="text-sm font-extrabold text-white">Trilha de auditoria administrativa</h2>
              <p className="mt-1 text-xs text-slate-400">
                Eventos gravados no Supabase, com data, responsável, ação, recurso e resultado. Esta tela é somente leitura.
              </p>
              <p className="mt-1 text-xs text-slate-300" aria-live="polite">
                {auditPage.total.toLocaleString('pt-BR')} eventos registrados
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAuditRefreshCounter((value) => value + 1)}
              disabled={auditLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-[#2b3b59] bg-[#17233d] px-3 py-2 text-xs font-bold text-slate-200 disabled:opacity-60"
            >
              <RefreshCw className={'h-4 w-4 ' + (auditLoading ? 'animate-spin' : '')} />
              Atualizar auditoria
            </button>
          </div>

          {auditLoading && (
            <p role="status" className="rounded-lg border border-[#263653] bg-[#0b1120] p-4 text-sm text-slate-300">
              Consultando registros de auditoria…
            </p>
          )}
          {auditError && (
            <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
              {auditError}
            </p>
          )}
          {!auditLoading && !auditError && auditLogs.length === 0 && (
            <p className="rounded-lg border border-[#263653] bg-[#0b1120] p-4 text-sm text-slate-400">
              Nenhum evento de auditoria encontrado.
            </p>
          )}

          {auditLogs.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-[#263653]">
              <table className="w-full min-w-[980px] text-left text-xs">
                <thead className="bg-[#111a2e] text-slate-400">
                  <tr>
                    <th className="px-3 py-3">Data e hora (Brasília)</th>
                    <th className="px-3 py-3">Responsável (UUID)</th>
                    <th className="px-3 py-3">Ação</th>
                    <th className="px-3 py-3">Recurso</th>
                    <th className="px-3 py-3">Resultado</th>
                    <th className="px-3 py-3">Request ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#263653] bg-[#0b1120]">
                  {auditLogs.map((item) => (
                    <tr key={item.id}>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-300">{formatAuditDate(item.created_at)}</td>
                      <td className="px-3 py-3 font-mono text-[11px] text-slate-300" title={item.admin_user_id || 'Evento do sistema'}>
                        {item.admin_user_id ? item.admin_user_id.slice(0, 8) + '…' : 'Sistema'}
                      </td>
                      <td className="px-3 py-3 font-semibold text-white">{item.action}</td>
                      <td className="px-3 py-3 text-slate-300">
                        <div>{item.resource}</div>
                        {item.resource_id && <div className="mt-1 font-mono text-[10px] text-slate-500">{item.resource_id}</div>}
                      </td>
                      <td className="px-3 py-3">
                        <span className={
                          item.result === 'success'
                            ? 'rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-emerald-300'
                            : item.result === 'denied'
                              ? 'rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-amber-200'
                              : 'rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-rose-200'
                        }>
                          {auditResultLabel(item.result)}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono text-[10px] text-slate-500" title={item.request_id || undefined}>
                        {item.request_id ? item.request_id.slice(0, 28) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#263653] bg-[#111a2e] p-3">
            <span className="text-xs text-slate-400">
              {auditPage.total === 0
                ? 'Nenhum registro'
                : 'Exibindo ' + (auditPage.offset + 1).toLocaleString('pt-BR') + '–' +
                  (auditPage.offset + auditLogs.length).toLocaleString('pt-BR') +
                  ' de ' + auditPage.total.toLocaleString('pt-BR')}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAuditOffset((value) => Math.max(0, value - auditPage.limit))}
                disabled={auditLoading || auditOffset === 0}
                className="rounded-lg border border-[#2b3b59] px-3 py-2 text-xs font-bold text-slate-200 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                onClick={() => setAuditOffset((value) => value + auditPage.limit)}
                disabled={auditLoading || !auditPage.hasMore}
                className="rounded-lg border border-[#2b3b59] px-3 py-2 text-xs font-bold text-slate-200 disabled:opacity-40"
              >
                Próxima
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-300">Período do relatório comercial</div>
              <div className="flex flex-wrap gap-1 rounded-lg border border-[#263653] bg-[#0b1120] p-1">
                {(['diario', 'semanal', 'mensal'] as ReportPeriod[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setPeriod(value)}
                    aria-pressed={period === value}
                    className={'rounded-md px-3 py-2 text-xs font-bold ' + (
                      period === value
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:bg-[#17233d]'
                    )}
                  >
                    {PERIOD_LABELS[value]}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs text-slate-400">
                Data de referência
                <input
                  type="date"
                  aria-label="Data de referência comercial"
                  value={referenceDate}
                  onChange={(event) => setReferenceDate(event.target.value)}
                  className="rounded-lg border border-[#263653] bg-[#0b1120] px-3 py-2 text-xs text-white"
                />
              </label>
              <button
                type="button"
                onClick={() => setRefreshCounter((value) => value + 1)}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg border border-[#2b3b59] bg-[#17233d] px-3 py-2 text-xs font-bold text-slate-200 disabled:opacity-60"
              >
                <RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')} />
                Atualizar
              </button>
            </div>
          </div>

          {report && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                Período consultado: <strong className="text-slate-200">{formatDate(report.period.start)} a {formatDate(report.period.end)}</strong>
              </span>
              <button
                type="button"
                onClick={() => downloadCsv(report)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#293d66] bg-[#17233d] px-3 py-2 font-semibold text-slate-200 hover:bg-[#1e2e4f]"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                Exportar contratações (CSV)
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {loading && (
            <p role="status" className="rounded-lg border border-[#263653] bg-[#0b1120] p-4 text-sm text-slate-300">
              Consultando assinaturas e pagamentos confirmados no banco…
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
              {error}
            </p>
          )}
          {report && summary && (
            <>
              {!report.completeness.complete && (
                <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Resultado parcial: o limite de consulta foi atingido em {report.completeness.truncatedSources.join(', ')}. Os totais não devem ser tratados como completos.
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <article className="rounded-xl border border-[#263653] bg-[#111a2e] p-4">
                  <div className="flex items-center gap-2 text-xs text-slate-400"><Users className="h-4 w-4" /> Novas contratações</div>
                  <div className="mt-2 text-2xl font-extrabold text-white tabular-nums">{summary.newSubscriptions}</div>
                  <div className="mt-1 text-[11px] text-slate-400">{summary.newAccounts} novas contas no período</div>
                </article>
                <article className="rounded-xl border border-[#263653] bg-[#111a2e] p-4">
                  <div className="flex items-center gap-2 text-xs text-slate-400"><TrendingUp className="h-4 w-4" /> Valor contratado</div>
                  <div className="mt-2 text-2xl font-extrabold text-white tabular-nums">{formatBRL(summary.newSubscriptionValue)}</div>
                  <div className="mt-1 text-[11px] text-slate-400">Soma mensal das novas assinaturas</div>
                </article>
                <article className="rounded-xl border border-[#263653] bg-[#111a2e] p-4">
                  <div className="flex items-center gap-2 text-xs text-slate-400"><ShieldCheck className="h-4 w-4" /> Assinaturas ativas</div>
                  <div className="mt-2 text-2xl font-extrabold text-white tabular-nums">{summary.activeSubscriptions}</div>
                  <div className="mt-1 text-[11px] text-slate-400">MRR atual: {formatBRL(summary.mrr)}</div>
                </article>
                <article className="rounded-xl border border-[#263653] bg-[#111a2e] p-4">
                  <div className="flex items-center gap-2 text-xs text-slate-400"><Wallet className="h-4 w-4" /> Recebido no período</div>
                  <div className="mt-2 text-2xl font-extrabold text-white tabular-nums">{formatBRL(summary.paymentsReceivedGross)}</div>
                  <div className="mt-1 text-[11px] text-slate-400">{summary.paymentsReceivedCount} pagamentos confirmados/recebidos</div>
                </article>
                <article className="rounded-xl border border-[#263653] bg-[#111a2e] p-4">
                  <div className="text-xs text-slate-400">Pendentes / atrasadas</div>
                  <div className="mt-2 text-2xl font-extrabold text-white tabular-nums">{summary.pendingSubscriptions + summary.overdueSubscriptions}</div>
                  <div className="mt-1 text-[11px] text-slate-400">{summary.pendingSubscriptions} pendentes · {summary.overdueSubscriptions} em atraso</div>
                </article>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <section className="rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4 space-y-3">
                  <h2 className="text-sm font-bold text-white">Contratações por plano no período</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="text-slate-400">
                        <tr><th className="py-2">Plano</th><th className="py-2 text-right">Contratações</th><th className="py-2 text-right">Preço mensal</th></tr>
                      </thead>
                      <tbody className="divide-y divide-[#263653]">
                        {planRows.map((item) => (
                          <tr key={item.key}>
                            <td className="py-2.5 font-semibold text-slate-200">{item.label}</td>
                            <td className="py-2.5 text-right text-white tabular-nums">{item.count}</td>
                            <td className="py-2.5 text-right text-slate-300">{formatBRL(item.monthlyValue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
                <section className="rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4 space-y-3">
                  <h2 className="text-sm font-bold text-white">Situação atual das contas</h2>
                  <p className="text-[11px] text-slate-400">
                    Contas vinculadas a usuários com acesso administrativo ativo não entram nas métricas de clientes.
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-[#0b1120] p-3"><div className="text-slate-400">Clientes cadastrados</div><strong className="mt-1 block text-lg text-white">{summary.registeredClients}</strong></div>
                    <div className="rounded-lg bg-[#0b1120] p-3"><div className="text-slate-400">Em teste gratuito</div><strong className="mt-1 block text-lg text-white">{summary.accountStatusCounts.trial}</strong></div>
                    <div className="rounded-lg bg-[#0b1120] p-3"><div className="text-slate-400">Acesso ativo</div><strong className="mt-1 block text-lg text-white">{summary.accountStatusCounts.active}</strong></div>
                    <div className="rounded-lg bg-[#0b1120] p-3"><div className="text-slate-400">Expiradas</div><strong className="mt-1 block text-lg text-white">{summary.accountStatusCounts.expired}</strong></div>
                    <div className="rounded-lg bg-[#0b1120] p-3"><div className="text-slate-400">Reservas de checkout abertas</div><strong className="mt-1 block text-lg text-white">{summary.reservations}</strong></div>
                    <div className="rounded-lg bg-[#0b1120] p-3"><div className="text-slate-400">Canceladas / suspensas no Asaas</div><strong className="mt-1 block text-lg text-white">{summary.canceledSubscriptions}</strong></div>
                    <div className="rounded-lg bg-[#0b1120] p-3"><div className="text-slate-400">Tentativas de checkout canceladas</div><strong className="mt-1 block text-lg text-white">{summary.canceledCheckoutAttempts}</strong></div>
                  </div>
                </section>
              </div>

              <section className="rounded-xl border border-[#1e2d4a] bg-[#111a2e] p-4 space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-white">Contratações registradas no período</h2>
                  <p className="mt-1 text-xs text-slate-400">Fonte: assinaturas gravadas no Supabase. Uma contratação só é contabilizada quando existe ID real de assinatura no Asaas, inclusive quando vinculada à conta administrativa. A equipe fica fora da contagem de clientes; reservas abertas e tentativas canceladas ficam separadas.</p>
                </div>
                {report.subscriptions.length === 0 ? (
                  <p className="rounded-lg bg-[#0b1120] p-4 text-sm text-slate-400">Nenhuma contratação registrada neste período.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-xs">
                      <thead className="border-b border-[#263653] text-slate-400">
                        <tr>
                          <th className="px-2 py-3">Data</th>
                          <th className="px-2 py-3">Cliente</th>
                          <th className="px-2 py-3">Plano</th>
                          <th className="px-2 py-3 text-right">Valor/mês</th>
                          <th className="px-2 py-3">Assinatura</th>
                          <th className="px-2 py-3">Pagamento mais recente</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#263653]">
                        {report.subscriptions.map((item) => (
                          <tr key={item.id}>
                            <td className="px-2 py-3 text-slate-300">{formatDate(item.createdAt)}</td>
                            <td className="px-2 py-3">
                              <div className="font-semibold text-slate-200">{item.customerName || item.customerEmail}</div>
                              {item.customerName && <div className="text-[11px] text-slate-400">{item.customerEmail}</div>}
                            </td>
                            <td className="px-2 py-3 text-slate-200">{item.planName}</td>
                            <td className="px-2 py-3 text-right text-slate-200">{formatBRL(item.value)}</td>
                            <td className="px-2 py-3 text-slate-200">{subscriptionStatusLabel(item.status)}</td>
                            <td className="px-2 py-3 text-slate-300">
                              {paymentStatusLabel(item.latestPayment?.status)}
                              <div className="text-[11px] text-slate-500">{formatDate(item.latestPayment?.paymentDate)}</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </section>
      )}
    </main>
  );
};

export default AdministrativeReportsCenter;
