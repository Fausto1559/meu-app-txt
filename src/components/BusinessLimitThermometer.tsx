import React, { useEffect, useMemo, useState } from 'react';
import type { FinancialRecord } from '../types/finance';
import {
  BUSINESS_CLASSIFICATION_LABELS,
  calculateAnnualGrossRevenue,
  getBusinessLimit,
  getLimitBand,
  getLimitPercentage,
  projectAnnualGrossRevenue,
  type BusinessClassification,
} from '../utils/businessLimitMonitor';
import { supabase } from '../supabaseClient';
import { formatBRL } from '../utils/financeUtils';

interface Props { records: FinancialRecord[]; userId: string | null; referenceDate: string; }
interface Profile {
  classification: BusinessClassification | '';
  businessStartDate: string;
  externalGrossRevenue: string;
  shareAggregate: boolean;
}
const EMPTY_PROFILE: Profile = { classification: '', businessStartDate: '', externalGrossRevenue: '', shareAggregate: false };

function parseProfile(value: unknown): Profile {
  if (!value || typeof value !== 'object') return EMPTY_PROFILE;
  const input = value as Record<string, unknown>;
  const allowed: BusinessClassification[] = ['autonomo', 'nanoempreendedor', 'mei', 'me', 'epp'];
  return {
    classification: typeof input.classification === 'string' && allowed.includes(input.classification as BusinessClassification)
      ? input.classification as BusinessClassification : '',
    businessStartDate: typeof input.businessStartDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.businessStartDate) ? input.businessStartDate : '',
    externalGrossRevenue: typeof input.externalGrossRevenue === 'string' || typeof input.externalGrossRevenue === 'number' ? String(input.externalGrossRevenue) : '',
    shareAggregate: input.shareAggregate === true,
  };
}
function readLocalProfile(key: string): Profile {
  try { const raw = window.localStorage.getItem(key); return raw ? parseProfile(JSON.parse(raw)) : EMPTY_PROFILE; }
  catch { return EMPTY_PROFILE; }
}

