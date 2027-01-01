import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { formatBRL, formatShortDateBR } from '../utils/financeUtils';
import { getBusinessDateISO } from '../utils/businessDate';
import { buildManualWhatsAppReminderUrl } from '../utils/fiadoReminder';
import { apiFetch } from '../utils/apiTransport';

type Customer = { id: string; name: string; phone: string | null; individual_credit_limit: number | null; alert_threshold_percent: number | null };
type PaymentReversal = { id: string; gross_amount_reversed: number; fee_reversed: number; net_amount_reversed: number; reversed_at: string; reason: string };
type PaymentHistory = {
  id: string; receivable_id: string; gross_amount_received: number; fee_withheld: number | null; net_amount_received: number | null;
  received_at: string | null; created_at: string; payment_method: string; status: string; notes: string | null;
  reversals: PaymentReversal[]; reversed_gross_amount: number; reversed_fee_amount: number;
  remaining_gross_amount: number; remaining_fee_amount: number;
};
type Receivable = {
  id: string; customer_id: string; amount_due: number; due_date: string; payment_method: string;
  origin_description: string; balance: { open_balance: number; confirmed_gross_received: number; balance_status: string };
  customer: Customer | null;
};
type Snapshot = {
  settings: { fiado_global_limit: number | null; fiado_alert_threshold_percent: number | null; fiado_limit_policy: string };
  globalExposure: number; customers: Customer[]; receivables: Receivable[]; paymentHistory: PaymentHistory[];
};
const METHODS = [
  ['pix','Pix'],['dinheiro','Dinheiro'],['transferencia','Transferência'],
  ['credito_vista','Crédito'],['credito_parcelado','Crédito parcelado'],['debito','Débito'],['boleto','Boleto'],
] as const;
const inputClass = 'w-full rounded-lg border border-[#344663] bg-[#111a2e] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400';
const labelClass = 'block space-y-1 text-xs font-semibold text-slate-300';

