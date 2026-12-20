import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Database,
  RefreshCw,
  Server,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import { FinancialRecord } from '../types/finance';
import { formatBRL } from '../utils/financeUtils';
import { supabase } from '../supabaseClient';
import { apiFetch, getWebhookEndpoint } from '../utils/apiTransport';

export type WebhookEventType = string;

export interface SaaSWebhookEvent {
  id: string;
  gateway: string;
  eventType: WebhookEventType;
  referenceId: string;
  status: 'processado' | 'recebido' | 'processando' | 'falha' | 'desconhecido';
  attempts: number;
  createdAt: string;
  processedAt?: string;
  errorMessage?: string;
}

function matchesPendingSubscriptionPayment(
  payments: Array<{ subscriptionId?: string | null; status?: string | null; dueDate?: string | null }>,
  subscriptionId: string | null | undefined,
  dueDate: string,
): boolean {
  return payments.some(payment =>
    payment.subscriptionId === subscriptionId &&
    payment.status === 'PENDING' &&
    payment.dueDate === dueDate
  );
}

export const STORAGE_KEY_WEBHOOK_EVENTS = 'copiloto_webhook_events_v1';

const INITIAL_WEBHOOK_EVENTS: SaaSWebhookEvent[] = [];

interface WebhookSaasPanelProps {
  adminRole: 'owner' | 'admin' | 'support' | 'analyst' | null;
  showBillingControls?: boolean;
  todayISO: string;
  onAddRecord: (rec: Omit<FinancialRecord, 'id'>) => void;
  onNotify: (msg: string) => void;
}

