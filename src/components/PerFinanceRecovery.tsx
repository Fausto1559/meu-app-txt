import React, { useEffect, useMemo, useState } from 'react';
import type { FinancialRecord, TransactionType } from '../types/finance';
import { supabase, supabaseConfigurationReady } from '../supabaseClient';
import { formatBRL, formatShortDateBR } from '../utils/financeUtils';
import { buildPerAnalysis, calculateBreakEven } from '../utils/perAnalysis';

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

function parseOptionalAmount(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.round(parsed * 100) / 100;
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
  const [settingsLoadState, setSettingsLoadState] = useState<'loading' | 'ready'>('loading');
  const [settingsSyncState, setSettingsSyncState] = useState<'local' | 'saving' | 'saved' | 'error'>('local');
  const [settingsReadyUserId, setSettingsReadyUserId] = useState<string | null>(null);
  const [remoteSettingsAvailable, setRemoteSettingsAvailable] = useState(false);
  const [settingsRetryCounter, setSettingsRetryCounter] = useState(0);
  const [settingsDirty, setSettingsDirty] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const preserveLocalChanges = Boolean(
      userId &&
      settingsDirty &&
      settingsReadyUserId === userId &&
      settingsRetryCounter > 0
    );
    setSettingsLoadState(userId && supabaseConfigurationReady ? 'loading' : 'ready');

    if (preserveLocalChanges) {
      setRemoteSettingsAvailable(true);
      setSettingsReadyUserId(userId);
      setSettingsLoadState('ready');
      return () => { cancelled = true; };
    }

    setSettingsReadyUserId(null);
    setRemoteSettingsAvailable(false);
    setSettingsDirty(false);
    setSettings(readSettings(storageKey));

    if (!userId) {
      setSettingsSyncState('local');
      return () => { cancelled = true; };
    }

    if (!supabaseConfigurationReady) {
      setSettingsSyncState('local');
      setSettingsReadyUserId(userId);
      return () => { cancelled = true; };
    }

    const loadRemoteSettings = async () => {
      try {
        const { data, error } = await supabase
          .from('per_user_settings')
          .select('fixed_monthly_costs, contribution_per_sale')
          .eq('user_id', userId)
          .maybeSingle();

        if (cancelled) return;
        if (error) {
          setSettingsSyncState('error');
          setRemoteSettingsAvailable(false);
        } else {
          if (data) {
            const remoteSettings = {
              fixedMonthlyCosts:
                typeof data.fixed_monthly_costs === 'number' || typeof data.fixed_monthly_costs === 'string'
                  ? String(data.fixed_monthly_costs)
                  : '',
              contributionPerSale:
                typeof data.contribution_per_sale === 'number' || typeof data.contribution_per_sale === 'string'
                  ? String(data.contribution_per_sale)
                  : '',
            };
            setSettings(remoteSettings);
            setSettingsDirty(false);
            try {
              window.localStorage.setItem(storageKey, JSON.stringify(remoteSettings));
            } catch {
              // Remote settings remain authoritative for this session.
            }
          }
          setRemoteSettingsAvailable(true);
          setSettingsSyncState(data ? 'saved' : 'local');
        }
      } catch {
        if (!cancelled) {
          setRemoteSettingsAvailable(false);
          setSettingsSyncState('error');
        }
      } finally {
        if (!cancelled) {
          setSettingsReadyUserId(userId);
          setSettingsLoadState('ready');
        }
      }
    };

    void loadRemoteSettings();
    return () => { cancelled = true; };
  }, [storageKey, userId, settingsRetryCounter]);

  useEffect(() => {
    if (settingsLoadState !== 'ready') return;

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch {
      // Local storage is a cache; the cloud copy remains the source for signed-in users.
    }

    if (!userId || !supabaseConfigurationReady || settingsReadyUserId !== userId || !remoteSettingsAvailable) {
      if (!userId || !supabaseConfigurationReady) setSettingsSyncState('local');
      return;
    }

    const fixedMonthlyCostsValue = parseOptionalAmount(settings.fixedMonthlyCosts);
    const contributionPerSaleValue = parseOptionalAmount(settings.contributionPerSale);
    if (fixedMonthlyCostsValue === undefined || contributionPerSaleValue === undefined) {
      setSettingsSyncState('error');
      return;
    }

    setSettingsSyncState('saving');
    const timer = window.setTimeout(() => {
      void Promise.resolve(
        supabase
          .from('per_user_settings')
          .upsert({
            user_id: userId,
            fixed_monthly_costs: fixedMonthlyCostsValue,
            contribution_per_sale: contributionPerSaleValue,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'user_id' })
      )
        .then(({ error }) => {
          setSettingsSyncState(error ? 'error' : 'saved');
          if (!error) setSettingsDirty(false);
        })
        .catch(() => setSettingsSyncState('error'));
    }, 350);

    return () => window.clearTimeout(timer);
  }, [
    settings,
    settingsLoadState,
    settingsReadyUserId,
    remoteSettingsAvailable,
    settingsRetryCounter,
    storageKey,
    userId,
  ]);

  const analysis = useMemo(
    () => buildPerAnalysis(records, referenceDate),
    [records, referenceDate],
  );
  const fixedMonthlyCosts = parsePositiveNumber(settings.fixedMonthlyCosts);
  const contributionPerSale = parsePositiveNumber(settings.contributionPerSale);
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
                value={settings.fixedMonthlyCosts}
                disabled={settingsLoadState === 'loading'}
                onChange={(event) => {
                  setSettingsDirty(true);
                  setSettings((current) => ({ ...current, fixedMonthlyCosts: event.target.value }));
                }}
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
                value={settings.contributionPerSale}
                disabled={settingsLoadState === 'loading'}
                onChange={(event) => {
                  setSettingsDirty(true);
                  setSettings((current) => ({ ...current, contributionPerSale: event.target.value }));
                }}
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
          <p className="mt-2 text-[10px] leading-relaxed text-slate-400" role="status" aria-live="polite">
            {settingsLoadState === 'loading'
              ? 'Carregando suas premissas salvas na conta…'
              : parseOptionalAmount(settings.fixedMonthlyCosts) === undefined ||
                parseOptionalAmount(settings.contributionPerSale) === undefined
                ? 'Informe valores numéricos iguais ou maiores que zero para sincronizar.'
                : settingsSyncState === 'saving'
              ? 'Sincronizando suas premissas com a conta…'
              : settingsSyncState === 'saved'
                ? 'Premissas salvas na sua conta e disponíveis nos dispositivos conectados.'
                : settingsSyncState === 'error'
                  ? 'Não foi possível confirmar a sincronização. Os valores locais foram preservados; tente novamente quando a conexão estiver disponível.'
                  : 'Premissas salvas neste navegador. A sincronização entre dispositivos exige uma conta conectada e configuração disponível.'}
            {' '}A média do valor da venda usa vendas confirmadas e reais do mês.
          </p>
          {settingsSyncState === 'error' && userId && (
            <button
              type="button"
              onClick={() => setSettingsRetryCounter((value) => value + 1)}
              className="mt-2 text-[11px] font-bold text-sky-300 underline underline-offset-2"
            >
              Tentar sincronizar novamente
            </button>
          )}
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