export const FiadoRecoveryPanel: React.FC<{ userId: string }> = ({ userId }) => {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [globalLimit, setGlobalLimit] = useState('');
  const [alertThreshold, setAlertThreshold] = useState('');
  const [limitPolicy, setLimitPolicy] = useState('alert_only');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [individualLimit, setIndividualLimit] = useState('');
  const [customerAlert, setCustomerAlert] = useState('');
  const [saleCustomer, setSaleCustomer] = useState('');
  const [saleDescription, setSaleDescription] = useState('');
  const [saleAmount, setSaleAmount] = useState('');
  const [saleDueDate, setSaleDueDate] = useState('');
  const [saleMethod, setSaleMethod] = useState('pix');
  const [paymentTarget, setPaymentTarget] = useState<Receivable | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentFee, setPaymentFee] = useState('0');
  const [overrideReason, setOverrideReason] = useState('');
  const [saleIdempotencyKey, setSaleIdempotencyKey] = useState(() => globalThis.crypto.randomUUID());
  const [paymentIdempotencyKey, setPaymentIdempotencyKey] = useState(() => globalThis.crypto.randomUUID());
  const [paymentMethod, setPaymentMethod] = useState('pix');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerPhone, setEditCustomerPhone] = useState('');
  const [editIndividualLimit, setEditIndividualLimit] = useState('');
  const [editCustomerAlert, setEditCustomerAlert] = useState('');
  const [reversalTarget, setReversalTarget] = useState<PaymentHistory | null>(null);
  const [reversalGrossAmount, setReversalGrossAmount] = useState('');
  const [reversalFee, setReversalFee] = useState('0');
  const [reversalReason, setReversalReason] = useState('');
  const [reversalIdempotencyKey, setReversalIdempotencyKey] = useState(() => globalThis.crypto.randomUUID());

  const request = useCallback(async (method: 'GET' | 'POST', body?: Record<string, unknown>) => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !data.session?.access_token || data.session.user.id !== userId) {
      throw new Error('Sessão inválida. Entre novamente para acessar o fiado.');
    }
    const response = await apiFetch('/api/billing/status?resource=finance-recovery', {
      method,
      headers: {
        Authorization: 'Bearer ' + data.session.access_token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.ok) throw new Error(payload.error || 'Não foi possível concluir a operação.');
    return payload;
  }, [userId]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await request('GET');
      const data = payload as Snapshot;
      setSnapshot(data);
      setGlobalLimit(data.settings.fiado_global_limit == null ? '' : String(data.settings.fiado_global_limit));
      setAlertThreshold(data.settings.fiado_alert_threshold_percent == null ? '' : String(data.settings.fiado_alert_threshold_percent));
      setLimitPolicy(data.settings.fiado_limit_policy || 'alert_only');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar fiado.');
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => { void refresh(); }, [refresh]);

  const openTotal = useMemo(() => snapshot?.receivables.reduce((sum, r) => sum + Number(r.balance.open_balance || 0), 0) || 0, [snapshot]);
  const businessToday = getBusinessDateISO();
  const overdue = useMemo(() => snapshot?.receivables.filter(r => r.balance.open_balance > 0 && r.due_date < businessToday) || [], [snapshot, businessToday]);
  const customerExposure = useMemo(() => {
    const totals = new Map<string, number>();
    for (const receivable of snapshot?.receivables || []) {
      totals.set(receivable.customer_id, (totals.get(receivable.customer_id) || 0) + Number(receivable.balance.open_balance || 0));
    }
    return totals;
  }, [snapshot]);
  const paymentHistoryByReceivable = useMemo(() => {
    const grouped = new Map<string, PaymentHistory[]>();
    for (const payment of snapshot?.paymentHistory || []) {
      const rows = grouped.get(payment.receivable_id) || [];
      rows.push(payment);
      grouped.set(payment.receivable_id, rows);
    }
    return grouped;
  }, [snapshot]);
  const customerWarnings = useMemo(() => (snapshot?.customers || []).filter(customer => {
    const limit = Number(customer.individual_credit_limit || 0);
    if (limit <= 0) return false;
    const exposure = customerExposure.get(customer.id) || 0;
    return exposure >= limit || (customer.alert_threshold_percent != null && exposure / limit * 100 >= Number(customer.alert_threshold_percent));
  }), [snapshot, customerExposure]);
  const configuredGlobalLimit = Number(snapshot?.settings.fiado_global_limit || 0);
  const globalAlert = snapshot?.settings.fiado_alert_threshold_percent;
  const globalWarning = configuredGlobalLimit > 0 && (
    snapshot!.globalExposure >= configuredGlobalLimit ||
    (globalAlert != null && snapshot!.globalExposure / configuredGlobalLimit * 100 >= Number(globalAlert))
  );

  const runAction = async (action: string, fields: Record<string, unknown>, success: string): Promise<boolean> => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await request('POST', { action, ...fields });
      setNotice(success);
      await refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar.');
      return false;
    } finally { setBusy(false); }
  };

  return (
    <section id="per-fiado-panel" data-testid="fiado-recovery-panel" className="space-y-4 rounded-2xl border border-amber-500/30 bg-[#101a2d] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-amber-300">Recuperação de recebimentos · Fiado</p>
          <h2 className="mt-1 text-lg font-extrabold text-white">Clientes, limites e pagamentos</h2>
          <p className="mt-1 text-xs text-slate-400">Saldo em aberto considera somente pagamentos confirmados. Abrir WhatsApp não significa cobrança enviada.</p>
          <p className="mt-1 text-xs text-slate-500">Estornos corrigem o livro financeiro e preservam o pagamento original; não executam devolução bancária.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading || busy} className="rounded-lg border border-[#344663] px-3 py-2 text-xs font-bold text-slate-200 disabled:opacity-50">Atualizar</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{notice}</p>}
      {loading && <p role="status" className="text-xs text-slate-400">Carregando dados da conta…</p>}
      {snapshot && <>
        {(globalWarning || customerWarnings.length > 0 || overdue.length > 0) && <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100">
          <p className="font-extrabold">Alertas de recuperação</p>
          {globalWarning && <p className="mt-1">O limite/percentual global configurado foi atingido.</p>}
          {customerWarnings.length > 0 && <p className="mt-1">{customerWarnings.length} cliente(s) atingiram o limite ou percentual de alerta individual.</p>}
          {overdue.length > 0 && <p className="mt-1">{overdue.length} recebimento(s) estão vencidos.</p>}
        </div>}
        <div className="grid gap-3 sm:grid-cols-3">
          <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-3"><p className="text-xs text-slate-400">Fiado em aberto</p><p className="mt-1 text-xl font-extrabold text-white">{formatBRL(openTotal)}</p></article>
          <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-3"><p className="text-xs text-slate-400">Limite global utilizado</p><p className="mt-1 text-xl font-extrabold text-white">{formatBRL(snapshot.globalExposure)}</p><p className="text-[10px] text-slate-500">Limite: {snapshot.settings.fiado_global_limit == null ? 'não configurado' : formatBRL(snapshot.settings.fiado_global_limit)}</p></article>
          <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-3"><p className="text-xs text-slate-400">Recebimentos vencidos</p><p className="mt-1 text-xl font-extrabold text-rose-200">{overdue.length}</p></article>
        </div>

        <form className="grid gap-3 rounded-xl border border-[#263653] bg-[#0b1120] p-4 sm:grid-cols-4" onSubmit={e => { e.preventDefault(); void runAction('finance_save_limits',{globalLimit,alertThreshold,limitPolicy},'Limites de fiado salvos.'); }}>
          <div className="sm:col-span-4"><h3 className="text-sm font-bold text-white">Limite global e alertas</h3></div>
          <label className={labelClass}>Limite global (R$)<input className={inputClass} type="number" min="0" step="0.01" value={globalLimit} onChange={e=>setGlobalLimit(e.target.value)} placeholder="Sem limite configurado"/></label>
          <label className={labelClass}>Alerta a partir de (%)<input className={inputClass} type="number" min="0" max="100" step="0.01" value={alertThreshold} onChange={e=>setAlertThreshold(e.target.value)} placeholder="Ex.: 80"/></label>
          <label className={labelClass}>Ao ultrapassar limite<select className={inputClass} value={limitPolicy} onChange={e=>setLimitPolicy(e.target.value)}><option value="alert_only">Alertar e permitir</option><option value="require_confirmation">Exigir exceção justificada</option></select></label>
          <div className="flex items-end"><button disabled={busy} className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50">Salvar limites</button></div>
        </form>

        <div className="grid gap-3 lg:grid-cols-2">
          <form className="space-y-3 rounded-xl border border-[#263653] bg-[#0b1120] p-4" onSubmit={e=>{e.preventDefault();void runAction('finance_create_customer',{name:customerName,phone:customerPhone,individualLimit,alertThreshold:customerAlert},'Cliente cadastrado.').then(ok=>{if(ok){setCustomerName('');setCustomerPhone('');setIndividualLimit('');setCustomerAlert('');}});}}>
            <h3 className="text-sm font-bold text-white">Cadastrar cliente</h3>
            <label className={labelClass}>Nome<input className={inputClass} required minLength={2} maxLength={120} value={customerName} onChange={e=>setCustomerName(e.target.value)}/></label>
            <label className={labelClass}>Telefone (opcional)<input className={inputClass} value={customerPhone} onChange={e=>setCustomerPhone(e.target.value)} placeholder="DDD + número"/></label>
            <div className="grid grid-cols-2 gap-2">
              <label className={labelClass}>Limite individual (R$)<input className={inputClass} type="number" min="0" step="0.01" value={individualLimit} onChange={e=>setIndividualLimit(e.target.value)} placeholder="Opcional"/></label>
              <label className={labelClass}>Alerta individual (%)<input className={inputClass} type="number" min="0" max="100" step="0.01" value={customerAlert} onChange={e=>setCustomerAlert(e.target.value)} placeholder="Opcional"/></label>
            </div>
            <button disabled={busy} className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-100 disabled:opacity-50">Cadastrar cliente</button>
          </form>

          <form className="space-y-3 rounded-xl border border-[#263653] bg-[#0b1120] p-4" onSubmit={e=>{e.preventDefault();void runAction('finance_create_fiado',{customerId:saleCustomer,description:saleDescription,amount:saleAmount,dueDate:saleDueDate,paymentMethod:saleMethod,overrideReason:overrideReason || null,idempotencyKey:saleIdempotencyKey},'Venda fiado registrada e incluída no Radar.').then(ok=>{if(ok){setSaleDescription('');setSaleAmount('');setOverrideReason('');setSaleIdempotencyKey(globalThis.crypto.randomUUID());}});}}>
            <h3 className="text-sm font-bold text-white">Registrar venda fiado</h3>
            <label className={labelClass}>Cliente<select className={inputClass} required value={saleCustomer} onChange={e=>{setSaleCustomer(e.target.value);setSaleIdempotencyKey(globalThis.crypto.randomUUID());}}><option value="">Selecione</option>{snapshot.customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className={labelClass}>Descrição<input className={inputClass} required minLength={2} maxLength={200} value={saleDescription} onChange={e=>{setSaleDescription(e.target.value);setSaleIdempotencyKey(globalThis.crypto.randomUUID());}} placeholder="Produto ou serviço"/></label>
            <div className="grid grid-cols-2 gap-2">
              <label className={labelClass}>Valor (R$)<input className={inputClass} required type="number" min="0.01" step="0.01" value={saleAmount} onChange={e=>{setSaleAmount(e.target.value);setSaleIdempotencyKey(globalThis.crypto.randomUUID());}}/></label>
              <label className={labelClass}>Vencimento<input className={inputClass} required type="date" value={saleDueDate} onChange={e=>{setSaleDueDate(e.target.value);setSaleIdempotencyKey(globalThis.crypto.randomUUID());}}/></label>
            </div>
            <label className={labelClass}>Forma de recebimento<select className={inputClass} value={saleMethod} onChange={e=>{setSaleMethod(e.target.value);setSaleIdempotencyKey(globalThis.crypto.randomUUID());}}>{METHODS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            {limitPolicy === 'require_confirmation' && <label className={labelClass}>Justificativa de exceção (somente se exceder o limite)<input className={inputClass} maxLength={500} value={overrideReason} onChange={e=>{setOverrideReason(e.target.value);setSaleIdempotencyKey(globalThis.crypto.randomUUID());}} placeholder="Motivo para autorizar acima do limite"/></label>}
            <button disabled={busy || snapshot.customers.length===0} className="w-full rounded-lg bg-amber-600 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50">Registrar fiado</button>
            {snapshot.customers.length===0 && <p className="text-[10px] text-amber-200">Cadastre um cliente antes de registrar o fiado.</p>}
          </form>
        </div>


        <div data-testid="fiado-customers-list" className="space-y-2 rounded-xl border border-[#263653] bg-[#0b1120] p-4">
          <h3 className="text-sm font-bold text-white">Clientes cadastrados</h3>
          {snapshot.customers.length === 0
            ? <p className="text-xs text-slate-400">Nenhum cliente cadastrado.</p>
            : snapshot.customers.map(customer => (
              <div key={customer.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#263653] py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{customer.name}</p>
                  <p className="text-[10px] text-slate-400">{customer.phone || 'Sem telefone'} · Limite {customer.individual_credit_limit == null ? 'não configurado' : formatBRL(customer.individual_credit_limit)}</p>
                </div>
                <button type="button" disabled={busy} onClick={() => {
                  setEditingCustomer(customer);
                  setEditCustomerName(customer.name);
                  setEditCustomerPhone(customer.phone || '');
                  setEditIndividualLimit(customer.individual_credit_limit == null ? '' : String(customer.individual_credit_limit));
                  setEditCustomerAlert(customer.alert_threshold_percent == null ? '' : String(customer.alert_threshold_percent));
                  setError(null);
                }} className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-50">Editar cliente</button>
              </div>
            ))}
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-bold text-white">Contas de fiado e recebimentos parciais</h3>
          {snapshot.receivables.length===0 ? <p className="rounded-lg border border-[#263653] p-3 text-xs text-slate-400">Nenhum fiado registrado nesta conta.</p> : snapshot.receivables.map(r=>{
            const open=Number(r.balance.open_balance||0);
            const reminderUrl = open > 0 ? buildManualWhatsAppReminderUrl({ phone: r.customer?.phone, customerName: r.customer?.name || 'Olá', description: r.origin_description, dueDate: formatShortDateBR(r.due_date), openBalanceLabel: formatBRL(open) }) : null;
            return <article key={r.id} className="grid gap-2 rounded-xl border border-[#263653] bg-[#0b1120] p-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0"><p className="truncate text-sm font-bold text-white">{r.customer?.name || 'Cliente'} · {r.origin_description}</p><p className="text-[10px] text-slate-400">Vencimento {formatShortDateBR(r.due_date)} · Total {formatBRL(r.amount_due)} · Recebido {formatBRL(r.balance.confirmed_gross_received)}</p><p className="text-xs font-bold text-amber-200">Saldo aberto: {formatBRL(open)}</p></div>
              <div className="flex flex-wrap items-center gap-2">{open>0 && <>
                <button type="button" onClick={()=>{setPaymentTarget(r);setPaymentAmount(String(open));setPaymentFee('0');setPaymentMethod(r.payment_method);setPaymentIdempotencyKey(globalThis.crypto.randomUUID());}} className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200">Registrar pagamento</button>
                {reminderUrl ? <a href={reminderUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200">Preparar mensagem no WhatsApp</a> : <span className="text-[10px] text-slate-500">Cadastre um telefone válido para preparar a mensagem.</span>}
              </>}</div>
              {(() => {
                const payments = paymentHistoryByReceivable.get(r.id) || [];
                return payments.length ? <div data-testid={`fiado-payment-history-${r.id}`} className="sm:col-span-2 space-y-2 rounded-lg border border-[#263653] bg-[#080e1a] p-3">
                  <h4 className="text-xs font-bold text-slate-200">Histórico de pagamentos</h4>
                  {payments.map(payment => {
                    const remaining = Number(payment.remaining_gross_amount || 0);
                    return <div key={payment.id} className="space-y-2 border-t border-[#263653] pt-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div><p className="text-xs font-semibold text-white">Pagamento {payment.status === 'confirmed' ? 'confirmado' : payment.status} · {formatShortDateBR(payment.received_at || payment.created_at)}</p>
                          <p className="text-[10px] text-slate-400">Bruto {formatBRL(payment.gross_amount_received)} · Taxa {formatBRL(Number(payment.fee_withheld || 0))} · Líquido {formatBRL(Number(payment.net_amount_received || 0))}</p>
                          {Number(payment.reversed_gross_amount || 0)>0 && <p className="text-[10px] text-amber-200">Já estornado {formatBRL(payment.reversed_gross_amount)} · Ainda reversível {formatBRL(remaining)}</p>}
                        </div>
                        {payment.status==='confirmed' && remaining>0 && <button type="button" disabled={busy} onClick={()=>{
                          setReversalTarget(payment); setReversalGrossAmount(String(remaining)); setReversalFee(String(payment.remaining_fee_amount || 0));
                          setReversalReason(''); setReversalIdempotencyKey(globalThis.crypto.randomUUID()); setError(null);
                        }} className="rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-bold text-rose-200 disabled:opacity-50">Registrar estorno</button>}
                      </div>
                      {payment.reversals.map(reversal=><div key={reversal.id} className="rounded-md bg-rose-500/5 px-3 py-2 text-[10px] text-slate-300">
                        <p className="font-semibold text-rose-200">Estorno · {formatShortDateBR(reversal.reversed_at)}</p>
                        <p>Bruto {formatBRL(reversal.gross_amount_reversed)} · Taxa {formatBRL(reversal.fee_reversed)} · Líquido {formatBRL(reversal.net_amount_reversed)}</p>
                        <p>Motivo: {reversal.reason}</p>
                      </div>)}
                    </div>;
                  })}
                </div> : null;
              })()}
            </article>;
          })}
        </div>
      </>}

      {editingCustomer && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="fiado-edit-customer-title">
        <form className="w-full max-w-md space-y-3 rounded-2xl border border-[#344663] bg-[#101a2d] p-5" onSubmit={e => {
          e.preventDefault();
          void runAction('finance_update_customer', {
            customerId: editingCustomer.id,
            name: editCustomerName,
            phone: editCustomerPhone,
            individualLimit: editIndividualLimit,
            alertThreshold: editCustomerAlert,
          }, 'Cadastro do cliente atualizado.').then(ok => { if (ok) setEditingCustomer(null); });
        }}>
          <h3 id="fiado-edit-customer-title" className="text-base font-extrabold text-white">Editar cliente</h3>
          <p className="text-xs text-slate-400">Atualiza somente o cadastro e os limites. Vendas, recebíveis e pagamentos permanecem intactos.</p>
          <label className={labelClass}>Nome<input className={inputClass} required minLength={2} maxLength={120} value={editCustomerName} onChange={e => setEditCustomerName(e.target.value)} /></label>
          <label className={labelClass}>Telefone (opcional)<input className={inputClass} value={editCustomerPhone} onChange={e => setEditCustomerPhone(e.target.value)} placeholder="DDD + número" /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className={labelClass}>Limite individual (R$)<input className={inputClass} type="number" min="0" step="0.01" value={editIndividualLimit} onChange={e => setEditIndividualLimit(e.target.value)} placeholder="Opcional" /></label>
            <label className={labelClass}>Alerta individual (%)<input className={inputClass} type="number" min="0" max="100" step="0.01" value={editCustomerAlert} onChange={e => setEditCustomerAlert(e.target.value)} placeholder="Opcional" /></label>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => setEditingCustomer(null)} className="flex-1 rounded-lg border border-[#344663] px-3 py-2 text-xs text-white disabled:opacity-50">Cancelar</button>
            <button disabled={busy} className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Salvar alterações</button>
          </div>
        </form>
      </div>}
      {reversalTarget && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="fiado-reversal-title">
        <form className="w-full max-w-md space-y-3 rounded-2xl border border-rose-500/30 bg-[#101a2d] p-5" onSubmit={e=>{e.preventDefault();void runAction('finance_reverse_payment',{paymentId:reversalTarget.id,grossAmount:reversalGrossAmount,feeReversed:reversalFee,reason:reversalReason,idempotencyKey:reversalIdempotencyKey},'Estorno compensatório registrado. O pagamento original foi preservado e o saldo atualizado.').then(ok=>{if(ok){setReversalTarget(null);setReversalGrossAmount('');setReversalFee('0');setReversalReason('');setReversalIdempotencyKey(globalThis.crypto.randomUUID());}});}}>
          <h3 id="fiado-reversal-title" className="text-base font-extrabold text-white">Registrar estorno compensatório</h3>
          <p className="text-xs text-slate-400">Original {formatBRL(reversalTarget.gross_amount_received)} · Já estornado {formatBRL(reversalTarget.reversed_gross_amount)} · Disponível {formatBRL(reversalTarget.remaining_gross_amount)}</p>
          <label className={labelClass}>Valor bruto estornado (R$)<input className={inputClass} type="number" min="0.01" max={reversalTarget.remaining_gross_amount} step="0.01" required value={reversalGrossAmount} onChange={e=>{setReversalGrossAmount(e.target.value);setReversalIdempotencyKey(globalThis.crypto.randomUUID());}} /></label>
          <label className={labelClass}>Taxa revertida (R$)<input className={inputClass} type="number" min="0" max={Math.min(Number(reversalGrossAmount||0),Number(reversalTarget.remaining_fee_amount||0))} step="0.01" required value={reversalFee} onChange={e=>{setReversalFee(e.target.value);setReversalIdempotencyKey(globalThis.crypto.randomUUID());}} /></label>
          <label className={labelClass}>Motivo do estorno<textarea className={inputClass} required minLength={3} maxLength={500} rows={3} value={reversalReason} onChange={e=>{setReversalReason(e.target.value);setReversalIdempotencyKey(globalThis.crypto.randomUUID());}} placeholder="Ex.: recebimento duplicado ou valor lançado incorretamente..." /></label>
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-[10px] text-amber-100">Altera somente o livro financeiro e a auditoria. Não devolve dinheiro nem solicita estorno ao banco, Pix, cartão ou adquirente.</p>
          <div className="flex gap-2"><button type="button" disabled={busy} onClick={()=>setReversalTarget(null)} className="flex-1 rounded-lg border border-[#344663] px-3 py-2 text-xs text-white">Cancelar</button><button disabled={busy} className="flex-1 rounded-lg bg-rose-700 px-3 py-2 text-xs font-bold text-white">Confirmar estorno</button></div>
        </form>
      </div>}
      {paymentTarget && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="fiado-payment-title">
        <form className="w-full max-w-md space-y-3 rounded-2xl border border-[#344663] bg-[#101a2d] p-5" onSubmit={e=>{e.preventDefault();void runAction('finance_confirm_payment',{receivableId:paymentTarget.id,amount:paymentAmount,feeWithheld:paymentFee,paymentMethod,idempotencyKey:paymentIdempotencyKey},'Pagamento confirmado e saldo atualizado.').then(ok=>{if(ok){setPaymentTarget(null);setPaymentIdempotencyKey(globalThis.crypto.randomUUID());}});}}>
          <h3 id="fiado-payment-title" className="text-base font-extrabold text-white">Confirmar recebimento</h3>
          <p className="text-xs text-slate-400">{paymentTarget.customer?.name} · saldo atual {formatBRL(paymentTarget.balance.open_balance)}</p>
          <label className={labelClass}>Valor recebido (R$)<input className={inputClass} type="number" min="0.01" max={paymentTarget.balance.open_balance} step="0.01" required value={paymentAmount} onChange={e=>{setPaymentAmount(e.target.value);setPaymentIdempotencyKey(globalThis.crypto.randomUUID());}}/></label>
          <label className={labelClass}>Forma do recebimento<select className={inputClass} value={paymentMethod} onChange={e=>{setPaymentMethod(e.target.value);setPaymentIdempotencyKey(globalThis.crypto.randomUUID());}}>{METHODS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
          <label className={labelClass}>Taxa descontada (R$)<input className={inputClass} type="number" min="0" step="0.01" required value={paymentFee} onChange={e=>{setPaymentFee(e.target.value);setPaymentIdempotencyKey(globalThis.crypto.randomUUID());}}/></label>
          <p className="text-[10px] text-slate-500">O valor não pode superar o saldo em aberto. O registro fica auditado.</p>
          <div className="flex gap-2"><button type="button" onClick={()=>setPaymentTarget(null)} className="flex-1 rounded-lg border border-[#344663] px-3 py-2 text-xs text-white">Cancelar</button><button disabled={busy} className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Confirmar pagamento</button></div>
        </form>
      </div>}
    </section>
  );
};
