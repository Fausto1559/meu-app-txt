import React, { useEffect, useMemo, useState } from 'react';
import type { FinancialRecord, TransactionType } from '../types/finance';
import { formatBRL, formatShortDateBR } from '../utils/financeUtils';
import { buildPerAnalysis, calculateBreakEven } from '../utils/perAnalysis';
import { supabase } from '../supabaseClient';
import { BusinessLimitThermometer } from './BusinessLimitThermometer';

interface PerFinanceRecoveryProps {
  records: FinancialRecord[];
  referenceDate: string;
  userId: string | null;
  onNavigateToField: (field: TransactionType) => void;
}

interface PerSettings {
  fixedMonthlyCosts: string;
  contributionPerSale: string;
}

function readSettings(storageKey: string): PerSettings {
  const fallback = { fixedMonthlyCosts: '', contributionPerSale: '' };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PerSettings>;
    return {
      fixedMonthlyCosts: typeof parsed.fixedMonthlyCosts === 'string' ? parsed.fixedMonthlyCosts : '',
      contributionPerSale: typeof parsed.contributionPerSale === 'string' ? parsed.contributionPerSale : '',
    };
  } catch {
    return fallback;
  }
}

function parsePositiveNumber(value: string): number {
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function isOverdue(record: FinancialRecord, referenceDate: string): boolean {
  return record.status === 'atrasado' ||
    (record.status !== 'confirmado' && record.date < referenceDate);
}

export const PerFinanceRecovery: React.FC<PerFinanceRecoveryProps> = ({
  records,
  referenceDate,
  userId,
  onNavigateToField,
}) => {
  const storageKey = `copiloto_per_settings_v1:${userId || 'local'}`;
  const [settings, setSettings] = useState<PerSettings>(() => readSettings(storageKey));
  const [settingsReady, setSettingsReady] = useState(!userId);
  const [settingsLoadedForUserId, setSettingsLoadedForUserId] = useState<string | null>(null);
  const [settingsSyncError, setSettingsSyncError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const localSettings = readSettings(storageKey);
    setSettingsReady(false);
    setSettingsLoadedForUserId(null);
    if (!userId) {
      setSettings(localSettings);
      setSettingsLoadedForUserId(null);
      setSettingsReady(true);
      setSettingsSyncError(false);
      return () => { cancelled = true; };
    }

    const load = async () => {
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !data.session?.access_token || data.session.user.id !== userId) {
          throw new Error('Sessão indisponível para sincronizar o P.E.R.');
        }
        const response = await fetch('/api/billing/status?resource=finance-recovery', {
          method: 'GET',
          headers: { Authorization: 'Bearer ' + data.session.access_token },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.ok) throw new Error(payload.error || 'Falha ao carregar P.E.R.');

        const remote = payload.perSettings || {};
        const merged: PerSettings = {
          fixedMonthlyCosts: remote.fixedMonthlyCosts == null ? localSettings.fixedMonthlyCosts : String(remote.fixedMonthlyCosts),
          contributionPerSale: remote.contributionPerSale == null ? localSettings.contributionPerSale : String(remote.contributionPerSale),
        };
        if (cancelled) return;
        setSettings(merged);
        setSettingsSyncError(false);

        // Importa valores locais apenas quando ainda não há valores da conta.
        if (remote.fixedMonthlyCosts == null || remote.contributionPerSale == null) {
          const saveResponse = await fetch('/api/billing/status?resource=finance-recovery', {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + data.session.access_token,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              action: 'finance_save_per_settings',
              fixedMonthlyCosts: merged.fixedMonthlyCosts,
              contributionPerSale: merged.contributionPerSale,
            }),
          });
          const savePayload = await saveResponse.json().catch(() => ({}));
          if (!saveResponse.ok || !savePayload.ok) throw new Error(savePayload.error || 'Falha ao migrar parâmetros locais.');
        }
        if (cancelled) return;
        setSettingsLoadedForUserId(userId);
        setSettingsReady(true);
      } catch {
        if (cancelled) return;
        setSettings(localSettings);
        setSettingsSyncError(true);
        setSettingsLoadedForUserId(userId);
        setSettingsReady(true);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [storageKey, userId]);

  useEffect(() => {
    if (!settingsReady || settingsLoadedForUserId !== userId) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch {
      // Local fallback is best-effort; the account remains authoritative.
    }

    if (!userId || settingsSyncError) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      void (async () => {
        try {
          const { data, error: sessionError } = await supabase.auth.getSession();
          if (sessionError || !data.session?.access_token || data.session.user.id !== userId) throw new Error('Sessão indisponível.');
          const response = await fetch('/api/billing/status?resource=finance-recovery', {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + data.session.access_token,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              action: 'finance_save_per_settings',
              fixedMonthlyCosts: settings.fixedMonthlyCosts,
              contributionPerSale: settings.contributionPerSale,
            }),
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok || !payload.ok) throw new Error('Falha ao sincronizar P.E.R.');
          if (!cancelled) setSettingsSyncError(false);
        } catch {
          if (!cancelled) setSettingsSyncError(true);
        }
      })();
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [settings, settingsLoadedForUserId, settingsReady, settingsSyncError, storageKey, userId]);

  const activeSettings = settingsLoadedForUserId === userId ? settings : readSettings(storageKey);

  const analysis = useMemo(
    () => buildPerAnalysis(records, referenceDate),
    [records, referenceDate],
  );
  const fixedMonthlyCosts = parsePositiveNumber(activeSettings.fixedMonthlyCosts);
  const contributionPerSale = parsePositiveNumber(activeSettings.contributionPerSale);
  const breakEven = calculateBreakEven(
    fixedMonthlyCosts,
    contributionPerSale,
    analysis.averageSaleTicket,
    analysis.salesCount,
  );

  const urgentActions = [
    ...(analysis.overdueReceivables.length > 0
      ? [{
          key: 'receber',
          title: `Cobrar ${analysis.overdueReceivables.length} recebimento(s) vencido(s)`,
          detail: formatBRL(analysis.overdueReceivablesTotal),
          field: 'receber' as const,
        }]
      : []),
    ...(analysis.overduePayables.length > 0
      ? [{
          key: 'pagar',
          title: `Revisar ${analysis.overduePayables.length} conta(s) vencida(s)`,
          detail: formatBRL(analysis.overduePayablesTotal),
          field: 'pagar' as const,
        }]
      : []),
    ...(analysis.recurringExpenseGroups.length > 0
      ? [{
          key: 'despesas',
          title: 'Conferir despesas repetidas e possíveis ralos',
          detail: 'Compare necessidade, fornecedor e valor antes de cortar',
          field: 'pagar' as const,
        }]
      : []),
  ];

  return (
    <section
      data-testid="per-finance-recovery"
      aria-labelledby="per-finance-recovery-title"
      className="space-y-4 rounded-2xl border border-emerald-500/30 bg-[#101a2d] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-emerald-300">
            P.E.R. · Ponto de Equilíbrio e Recuperação
          </p>
          <h2 id="per-finance-recovery-title" className="mt-1 text-lg font-extrabold text-white">
            Seu dinheiro precisa trabalhar a favor do negócio
          </h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">
            Monitorar, Recuperar e Agir Agora. Lançamentos fictícios são excluídos automaticamente dos cálculos.
          </p>
        </div>
        <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200">
          Sem pontuação ou ranking
        </span>
      </div>

      <BusinessLimitThermometer records={records} userId={userId} referenceDate={referenceDate} />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-sky-300">1. MONITORAR</h3>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Visão do mês</span>
          </div>
          <div className="mt-3 space-y-3">
            <div>
              <p className="text-[11px] text-slate-400">Vendas líquidas confirmadas</p>
              <p className="mt-0.5 text-xl font-extrabold text-white">{formatBRL(analysis.salesNet)}</p>
              <p className="text-[11px] text-slate-500">{analysis.salesCount} venda(s) confirmada(s)</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Contas a pagar quitadas</p>
              <p className="mt-0.5 text-lg font-bold text-rose-200">{formatBRL(analysis.paidPayables)}</p>
            </div>
            <div className="border-t border-[#263653] pt-3">
              <p className="text-xs font-bold text-slate-200">Concentrações de despesas · últimos 90 dias</p>
              {analysis.topExpenseGroups.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">Ainda não há despesas reais registradas nesse período.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {analysis.topExpenseGroups.slice(0, 3).map((group) => (
                    <li key={group.name} className="flex items-start justify-between gap-2 text-xs">
                      <span className="min-w-0 text-slate-300">{group.name} <span className="text-slate-500">({group.count} lanç.)</span></span>
                      <strong className="shrink-0 text-slate-100">{formatBRL(group.total)}</strong>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                Repetição ou concentração é um sinal para conferir, não prova de desperdício.
              </p>
            </div>
          </div>
        </article>

        <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-amber-300">2. RECUPERAR</h3>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Dinheiro a receber</span>
          </div>
          <div className="mt-3">
            <p className="text-[11px] text-slate-400">Total em aberto</p>
            <p className="mt-0.5 text-xl font-extrabold text-white">{formatBRL(analysis.openReceivablesTotal)}</p>
            <p className="text-[11px] text-rose-300">
              Vencido: {formatBRL(analysis.overdueReceivablesTotal)}
            </p>
          </div>
          {analysis.openReceivables.length === 0 ? (
            <p className="mt-4 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-emerald-200">
              Nenhum recebimento em aberto foi encontrado nos lançamentos reais.
            </p>
          ) : (
            <ul className="mt-3 max-h-44 space-y-2 overflow-y-auto">
              {analysis.openReceivables.slice(0, 5).map((record) => (
                <li key={record.id} className="flex items-start justify-between gap-2 border-t border-[#263653] pt-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-white">{record.title || record.entityName || 'Recebimento'}</p>
                    <p className="text-[10px] text-slate-500">
                      {record.entityName || 'Cliente não informado'} · {formatShortDateBR(record.date)}
                      {isOverdue(record, referenceDate) ? ' · VENCIDO' : ''}
                    </p>
                  </div>
                  <strong className="shrink-0 text-xs text-amber-200">{formatBRL(record.grossAmount)}</strong>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => onNavigateToField('receber')}
            className="mt-3 w-full rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-500/20"
          >
            Abrir A Receber
          </button>
        </article>

        <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-rose-300">3. AGIR AGORA</h3>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Prioridades práticas</span>
          </div>
          {urgentActions.length === 0 ? (
            <p className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-emerald-200">
              Nenhuma urgência foi identificada nos lançamentos reais. Continue monitorando recebimentos e despesas.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {urgentActions.map((action) => (
                <li key={action.key} className="rounded-lg border border-[#263653] bg-[#111a2e] p-3">
                  <p className="text-xs font-bold text-white">{action.title}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{action.detail}</p>
                  <button
                    type="button"
                    onClick={() => onNavigateToField(action.field)}
                    className="mt-2 text-[11px] font-bold text-sky-300 underline underline-offset-2 hover:text-white"
                  >
                    Abrir lançamentos
                  </button>
                </li>
              ))}
            </ul>
          )}
          {analysis.overduePayables.length > 0 && (
            <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
              Revise vencimento, caixa disponível e prioridade de cada conta antes de pagar ou renegociar.
            </p>
          )}
        </article>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.1fr_1fr]">
        <section className="rounded-xl border border-[#263653] bg-[#0b1120] p-4" aria-labelledby="per-break-even-title">
          <div>
            <h3 id="per-break-even-title" className="text-sm font-extrabold text-emerald-300">Ponto de Equilíbrio</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Informe seus custos fixos do mês e quanto sobra, em média, de cada venda depois dos custos variáveis.
            </p>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-300">
              Custos fixos mensais (R$)
              <input
                aria-label="Custos fixos mensais"
                type="number"
                min="0"
                step="0.01"
                value={activeSettings.fixedMonthlyCosts}
                onChange={(event) => setSettings((current) => ({ ...current, fixedMonthlyCosts: event.target.value }))}
                className="mt-1.5 w-full rounded-lg border border-[#344663] bg-[#111a2e] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                placeholder="Ex.: 3500"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-300">
              Contribuição média por venda (R$)
              <input
                aria-label="Contribuição média por venda"
                type="number"
                min="0"
                step="0.01"
                value={activeSettings.contributionPerSale}
                onChange={(event) => setSettings((current) => ({ ...current, contributionPerSale: event.target.value }))}
                className="mt-1.5 w-full rounded-lg border border-[#344663] bg-[#111a2e] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400"
                placeholder="Ex.: 35"
              />
            </label>
          </div>
          {breakEven ? (
            <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3">
              <p className="text-xs text-slate-300">Para cobrir os custos fixos informados, a referência é:</p>
              <p className="mt-1 text-lg font-extrabold text-white">{breakEven.targetSales} venda(s)</p>
              {breakEven.targetRevenue !== null && (
                <p className="text-xs text-emerald-200">Faturamento estimado: {formatBRL(breakEven.targetRevenue)}</p>
              )}
              <p className="mt-1 text-xs text-slate-300">
                {breakEven.achieved
                  ? 'A quantidade de vendas confirmadas no mês já alcançou essa referência.'
                  : `Faltam ${breakEven.remainingSales} venda(s) confirmada(s) para alcançar essa referência.`}
              </p>
              {breakEven.targetRevenue === null && (
                <p className="mt-1 text-[10px] text-slate-500">O faturamento estimado aparecerá quando houver venda confirmada no mês.</p>
              )}
            </div>
          ) : (
            <p className="mt-3 rounded-lg border border-sky-500/20 bg-sky-500/5 p-3 text-xs text-sky-100">
              Preencha os dois valores para calcular o ponto de equilíbrio. Nenhum custo ou margem será presumido pelo sistema.
            </p>
          )}
          <div className="mt-2 text-[10px] leading-relaxed text-slate-500">
            <p>A média do valor da venda usa vendas confirmadas e reais do mês. Os parâmetros são vinculados à conta e sincronizados entre dispositivos.</p>
            {settingsSyncError && (
              <p role="status" className="mt-2 text-[10px] text-amber-200">Sincronização temporariamente indisponível. Os valores continuam preservados neste navegador; atualize a sessão para tentar sincronizar.</p>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[#263653] bg-[#0b1120] p-4" aria-labelledby="per-leaks-title">
          <h3 id="per-leaks-title" className="text-sm font-extrabold text-amber-200">Possíveis ralos para revisar</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Categorias com lançamentos repetidos nos últimos 90 dias. Confira contratos, frequência e necessidade antes de cancelar, cortar ou renegociar.
          </p>
          {analysis.recurringExpenseGroups.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">Ainda não há repetição suficiente para apontar categorias recorrentes.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {analysis.recurringExpenseGroups.slice(0, 4).map((group) => (
                <li key={group.name} className="flex items-start justify-between gap-2 border-t border-[#263653] pt-2">
                  <span className="text-xs text-slate-300">{group.name} · {group.count} lançamentos</span>
                  <strong className="text-xs text-amber-100">{formatBRL(group.total)}</strong>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => onNavigateToField('pagar')}
            className="mt-3 w-full rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-100 hover:bg-rose-500/20"
          >
            Revisar A Pagar
          </button>
        </section>
      </div>
    </section>
  );
};