export const BusinessLimitThermometer: React.FC<Props> = ({ records, userId, referenceDate }) => {
  const year = Number(referenceDate.slice(0, 4));
  const storageKey = 'copiloto_business_limit_monitor_v1:' + (userId || 'local');
  const [profile, setProfile] = useState<Profile>(() => typeof window === 'undefined' ? EMPTY_PROFILE : readLocalProfile(storageKey));
  const [ready, setReady] = useState(!userId);
  const [loadedProfileUserId, setLoadedProfileUserId] = useState<string | null>(null);
  const [syncError, setSyncError] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const local = readLocalProfile(storageKey);
      setReady(false);
      setLoadedProfileUserId(null);
      setProfileDirty(false);
      if (!userId) {
        if (cancelled) return;
        setProfile(local);
        setSyncError(false);
        setLoadedProfileUserId(null);
        setReady(true);
        return;
      }
      try {
        const { data, error } = await supabase.auth.getUser();
        if (error || data.user?.id !== userId) throw new Error('Sessão indisponível.');
        const stored = data.user.user_metadata?.business_limit_monitor;
        const storedProfile = stored && typeof stored === 'object' ? parseProfile(stored) : EMPTY_PROFILE;
        const merged: Profile = {
          ...local,
          classification: local.classification || storedProfile.classification,
          shareAggregate: stored?.shareAggregate === true,
        };
        if (cancelled) return;
        setProfile(merged);
        setSyncError(false);
      } catch {
        if (cancelled) return;
        setProfile(local);
        setSyncError(true);
      } finally {
        if (!cancelled) {
          setLoadedProfileUserId(userId);
          setReady(true);
        }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [storageKey, userId]);

  const actualGross = useMemo(
    () => calculateAnnualGrossRevenue(records, year, activeProfile.externalGrossRevenue, referenceDate),
    [records, year, activeProfile.externalGrossRevenue, referenceDate],
  );
  const projectedGross = useMemo(() => projectAnnualGrossRevenue(actualGross, referenceDate), [actualGross, referenceDate]);
  const legalLimit = activeProfile.classification ? getBusinessLimit(activeProfile.classification, year, activeProfile.businessStartDate, referenceDate) : null;
  const actualPercentage = getLimitPercentage(actualGross, legalLimit);
  const projectedPercentage = getLimitPercentage(projectedGross, legalLimit);
  const actualBand = getLimitBand(actualGross, legalLimit);
  const projectedBand = getLimitBand(projectedGross, legalLimit);

  const profileReady = ready && loadedProfileUserId === userId;
  // During account transitions, render only the local fallback belonging to the new user.
  const activeProfile = loadedProfileUserId === userId ? profile : readLocalProfile(storageKey);

  useEffect(() => {
    if (!profileReady) return;
    try { window.localStorage.setItem(storageKey, JSON.stringify(profile)); } catch { /* best-effort fallback */ }
    // Individual revenue and start-date details remain in this browser, not Auth metadata.
    if (!userId || !profileDirty) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      void (async () => {
        try {
          const { data, error } = await supabase.auth.getUser();
          if (error || data.user?.id !== userId) throw new Error('Sessão indisponível.');
          const metadata = data.user.user_metadata || {};
          const previous = metadata.business_limit_monitor;

          if (!profile.shareAggregate) {
            if (previous?.shareAggregate === true) {
              const { error: clearError } = await supabase.auth.updateUser({
                data: { ...metadata, business_limit_monitor: null },
              });
              if (clearError) throw clearError;
            }
            if (!cancelled) {
              setSyncError(false);
              setProfileDirty(false);
            }
            return;
          }

          const previousConsent = previous?.consentedAt;
          const monitor = {
            version: 1,
            year,
            classification: profile.classification || null,
            shareAggregate: true,
            actualBand,
            projectedBand,
            actualAtOrAbove80: ['80to89', '90to99', 'atOrAbove100'].includes(actualBand),
            projectedAtOrAbove80: ['80to89', '90to99', 'atOrAbove100'].includes(projectedBand),
            consentedAt: typeof previousConsent === 'string' ? previousConsent : new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          const { error: saveError } = await supabase.auth.updateUser({
            data: { ...metadata, business_limit_monitor: monitor },
          });
          if (saveError) throw saveError;
          if (!cancelled) {
            setSyncError(false);
            setProfileDirty(false);
          }
        } catch {
          if (!cancelled) setSyncError(true);
        }
      })();
    }, 700);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [actualBand, projectedBand, profile, profileDirty, profileReady, storageKey, userId, year]);

  const changeProfile = (patch: Partial<Profile>) => {
    setProfile((current) => ({ ...current, ...patch }));
    setProfileDirty(true);
  };
  const percent = actualPercentage === null ? 0 : Math.min(100, Math.max(0, actualPercentage));
  const progressColor = actualPercentage !== null && actualPercentage >= 100 ? 'bg-rose-500'
    : actualPercentage !== null && actualPercentage >= 80 ? 'bg-amber-400' : 'bg-emerald-400';
  const statusText = !activeProfile.classification
    ? 'Selecione seu enquadramento para ativar o termômetro.'
    : legalLimit === null
      ? 'Autônomo sem enquadramento formal informado: não existe um teto anual único aplicável apenas por essa descrição.'
      : actualPercentage !== null && actualPercentage >= 100
        ? 'Limite de referência atingido ou ultrapassado. Revise o enquadramento com seu contador.'
        : actualPercentage !== null && actualPercentage >= 80
          ? 'Atenção: o faturamento confirmado já alcançou 80% do limite de referência.'
          : 'Dentro da faixa atual do limite informado. Continue acompanhando o faturamento bruto.';

  return (
    <section data-testid="business-limit-thermometer" aria-labelledby="business-limit-title"
      className="rounded-xl border border-sky-500/30 bg-[#0b1120] p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-sky-300">P.E.R. · Monitoramento de enquadramento</p>
          <h3 id="business-limit-title" className="mt-1 text-sm font-extrabold text-white">Termômetro do limite anual · {year}</h3>
          <p className="mt-1 text-[11px] text-slate-400">Baseado no faturamento bruto confirmado e informado, não no lucro, saldo bancário ou valor líquido.</p>
        </div>
        <span className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[10px] font-bold text-sky-200">Sem ranking ou pontuação</span>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1fr]">
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-slate-300">
            Seu enquadramento
            <select value={activeProfile.classification} disabled={!profileReady}
              onChange={(event) => changeProfile({ classification: event.target.value as BusinessClassification | '' })}
              className="mt-1.5 w-full rounded-lg border border-[#344663] bg-[#111a2e] px-3 py-2.5 text-sm text-white">
              <option value="">Selecione…</option>
              {Object.entries(BUSINESS_CLASSIFICATION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-300">
            Início da atividade (limite proporcional no primeiro ano)
            <input type="date" value={activeProfile.businessStartDate} max={referenceDate} disabled={!profileReady}
              onChange={(event) => changeProfile({ businessStartDate: event.target.value })}
              className="mt-1.5 w-full rounded-lg border border-[#344663] bg-[#111a2e] px-3 py-2.5 text-sm text-white" />
          </label>
          <label className="block text-xs font-semibold text-slate-300">
            Faturamento bruto fora dos lançamentos do app · {year} (R$)
            <input type="number" min="0" max="999999999999.99" step="0.01" value={activeProfile.externalGrossRevenue} disabled={!profileReady}
              onChange={(event) => changeProfile({ externalGrossRevenue: event.target.value })}
              placeholder="Vendas em outros canais"
              className="mt-1.5 w-full rounded-lg border border-[#344663] bg-[#111a2e] px-3 py-2.5 text-sm text-white" />
          </label>
        </div>
        <div className="rounded-lg border border-[#263653] bg-[#101a2d] p-3 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><p className="text-[10px] text-slate-400">Faturamento bruto computado</p><p className="mt-1 text-lg font-extrabold text-white tabular-nums">{formatBRL(actualGross)}</p><p className="text-[10px] text-slate-500">Vendas confirmadas + valor externo informado</p></div>
            <div><p className="text-[10px] text-slate-400">Projeção anual linear</p><p className="mt-1 text-lg font-extrabold text-sky-200 tabular-nums">{formatBRL(projectedGross)}</p><p className="text-[10px] text-slate-500">Ritmo médio até {referenceDate}</p></div>
          </div>
          {!activeProfile.classification ? (
            <p className="rounded-lg border border-sky-500/20 bg-sky-500/5 p-3 text-xs text-sky-100">{statusText}</p>
          ) : legalLimit === null ? (
            <p className="rounded-lg border border-sky-500/20 bg-sky-500/5 p-3 text-xs leading-relaxed text-sky-100">{statusText}</p>
          ) : (
            <>
              <div className="flex flex-wrap justify-between gap-2 text-xs"><span className="text-slate-300">Limite anual de referência</span><strong className="text-white">{formatBRL(legalLimit)}</strong></div>
              <div role="meter" aria-label="Percentual do limite anual utilizado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent * 10) / 10} className="h-3 overflow-hidden rounded-full bg-slate-700">
                <div className={'h-full rounded-full transition-all ' + progressColor} style={{ width: percent + '%' }} />
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-xs">
                <strong className={actualPercentage !== null && actualPercentage >= 100 ? 'text-rose-300' : actualPercentage !== null && actualPercentage >= 80 ? 'text-amber-200' : 'text-emerald-200'}>{actualPercentage?.toFixed(1) ?? '0.0'}% utilizado</strong>
                <span className="text-slate-300">{formatBRL(Math.max(0, legalLimit - actualGross))} restante</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                {[60, 80, 90].map((threshold) => <div key={threshold} className={'rounded-md border p-2 ' + ((actualPercentage || 0) >= threshold ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-[#263653] text-slate-500')}>{threshold}% · alerta</div>)}
              </div>
              <p className="text-xs leading-relaxed text-slate-300">{statusText}</p>
              <p className="text-[10px] text-slate-500">Projeção: {projectedPercentage === null ? 'indisponível' : projectedPercentage.toFixed(1) + '% do limite'} · não é previsão garantida.</p>
            </>
          )}
        </div>
      </div>
      <label className="flex items-start gap-2 rounded-lg border border-[#263653] bg-[#101a2d] p-3 text-[11px] leading-relaxed text-slate-300">
        <input type="checkbox" checked={activeProfile.shareAggregate} disabled={!ready || !userId}
          onChange={(event) => changeProfile({ shareAggregate: event.target.checked })} className="mt-0.5 h-4 w-4 accent-sky-400" />
        <span>Autorizo o uso desta classificação e das faixas do termômetro em indicadores estatísticos agregados do ADM, exibidos somente quando houver grupos com pelo menos 5 contas. O ADM não recebe meu nome, e-mail, faturamento individual, data de início ou valor externo informado. Posso revogar esta autorização aqui.
          {!userId && <span className="block text-amber-200">Entre na sua conta para autorizar a participação nos indicadores agregados.</span>}
        </span>
      </label>
      <div className="flex flex-wrap justify-between gap-2 text-[10px] text-slate-500">
        <span>{!profileReady ? 'Carregando configuração da conta…' : syncError ? 'Sincronização indisponível; configuração preservada neste navegador.' : userId ? 'Valores individuais permanecem neste navegador; somente faixas autorizadas são vinculadas à conta.' : 'Configuração local deste navegador.'}</span>
        <span>Resultado orientativo; confirme enquadramento e obrigações com seu contador.</span>
      </div>
    </section>
  );
};