export const WebhookSaasPanel: React.FC<WebhookSaasPanelProps> = ({
  adminRole,
  showBillingControls = false,
  todayISO,
  onAddRecord,
  onNotify,
}) => {
  const canManageEvents = adminRole === 'owner' || adminRole === 'admin';
  // Visibility is separate from authorization: only an owner may load or execute billing operations.
  const isBillingOwner = adminRole === 'owner';
  const showBillingActions = isBillingOwner || showBillingControls;
  // Visibility is separate from authorization: only an owner may load or execute billing operations.
  const canManageBilling = isBillingOwner;
  const [healthResult, setHealthResult] = useState<{
    ok: boolean;
    diagnosticVersion?: number;
    checks?: Record<string, { ok: boolean; code?: string; httpStatus?: number | null; detail: string }>;
  } | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [billingReservations, setBillingReservations] = useState<Array<{
    id: string;
    planKey: string;
    value: number;
    billingType: string;
    result: string;
    createdAt: string;
  }>>([]);
  const [reconcilingReservationId, setReconcilingReservationId] = useState<string | null>(null);
  const [billingReservationsLoading, setBillingReservationsLoading] = useState(false);
  const [billingReservationsError, setBillingReservationsError] = useState<string | null>(null);
  const [asaasAuditLoading, setAsaasAuditLoading] = useState(false);
  const [asaasAuditResult, setAsaasAuditResult] = useState<any | null>(null);
  const [asaasAuditError, setAsaasAuditError] = useState<string | null>(null);
  const [events, setEvents] = useState<SaaSWebhookEvent[]>(() => {
    return INITIAL_WEBHOOK_EVENTS;
  });

  const loadEvents = async () => {
    if (!canManageEvents) return;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;

      const response = await apiFetch('/api/admin/webhook-events', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        throw new Error(payload?.error || 'Falha ao consultar eventos.');
      }

      setEvents((payload.events || []).map((item: any) => ({
        id: item.id,
        gateway: 'Asaas Sandbox',
        eventType: item.event_type,
        referenceId: item.provider_payment_id || item.provider_subscription_id || '—',
        status: item.processing_status === 'processed'
          ? 'processado'
          : item.processing_status === 'failed'
            ? 'falha'
            : item.processing_status === 'processing'
              ? 'processando'
              : item.processing_status === 'received'
                ? 'recebido'
                : 'desconhecido',
        attempts: item.attempts,
        createdAt: item.received_at,
        processedAt: item.processed_at || undefined,
        errorMessage: item.last_error || (item.processing_status === 'failed' ? 'Processamento pendente de reprocessamento' : undefined),
      })));
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Falha ao consultar eventos Asaas.');
    }
  };

  const loadBillingReservations = async () => {
    if (!canManageBilling) return;
    setBillingReservationsLoading(true);
    setBillingReservationsError(null);
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (sessionError || !token) {
        throw new Error('Sessão administrativa expirada. Entre novamente na homologação.');
      }
      const response = await apiFetch('/api/admin/billing-reconciliation', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        throw new Error(payload?.error || `Falha ao consultar reservas de cobrança (HTTP ${response.status}).`);
      }
      setBillingReservations(Array.isArray(payload.reservations) ? payload.reservations : []);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao consultar reservas de cobrança.';
      setBillingReservationsError(message);
      onNotify(message);
    } finally {
      setBillingReservationsLoading(false);
    }
  };

  const runAsaasReadOnlyAudit = async () => {
    if (!canManageBilling) return;
    setAsaasAuditLoading(true);
    setAsaasAuditError(null);
    setAsaasAuditResult(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sessão administrativa expirada. Entre novamente no Preview.');
      const response = await apiFetch('/api/admin/asaas-readonly-audit', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true || payload?.readOnly !== true) {
        throw new Error(payload?.error || payload?.message || `Auditoria não concluída (HTTP ${response.status}).`);
      }
      setAsaasAuditResult(payload);
      onNotify('Consulta somente de leitura ao Asaas Sandbox concluída.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha na auditoria Asaas.';
      setAsaasAuditError(message);
      onNotify(message);
    } finally {
      setAsaasAuditLoading(false);
    }
  };

  const reconcileBillingReservation = async (reservationId: string) => {
    if (!canManageBilling) return;
    setReconcilingReservationId(reservationId);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sessão administrativa expirada.');
      const response = await apiFetch('/api/admin/billing-reconciliation', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reservationId }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        throw new Error(payload?.error || 'Falha ao conciliar reserva.');
      }
      onNotify(payload.message || 'Conciliação executada.');
      await loadBillingReservations();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Falha ao conciliar reserva.');
    } finally {
      setReconcilingReservationId(null);
    }
  };

  useEffect(() => {
    if (canManageEvents) void loadEvents();
    if (canManageBilling) void loadBillingReservations();
  }, [canManageEvents, canManageBilling]);

  const webhookUrl = typeof window !== 'undefined'
    ? getWebhookEndpoint(window.location.origin)
    : '/api/webhook';

  const handleCopyUrl = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(webhookUrl).catch(() => {});
    }
    onNotify('URL do Webhook copiada: ' + webhookUrl);
  };

  const handleCheckHealth = async () => {
    if (!canManageBilling) return;
    setHealthLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sessão administrativa expirada.');

      const response = await apiFetch('/api/admin/billing-health?diagnostic=3', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) {
        throw new Error(`A rota de diagnóstico respondeu HTTP ${response.status}, sem um JSON válido.`);
      }

      const apiVersionHeader = response.headers.get('x-copiloto-diagnostic-version');
      if (apiVersionHeader !== '3' || payload.diagnosticVersion !== 3) {
        const received = `cabeçalho=${apiVersionHeader || 'ausente'}; corpo=${payload.diagnosticVersion ?? 'sem versão'}`;
        setHealthResult({
          ok: false,
          diagnosticVersion: payload.diagnosticVersion,
          checks: {
            ...(payload.checks || {}),
            api: {
              ok: false,
              code: 'API_DIAGNOSTIC_VERSION_MISMATCH',
              detail: `A página nova chamou uma rota antiga ou diferente (${received}). A resposta não será tratada como diagnóstico atual do Asaas.`,
            },
          },
        });
        onNotify('A rota de diagnóstico publicada não corresponde à versão nova. O resultado antigo foi isolado.');
        return;
      }

      setHealthResult(payload);
      onNotify(payload.ok ? 'Conexões Supabase e Asaas validadas.' : 'Diagnóstico atualizado: consulte o código exibido para o Asaas.');
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Falha inesperada na verificação.';
      setHealthResult({
        ok: false,
        checks: {
          api: {
            ok: false,
            code: 'FRONTEND_HEALTH_REQUEST_FAILED',
            detail,
          },
        },
      });
      onNotify(detail);
    } finally {
      setHealthLoading(false);
    }
  };

  const reprocessEvents = async (eventIds: string[]) => {
    if (!canManageEvents || !eventIds.length) return;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sessão administrativa expirada.');

      const response = await apiFetch('/api/admin/webhook-events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ eventIds }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        throw new Error(payload?.error || 'Falha ao reprocessar eventos.');
      }
      onNotify(`Reprocessamento concluído: ${payload.processed} processado(s), ${payload.failed} com falha.`);
      await loadEvents();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Falha ao reprocessar eventos.');
    }
  };

  const handleReprocessEvent = async (eventId: string) => {
    await reprocessEvents([eventId]);
  };

  const handleReprocessAllFailures = async () => {
    await reprocessEvents(events.filter((event) => event.status === 'falha').map((event) => event.id));
  };

  const failedCount = events.filter((e) => e.status === 'falha').length;
  const processedCount = events.filter((e) => e.status === 'processado').length;

  return (
    <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-xl p-6 space-y-6">
      {/* Cabeçalho dos 5 Passos do SaaS */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1e2d4a] pb-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-bold">
            <Webhook className="w-3.5 h-3.5" />
            INTEGRAÇÃO ASAAS · HOMOLOGAÇÃO
          </div>
          <h2 className="text-xl font-bold text-white">
            Recebimento e processamento de eventos Asaas
          </h2>
          <p className="text-xs text-slate-400">
            Fluxo completo de ponta a ponta: Configuração de Eventos · Escuta no
            Servidor · Gravação no Banco · Resposta HTTP 200 OK · Reprocessamento
            de Falhas.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {canManageEvents && (
            <div className="px-3.5 py-2 rounded-xl bg-[#0b1120] border border-[#1e2d4a] text-xs">
              <span className="text-slate-400">Eventos processados: </span>
              <strong className="text-emerald-400">{processedCount}</strong>
            </div>
          )}
          {canManageEvents && (
            <div className="px-3.5 py-2 rounded-xl bg-[#0b1120] border border-[#1e2d4a] text-xs">
              <span className="text-slate-400">Falhas na Fila: </span>
              <strong className="text-rose-400">{failedCount}</strong>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-4 items-start">
        <aside aria-label="Ações administrativas Asaas" className="space-y-3 lg:sticky lg:top-4">
          {showBillingActions && (
            <>
              <button
                type="button"
                onClick={() => void handleCheckHealth()}
                disabled={!isBillingOwner || healthLoading}
                className="w-full rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-3 text-left text-sm font-extrabold text-sky-200 hover:bg-sky-500/25 disabled:opacity-60"
              >
                {healthLoading ? 'TESTANDO CONEXÃO…' : 'TESTAR CONEXÃO'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (billingReservations.length === 1) {
                    void reconcileBillingReservation(billingReservations[0].id);
                  } else {
                    void loadBillingReservations();
                  }
                }}
                disabled={!isBillingOwner || billingReservationsLoading || reconcilingReservationId !== null}
                title={billingReservations.length === 0
                  ? 'Nenhuma reserva pendente: atualiza a fila sem criar cobrança.'
                  : billingReservations.length > 1
                    ? 'Atualiza a fila; selecione uma reserva específica para conciliar.'
                    : 'Concilia somente a reserva existente selecionada.'}
                className="w-full rounded-xl border border-amber-500/50 bg-amber-500 px-4 py-3 text-left text-sm font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
              >
                {reconcilingReservationId ? 'CONCILIANDO…' : 'CONCILIAR COM ASAAS'}
              </button>
              <p className="rounded-lg border border-[#243659] bg-[#0b1120] p-3 text-[11px] leading-relaxed text-slate-400">
                {isBillingOwner
                  ? 'Ações restritas à homologação. Não criam cobrança nem assinatura.'
                  : 'A solicitação será validada pelo servidor. Somente uma sessão owner poderá executar operações administrativas.'}
              </p>
            </>
          )}
        </aside>
        <div className="min-w-0 space-y-6">
      {canManageBilling && healthResult && (
        <div className={`rounded-xl border p-3 space-y-2 text-xs ${healthResult.ok ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-amber-500/30 bg-amber-500/10'}`}>
          <strong className={healthResult.ok ? 'text-emerald-300' : 'text-amber-300'}>
            {healthResult.ok ? 'Conexões validadas' : 'Há conexões pendentes'}
            <span className="ml-2 font-mono text-[10px] opacity-75">
              {healthResult.diagnosticVersion === 3 ? 'DIAGNÓSTICO API v3' : 'VERSÃO DA API NÃO CONFIRMADA'}
            </span>
          </strong>
          {Object.entries(healthResult.checks || {}).map(([name, check]) => (
            <div key={name} className="flex flex-wrap items-start justify-between gap-3">
              <span className="text-slate-300">{name}</span>
              <span className={check.ok ? 'text-emerald-300 text-right' : 'text-rose-300 text-right'}>
                {check.code && (
                  <span className="block font-mono text-[10px] opacity-80">
                    {check.code}{check.httpStatus ? ` · HTTP ${check.httpStatus}` : ''}
                  </span>
                )}
                {check.detail}
              </span>
            </div>
          ))}
        </div>
      )}

      {canManageBilling && (
        <section className="rounded-xl border border-amber-500/30 bg-[#0b1120] p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-amber-300">Reservas de cobrança que exigem conciliação</h3>
              <p className="text-xs text-slate-400">Consulta somente registros pendentes e confere referências exatas no Asaas. Nenhuma cobrança ou assinatura nova é criada por esta ação.</p>
            </div>
          </div>
          <div className="space-y-2">
            {billingReservationsLoading ? (
              <p role="status" className="text-xs text-slate-300">Consultando reservas pendentes no banco de homologação…</p>
            ) : billingReservationsError ? (
              <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                Não foi possível carregar a fila de conciliação: {billingReservationsError}
              </p>
            ) : billingReservations.length === 0 ? (
              <div role="status" aria-live="polite" className="rounded-lg border border-slate-500/30 bg-slate-500/10 p-3 space-y-1">
                <p className="text-xs font-semibold text-slate-200">Nenhuma reserva pendente para conciliar.</p>
                <p className="text-xs text-slate-400">
                  O botão Conciliação Asaas permanece disponível acima. Para executar uma conciliação, precisa existir uma reserva pendente real; não criaremos cobrança ou assinatura artificial para habilitar a ação.
                  Use a auditoria somente de leitura abaixo para conferir clientes, assinaturas e cobranças já existentes no Asaas Sandbox.
                </p>
              </div>
            ) : billingReservations.map((reservation) => (
              <div key={reservation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#243659] p-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">{reservation.planKey} · {formatBRL(Number(reservation.value))} · {reservation.billingType}</div>
                  <div className="text-[11px] text-slate-400 break-all">{reservation.id}</div>
                  <div className="text-[11px] text-amber-300">Situação: {reservation.result}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void reconcileBillingReservation(reservation.id)}
                  disabled={reconcilingReservationId !== null}
                  className="px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold disabled:opacity-50"
                >
                  {reconcilingReservationId === reservation.id ? 'Conferindo Asaas…' : 'Conciliar com Asaas'}
                </button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void loadBillingReservations()} className="text-xs text-slate-300 underline">Atualizar reservas</button>
            <button
              type="button"
              onClick={() => void runAsaasReadOnlyAudit()}
              disabled={asaasAuditLoading}
              className="px-3 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold disabled:opacity-50"
            >
              {asaasAuditLoading ? 'Consultando Asaas Sandbox…' : 'Auditar cliente, assinatura e cobranças (somente leitura)'}
            </button>
          </div>
          {asaasAuditError && (
            <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              {asaasAuditError}
            </div>
          )}
          {asaasAuditResult && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-sky-200">Resultado da auditoria Asaas Sandbox</strong>
                <span className="text-[10px] uppercase tracking-wide text-sky-300">GET · somente leitura</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                {[
                  ['Clientes encontrados', asaasAuditResult.remote?.counts?.customers],
                  ['Assinaturas encontradas', asaasAuditResult.remote?.counts?.subscriptions],
                  ['Cobranças no total remoto', asaasAuditResult.remote?.counts?.payments],
                  ['Cobranças de assinatura', asaasAuditResult.remote?.counts?.subscriptionPayments],
                  ['Cobranças independentes', asaasAuditResult.remote?.counts?.independentPayments],
                  ['Candidatas por e-mail', asaasAuditResult.remote?.counts?.emailCandidatePayments],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg bg-[#0b1120] border border-[#243659] p-3">
                    <div className="text-slate-400">{label}</div>
                    <div className="text-lg font-bold text-white">{Number(value ?? 0)}</div>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-[#243659] p-3 space-y-1 text-xs">
                <div className="font-semibold text-slate-200">Critério de classificação</div>
                <p className="text-slate-400">Cobranças de assinatura têm vínculo pelo ID da assinatura no Asaas. Cobranças independentes não possuem esse vínculo e pertencem ao cliente local ou à referência exata da conta.</p>
                <p className="text-slate-400">Clientes encontrados somente pelo e-mail permanecem como candidatos e não são associados automaticamente.</p>
                <p className={asaasAuditResult.remote?.searchComplete === true ? 'text-emerald-300' : 'text-amber-200'}>
                  Cobertura da busca: {asaasAuditResult.remote?.searchComplete === true
                    ? 'todas as consultas confirmaram resultado completo.'
                    : asaasAuditResult.remote?.searchComplete === false
                      ? 'há consultas incompletas ou com falha; os totais são parciais.'
                      : 'o provedor não informou totalCount em todas as consultas; a completude não pôde ser confirmada.'}
                </p>
              </div>
              <div className="text-xs text-slate-200">
                **Resultado:** {{
                  subscription_found: 'Assinatura encontrada no Asaas.',
                  customer_found_subscription_not_found: 'Cliente encontrado; nenhuma assinatura correspondente localizada.',
                  customer_candidates_found_reference_not_confirmed: 'Há clientes candidatos, mas a referência exata não foi confirmada.',
                  no_customer_or_subscription_found: 'Nenhum cliente ou assinatura correspondente foi localizado nas consultas realizadas.',
                }[asaasAuditResult.conclusion] || 'Consulta concluída; confira os registros abaixo.'}
              </div>
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">Clientes localizados</div>
                {(asaasAuditResult.remote?.customers || []).length === 0
                  ? <div className="text-xs text-slate-400">Nenhum cliente retornado.</div>
                  : (asaasAuditResult.remote.customers).map((item: any) => (
                    <div key={item.id} className="text-xs text-slate-300 font-mono break-all">
                      {item.id} · referência exata: {item.externalReferenceMatches ? 'sim' : 'não'} · e-mail correspondente: {item.emailMatches ? 'sim' : 'não'}
                    </div>
                  ))}
              </div>
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">Assinaturas</div>
                {(asaasAuditResult.remote?.subscriptions || []).length === 0
                  ? <div className="text-xs text-slate-400">Nenhuma assinatura retornada.</div>
                  : (asaasAuditResult.remote.subscriptions).map((item: any) => (
                    <div key={item.id} className="rounded-lg bg-[#0b1120] border border-[#243659] p-3 text-xs space-y-1">
                      <div className="font-mono text-slate-200 break-all">{item.id}</div>
                      <div className="text-slate-300">{item.status || 'status não informado'} · R$ {Number(item.value ?? 0).toFixed(2).replace('.', ',')} · {item.billingType || 'forma não informada'}</div>
                      <div className="text-slate-400">Ciclo: {item.cycle || 'não informado'} · Próxima cobrança a gerar: {item.nextDueDate || 'não informado'}</div>
                      {item.localNextDueDate && (
                        <div className={matchesPendingSubscriptionPayment(
                          asaasAuditResult.remote?.payments || [],
                          item.id,
                          item.localNextDueDate,
                        ) ? 'text-emerald-300' : item.scheduleMismatch ? 'text-amber-200' : 'text-slate-400'}>
                          {matchesPendingSubscriptionPayment(
                            asaasAuditResult.remote?.payments || [],
                            item.id,
                            item.localNextDueDate,
                          )
                            ? `Vencimento da cobrança já emitida (pendente): ${item.localNextDueDate} · confirmado no Asaas`
                            : `Data local: ${item.localNextDueDate}${item.scheduleMismatch ? ' · divergência a revisar; nenhuma data foi alterada' : ' · sincronizada'}`}
                        </div>
                      )}
                      <div className="text-slate-500">Vínculo: {item.relationship === 'exact_reference_and_local_customer' ? 'referência exata + cliente local' : item.relationship === 'local_customer_link' ? 'cliente local' : item.relationship === 'email_candidate_only' ? 'candidato por e-mail, não associado' : item.relationship === 'reference_customer_conflict' ? 'conflito entre referência e cliente' : 'não confirmado'}</div>
                      <div className="text-slate-500 font-mono break-all">Cliente: {item.customerId || 'sem ID'} · Referência exata: {item.exactExternalReferenceMatch ? 'sim' : 'não'}</div>
                    </div>
                  ))}
              </div>
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">Cobranças emitidas</div>
                {(asaasAuditResult.remote?.payments || []).length === 0
                  ? <div className="text-xs text-slate-400">Nenhuma cobrança retornada.</div>
                  : (asaasAuditResult.remote.payments).map((item: any) => (
                    <div key={item.id} className="rounded-lg bg-[#0b1120] border border-[#243659] p-3 text-xs space-y-1">
                      <div className="font-mono text-slate-200 break-all">{item.id}</div>
                      <div className="text-slate-300">{item.status || 'status não informado'} · R$ {Number(item.value ?? 0).toFixed(2).replace('.', ',')} · {item.billingType || 'forma não informada'}</div>
                      <div className="text-slate-400">Vencimento: {item.dueDate || 'não informado'} · Pagamento: {item.paymentDate || 'não pago'}</div>
                      <div className={item.classification === 'subscription' ? 'text-emerald-300' : item.classification === 'independent' ? 'text-sky-300' : item.classification === 'email_candidate' ? 'text-amber-200' : 'text-slate-400'}>
                        Classificação: {item.classification === 'subscription' ? 'cobrança de assinatura' : item.classification === 'independent' ? 'cobrança independente' : item.classification === 'email_candidate' ? 'candidata por e-mail — não associada' : item.classification === 'reference_conflict' ? 'conflito de vínculo — revisar' : 'sem vínculo confirmado'}
                      </div>
                      <div className="text-slate-500 font-mono break-all">Assinatura: {item.subscriptionId || 'sem ID'} · Referência exata: {item.exactExternalReferenceMatch ? 'sim' : 'não'}</div>
                    </div>
                  ))}
              </div>
              {asaasAuditResult.remote?.incompleteSearches?.length > 0 && (
                <div className="text-xs text-amber-200">
                  Consultas sem completude confirmada: {asaasAuditResult.remote.incompleteSearches.join(', ')}
                </div>
              )}
              {asaasAuditResult.remote?.counts?.unmatchedPayments > 0 && (
                <div className="text-xs text-amber-200">
                  Existem {asaasAuditResult.remote.counts.unmatchedPayments} cobrança(s) sem vínculo confirmado ou com conflito. Permanecem apenas para auditoria; nenhuma associação foi feita.
                </div>
              )}
              <div className="text-[11px] text-slate-400">
                Período gratuito local até: {asaasAuditResult.local?.account?.trialEndsAt || 'não informado'} · A consulta não criou, alterou ou cancelou cobranças.
              </div>
            </div>
          )}
        </section>
      )}

      {/* Controles de segurança refletidos no código e nas políticas verificadas. */}
      <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-sky-300 uppercase tracking-wide">
            <ShieldCheck className="w-4 h-4" />
            <span>Controles de segurança verificados — homologação</span>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30">
            5 controles ativos · 1 pendência
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          {[
            {
              num: '1. Credenciais privilegiadas no backend',
              desc: 'Chaves de servidor ficam em variáveis protegidas; o navegador usa somente a chave pública do Supabase.',
            },
            {
              num: '2. RLS e isolamento por usuário',
              desc: 'As tabelas financeiras usam políticas por user_id; tabelas de cobrança gerenciada ficam sob controle do servidor.',
            },
            {
              num: '3. HTTPS e cabeçalhos de segurança',
              desc: 'O projeto configura HSTS, nosniff, X-Frame-Options, Referrer-Policy e Permissions-Policy. CSP ainda não está configurada.',
            },
            {
              num: '4. Autorização administrativa no servidor',
              desc: 'Rotas administrativas validam sessão e papel por UUID no servidor; consultas são executadas com filtros e parâmetros.',
            },
            {
              num: '5. Limitação de requisições',
              desc: 'ATIVO: limite de 100 requisições por minuto por UUID autenticado, aplicado no servidor com contador atômico e resposta HTTP 429.',
            },
            {
              num: '6. Política de Segurança de Conteúdo (CSP)',
              desc: 'EM VALIDAÇÃO: CSP em modo Report-Only. Não bloqueia recursos; falta conferir as violações do navegador antes de ativar o bloqueio.',
            },
          ].map((sec) => (
            <div
              key={sec.num}
              className="bg-[#111a2e] border border-[#1e2d4a] rounded-lg p-3 space-y-1"
            >
              <div className="font-bold text-white flex items-center gap-1.5">
                {sec.num.startsWith('6.')
                  ? <XCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                <span>{sec.num}</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {sec.desc}
              </p>
            </div>
          ))}
        </div>
      </div>

      {!canManageEvents && (
        <div role="status" className="rounded-xl border border-slate-500/30 bg-slate-500/10 p-3 text-xs text-slate-300">
          Acesso operacional aos eventos do webhook restrito aos perfis owner e admin.
        </div>
      )}

      {/* Grid dos 5 Passos */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        {[
          {
            step: 'Passo 1',
            title: 'Configurar Eventos',
            desc: 'Aprovado, Recusado e Estornado ativos no Gateway.',
            icon: ShieldCheck,
          },
          {
            step: 'Passo 2',
            title: 'Escutar Webhook',
            desc: 'Endpoint exige token Asaas e persistência server-side; ativação pendente de credenciais.',
            icon: Server,
          },
          {
            step: 'Passo 3',
            title: 'Guardar no Banco',
            desc: 'Evento único persistido com idempotência e processamento financeiro no servidor.',
            icon: Database,
          },
          {
            step: 'Passo 4',
            title: 'Devolver 200 OK',
            desc: 'HTTP 200 somente após persistência e processamento bem-sucedido.',
            icon: CheckCircle2,
          },
          {
            step: 'Passo 5',
            title: 'Processar Falhas',
            desc: 'Reprocessamento manual disponível para eventos com falha.',
            icon: RefreshCw,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.step}
              className="p-3.5 rounded-xl bg-[#0b1120] border border-[#1e2d4a] space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs font-bold text-amber-400">
                <span>{item.step}</span>
                <Icon className="w-4 h-4" />
              </div>
              <div className="text-sm font-bold text-white">{item.title}</div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {item.desc}
              </p>
            </div>
          );
        })}
      </div>

      {/* Passo 1 e Passo 2: Configuração de Gateway, Eventos e Endpoint do Servidor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#0b1120] border border-[#1e2d4a] space-y-3">
          <div className="text-xs font-bold text-amber-400 uppercase tracking-wider">
            1. Gateway integrado nesta versão
          </div>
          <div className="rounded-lg bg-[#111a2e] border border-[#243659] p-3 space-y-2">
            <div className="text-sm font-semibold text-white">Asaas Sandbox · Homologação</div>
            <p className="text-xs text-slate-400">
              O servidor valida eventos das famílias PAYMENT_* e SUBSCRIPTION_* do Asaas.
              Stripe, Mercado Pago e Kiwify ainda não estão integrados.
            </p>
            <p className="text-[11px] text-slate-500">
              A ativação dos eventos é feita no painel do Asaas. Esta tela é somente informativa e não altera a configuração do gateway.
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#0b1120] border border-[#1e2d4a] space-y-3 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                2. Escutar o Webhook no Servidor
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                {events.some((event) => event.status === 'processado')
                  ? 'EVENTOS RECEBIDOS NO SANDBOX'
                  : 'AGUARDANDO EVENTO DE TESTE'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Cole esta URL somente na configuração de webhook do Asaas Sandbox
              para homologação. Outros gateways ainda não estão integrados:
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={webhookUrl}
                aria-label="URL do Webhook"
                className="w-full px-3 py-2 rounded-lg bg-[#111a2e] border border-[#243659] text-xs font-mono text-slate-200"
              />
              <button
                type="button"
                onClick={handleCopyUrl}
                className="px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Copiar URL
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-[#1e2d4a] flex items-center justify-between gap-3">
            <p className="text-xs text-slate-400">Eventos reais recebidos e persistidos pelo webhook autenticado do Asaas.</p>
            {canManageEvents && (
              <button type="button" onClick={() => void loadEvents()} className="px-3 py-2 rounded-lg bg-[#17233d] border border-[#293d66] text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" /> Atualizar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Passo 3, 4 e 5: Tabela de Eventos Guardados no Banco & Reprocessamento */}
      {canManageEvents && (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">
              3, 4 e 5. Eventos recebidos, estado de processamento e reprocessamento
            </h3>
            <p className="text-xs text-slate-400">
              Cada evento recebido ganha uma referência única no banco. O
              servidor só devolve <strong>HTTP 200 OK</strong> quando processado
              com sucesso.
            </p>
          </div>

          {failedCount > 0 && (
            <button
              type="button"
              onClick={handleReprocessAllFailures}
              className="px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reprocessar falhas ({failedCount})
            </button>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#1e2d4a] bg-[#0b1120]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1e2d4a] text-slate-400">
                <th className="py-3 px-4">ID Referência (Passo 3)</th>
                <th className="py-3 px-4">Gateway / Referência Asaas</th>
                <th className="py-3 px-4">Evento</th>
                <th className="py-3 px-4">Estado do processamento</th>
                <th className="py-3 px-4">Resposta Gateway (Passo 4)</th>
                <th className="py-3 px-4 text-right">Ação (Passo 5)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e2d4a]">
              {events.map((evt) => (
                <tr key={evt.id} className="hover:bg-[#111a2e]/60">
                  <td className="py-3 px-4 font-mono text-slate-200">
                    <div>{evt.id}</div>
                    <div className="text-[10px] text-slate-500">
                      {evt.createdAt} · {evt.attempts}ª tentativa
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-white">{evt.gateway}</div>
                    <div className="text-[11px] text-slate-400 font-mono break-all">
                      {evt.referenceId}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold">
                      {evt.eventType}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    {evt.status === 'processado' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Processado · HTTP 200 OK
                      </span>
                    ) : evt.status === 'processando' ? (
                      <span className="text-amber-300 font-semibold">Em processamento</span>
                    ) : evt.status === 'recebido' ? (
                      <span className="text-sky-300 font-semibold">Recebido · aguardando processamento</span>
                    ) : evt.status === 'desconhecido' ? (
                      <span className="text-slate-300 font-semibold">Estado não reconhecido</span>
                    ) : (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                          <XCircle className="w-3.5 h-3.5" />
                          Falha de processamento · HTTP 500
                        </span>
                        {evt.errorMessage && (
                          <div className="text-[10px] text-slate-400">
                            {evt.errorMessage}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {evt.status === 'falha' ? (
                      <button
                        type="button"
                        onClick={() => handleReprocessEvent(evt.id)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Reprocessar → 200 OK
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        Concluído (200 OK)
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}
        </div>
      </div>
    </div>
  );
};
