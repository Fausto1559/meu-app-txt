import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { formatBRL, formatShortDateBR } from '../utils/financeUtils';
import { parseBankStatementFile } from '../utils/bankStatementParser';
import { parseCardStatementCsv } from '../utils/cardStatementParser';
import { buildBankCardReconciliationSuggestions } from '../utils/bankCardReconciliation';
import { getBusinessDateISO } from '../utils/businessDate';
import { buildCashFlowProjection } from '../utils/cashFlowProjection';
import { apiFetch } from '../utils/apiTransport';

type AnyRow = Record<string, any>;
type RadarSnapshot = {
  today: string;
  summary: {
    expectedReceivables: number;
    confirmedReceived: number;
    openReceivables: number;
    confirmedCardFees: number;
    openExpenses: number;
  };
  receivables: AnyRow[];
  expenses: AnyRow[];
  detectors: AnyRow[];
  occurrences: AnyRow[];
  actions: AnyRow[];
  promises: AnyRow[];
  schedules: AnyRow[];
  machines: AnyRow[];
  bankStatementImports: AnyRow[];
  bankStatementLines: AnyRow[];
  cardContractRates: AnyRow[];
  cardStatementImports: AnyRow[];
  cardStatementOperations: AnyRow[];
  proven: {
    recovered: number;
    confirmedSavings: number;
    avoidedLoss: number;
    total: number;
    note: string;
  };
};

const METHODS = [
  ['pix', 'Pix'],
  ['credito_vista', 'Crédito'],
  ['credito_parcelado', 'Crédito parcelado'],
  ['debito', 'Débito'],
  ['dinheiro', 'Dinheiro'],
  ['boleto', 'Boleto'],
  ['transferencia', 'Transferência'],
] as const;

const ACTION_STATUSES = [
  ['to_do', 'A fazer'],
  ['in_progress', 'Em andamento'],
  ['waiting_third_party', 'Aguardando terceiro'],
  ['waiting_confirmation', 'Aguardando confirmação'],
  ['canceled', 'Cancelada'],
  ['not_executable', 'Não executável'],
] as const;

const RESULT_TYPES = [
  ['recovered_value', 'Valor recuperado'],
  ['confirmed_saving', 'Economia confirmada'],
  ['avoided_loss_with_evidence', 'Perda evitada com evidência'],
  ['non_financial', 'Resultado não financeiro'],
] as const;

const panelClass = 'rounded-xl border border-[#263653] bg-[#0b1120] p-4';
const inputClass = 'w-full rounded-lg border border-[#344663] bg-[#111a2e] px-3 py-2 text-sm text-white outline-none focus:border-emerald-400';
const labelClass = 'block space-y-1 text-xs font-semibold text-slate-300';
const buttonClass = 'rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/20 disabled:opacity-50';
const secondaryButtonClass = 'rounded-lg border border-[#344663] px-3 py-2 text-xs font-bold text-slate-200 hover:bg-[#17233d] disabled:opacity-50';

function makeKey() {
  return globalThis.crypto.randomUUID();
}

async function sha256(file: File): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
}

function moneyText(value: unknown) {
  return formatBRL(Number(value || 0));
}

export const FinancialRadarPanel: React.FC<{ userId: string }> = ({ userId }) => {
  const [snapshot, setSnapshot] = useState<RadarSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const bankCardSuggestions = useMemo(
    () => buildBankCardReconciliationSuggestions(
      snapshot?.bankStatementLines ?? [],
      snapshot?.cardStatementOperations ?? [],
    ),
    [snapshot],
  );

  const request = useCallback(async (method: 'GET' | 'POST', body?: AnyRow) => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !data.session?.access_token || data.session.user.id !== userId) {
      throw new Error('Sessão inválida. Entre novamente para consultar o Radar financeiro.');
    }
    const response = await apiFetch('/api/billing/status?resource=finance-radar', {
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
      setSnapshot(payload as RadarSnapshot);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao consultar o Radar financeiro.');
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => { void refresh(); }, [refresh, refreshVersion]);

  const runAction = async (action: string, fields: AnyRow, success: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await request('POST', { action, ...fields });
      setNotice(success);
      setRefreshVersion((value) => value + 1);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const uploadEvidence = async (file: File, entityType: 'per_occurrence' | 'expense', entityId: string) => {
    if (!file || file.size <= 0 || file.size > 10 * 1024 * 1024) {
      throw new Error('O comprovante deve ter até 10 MB.');
    }
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Use comprovante PDF, JPG, PNG ou WebP.');
    }
    const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const storagePath = userId + '/' + globalThis.crypto.randomUUID() + '.' + extension;
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session?.access_token || sessionData.session.user.id !== userId) {
      throw new Error('Sessão inválida para enviar o comprovante.');
    }
    const stored = await supabase.storage.from('copiloto-evidencias').upload(storagePath, file, {
      upsert: false,
      contentType: file.type,
      cacheControl: '3600',
    });
    if (stored.error) throw new Error('Falha ao armazenar o comprovante: ' + stored.error.message);

    try {
      const digest = await sha256(file);
      const response = await apiFetch('/api/billing/status', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + sessionData.session.access_token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'finance_register_evidence',
          storagePath,
          fileName: file.name,
          mimeType: file.type,
          fileSize: file.size,
          sha256: digest,
          entityType,
          entityId,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(payload.error || 'Não foi possível validar o comprovante.');
      return payload.evidence as { id: string; file_name: string };
    } catch (cause) {
      // Remove an upload that failed server-side verification to avoid orphaned private files.
      await supabase.storage.from('copiloto-evidencias').remove([storagePath]).catch(() => undefined);
      throw cause;
    }
  };

  const overdueReceivables = useMemo(() => snapshot?.receivables.filter((row) =>
    row.status === 'open' && row.due_date < (snapshot.today || getBusinessDateISO()) && Number(row.balance?.open_balance || 0) > 0
  ) || [], [snapshot]);

  const cashFlowProjection = useMemo(() => {
    if (!snapshot) return null;
    return buildCashFlowProjection(
      snapshot.receivables,
      snapshot.expenses,
      snapshot.today || getBusinessDateISO(),
    );
  }, [snapshot]);

  const cardAuditSummary = useMemo(() => {
    const operations = snapshot?.cardStatementOperations || [];
    const overcharges = operations.filter((row: AnyRow) =>
      row.comparison_status === 'overcharged' && Number(row.fee_difference || 0) > 0
    );
    return {
      count: overcharges.length,
      amount: overcharges.reduce((sum: number, row: AnyRow) => sum + Number(row.fee_difference || 0), 0),
      missingContracts: operations.filter((row: AnyRow) => row.comparison_status === 'contract_missing').length,
    };
  }, [snapshot]);

  const importBankStatement = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form=event.currentTarget;
    const data=new FormData(form);
    const file=data.get('statement') as File|null;
    if(!file||file.size===0){setError('Selecione um extrato CSV ou OFX.');return;}
    try{
      if(file.size>2*1024*1024)throw new Error('O extrato deve ter até 2 MB.');
      const content=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('Não foi possível ler o arquivo do extrato.'));
        reader.onerror=()=>reject(reader.error||new Error('Falha na leitura do extrato.'));
        reader.readAsText(file,'UTF-8');
      });
      const bytes=new TextEncoder().encode(content);
      const preview=parseBankStatementFile(file.name,content,bytes.length);
      let binary='';
      for(let offset=0;offset<bytes.length;offset+=0x8000){
        binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
      }
      const contentBase64=btoa(binary);
      const ok=await runAction('finance_import_bank_statement',{
        fileName:file.name,
        fileSize:file.size,
        contentBase64,
      },`Extrato importado: ${preview.lines.length} lançamento(s) lido(s). Revise antes de conciliar.`);
      if(ok)form.reset();
    }catch(cause){
      setError(cause instanceof Error?cause.message:'Não foi possível ler o extrato.');
    }
  };


  const saveCardContractRate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form=event.currentTarget;
    const data=new FormData(form);
    const ok=await runAction('finance_upsert_card_contract_rate',{
      machineKey:String(data.get('machineName')||'').trim(),
      machineName:String(data.get('machineName')||'').trim(),
      paymentMethod:String(data.get('paymentMethod')||''),
      installmentCount:Number(data.get('installmentCount')||1),
      contractedRatePercent:String(data.get('contractedRatePercent')||''),
      fixedFeeAmount:String(data.get('fixedFeeAmount')||'0'),
      validFrom:String(data.get('validFrom')||''),
      validUntil:String(data.get('validUntil')||'')||null,
      evidenceNote:String(data.get('evidenceNote')||''),
    },'Taxa contratada salva com vigência. A próxima importação usará essa condição.');
    if(ok)form.reset();
  };

  const importCardStatement = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form=event.currentTarget;
    const data=new FormData(form);
    const file=data.get('cardStatement') as File|null;
    if(!file||file.size===0){setError('Selecione o CSV de operações da maquininha.');return;}
    try{
      if(file.size>2*1024*1024)throw new Error('O CSV da maquininha deve ter até 2 MB.');
      const content=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('Não foi possível ler o CSV da maquininha.'));
        reader.onerror=()=>reject(reader.error||new Error('Falha na leitura do CSV da maquininha.'));
        reader.readAsText(file,'UTF-8');
      });
      const bytes=new TextEncoder().encode(content);
      const operations=parseCardStatementCsv(file.name,content,bytes.length);
      let binary='';
      for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
      const ok=await runAction('finance_import_card_statement',{
        fileName:file.name,fileSize:file.size,contentBase64:btoa(binary),
      },'Extrato da maquininha importado: '+operations.length+' operação(ões) analisada(s) individualmente.');
      if(ok)form.reset();
    }catch(cause){
      setError(cause instanceof Error?cause.message:'Não foi possível interpretar o extrato da maquininha.');
    }
  };

  const reconcileStatementLine = async (event: React.FormEvent<HTMLFormElement>,line:AnyRow) => {
    event.preventDefault();
    const form=event.currentTarget;
    const data=new FormData(form);
    const targetId=String(data.get('targetId')||'');
    const targetType=line.direction==='credit'?'receivable':'expense';
    const grossAmountReceived=String(data.get('grossAmountReceived')||line.amount);
    const feeWithheld=String(data.get('feeWithheld')||'0');
    if(!targetId){setError('Selecione o recebível ou a despesa correspondente.');return;}
    const ok=await runAction('finance_reconcile_bank_statement_line',{
      lineId:line.id,targetType,targetId,
      grossAmountReceived:targetType==='receivable'?grossAmountReceived:null,
      feeWithheld:targetType==='receivable'?feeWithheld:'0',
    },'Lançamento conciliado e pagamento financeiro registrado.');
    if(ok)form.reset();
  };

  const ignoreStatementLine = async (line:AnyRow) => {
    const reason=window.prompt('Informe por que este lançamento do extrato será ignorado:');
    if(!reason?.trim())return;
    await runAction('finance_ignore_bank_statement_line',{
      lineId:line.id,reason:reason.trim(),
    },'Lançamento ignorado com justificativa.');
  };

  const createExpectedReceivable = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await runAction('finance_create_expected_receivable', {
      receivableType: String(data.get('receivableType') || 'pix_pending'),
      payerLabel: String(data.get('payerLabel') || ''),
      paymentMethod: String(data.get('paymentMethod') || 'pix'),
      description: String(data.get('description') || ''),
      amountDue: String(data.get('amountDue') || ''),
      feeEstimated: String(data.get('feeEstimated') || '0'),
      dueDate: String(data.get('dueDate') || ''),
      machineId: null,
      idempotencyKey: makeKey(),
    }, 'Recebível previsto registrado.');
    if (ok) form.reset();
  };

  const createExpense = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await runAction('finance_create_expense', {
      description: String(data.get('description') || ''),
      category: String(data.get('category') || ''),
      supplierName: String(data.get('supplierName') || ''),
      amount: String(data.get('amount') || ''),
      competenceDate: String(data.get('competenceDate') || ''),
      dueDate: String(data.get('dueDate') || ''),
      status: 'open',
      idempotencyKey: makeKey(),
    }, 'Despesa registrada.');
    if (ok) form.reset();
  };

  const createActionFromDetector = (detector: AnyRow) => runAction('finance_create_per_action', {
    category: detector.category,
    title: detector.label + ' · revisar evidência',
    limitation: detector.evidenceBasis,
    estimatedAmount: detector.observedAmount,
    actionTitle: 'Validar e tratar: ' + detector.label,
    description: detector.guidance,
    nextStep: detector.guidance,
    sourceType: 'detector_' + detector.category,
    sourceId: null,
    dueAt: null,
    idempotencyKey: makeKey(),
  }, 'Ação criada na Central de Ações P.E.R.');

  const handleResult = async (
    event: React.FormEvent<HTMLFormElement>,
    actionRow: AnyRow,
  ) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const resultType = String(data.get('resultType') || 'non_financial');
    const amount = String(data.get('amount') || '');
    const file = data.get('evidence') as File | null;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let evidenceFileId: string | null = null;
      if (resultType !== 'non_financial') {
        if (!file || file.size === 0) throw new Error('Anexe comprovante para registrar resultado financeiro.');
        const uploaded = await uploadEvidence(file, 'per_occurrence', actionRow.occurrence_id);
        evidenceFileId = uploaded.id;
      }
      await request('POST', {
        action: 'finance_record_per_result',
        occurrenceId: actionRow.occurrence_id,
        actionId: actionRow.id,
        resultType,
        amount: resultType === 'non_financial' ? null : amount,
        evidenceFileId,
        confirmationNotes: String(data.get('confirmationNotes') || ''),
        idempotencyKey: makeKey(),
      });
      setNotice(resultType === 'non_financial' ? 'Resultado não financeiro registrado.' : 'Resultado financeiro registrado com comprovante.');
      setRefreshVersion((value) => value + 1);
      form.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível registrar o resultado.');
    } finally {
      setBusy(false);
    }
  };

  const renderReceivable = (row: AnyRow) => {
    const openBalance = Number(row.balance?.open_balance || 0);
    const name = row.customer?.name || row.payer_label || 'Pagador não identificado';
    return (
      <article key={row.id} className="rounded-xl border border-[#263653] bg-[#101a2d] p-3 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-white">{name} · {row.origin_description}</p>
            <p className="mt-1 text-[11px] text-slate-400">
              {row.legacy_cashbook ? 'Lançamento do painel principal' : row.receivable_type === 'customer_credit' ? 'Fiado' : row.receivable_type === 'card_settlement' ? 'Repasse de cartão' : row.receivable_type === 'pix_pending' ? 'Pix previsto' : 'Outro recebível'}
              {' · Vencimento '}{formatShortDateBR(row.due_date)}{' · '}{row.payment_method}
            </p>
          </div>
          <span className="rounded-md border border-amber-500/30 px-2 py-1 text-[11px] font-bold text-amber-200">Saldo {moneyText(openBalance)}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div><p className="text-slate-500">Previsto bruto</p><strong className="text-white">{moneyText(row.amount_due)}</strong></div>
          <div><p className="text-slate-500">Taxa prevista</p><strong className="text-white">{moneyText(row.fee_estimated)}</strong></div>
          <div><p className="text-slate-500">Líquido previsto</p><strong className="text-white">{moneyText(row.net_estimated)}</strong></div>
          <div><p className="text-slate-500">Recebido confirmado</p><strong className="text-emerald-200">{moneyText(row.balance?.confirmed_gross_received)}</strong></div>
        </div>
        {row.payments?.length > 0 && (
          <div className="border-t border-[#263653] pt-2 space-y-1">
            <p className="text-[11px] font-bold text-slate-300">Recebimentos registrados</p>
            {row.payments.map((payment: AnyRow) => (
              <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>{formatShortDateBR(String(payment.received_at || '').slice(0, 10))} · {payment.status} · taxa {moneyText(payment.fee_withheld)}</span>
                <span className="font-bold text-white">{moneyText(payment.gross_amount_received)}</span>
                {payment.status === 'confirmed' && (
                  <button type="button" disabled={busy} className={secondaryButtonClass} onClick={() => {
                    const reason = window.prompt('Motivo do estorno:');
                    if (!reason?.trim()) return;
                    const amount = window.prompt('Valor bruto a estornar (R$):', String(payment.gross_amount_received));
                    if (!amount) return;
                    void runAction('finance_reverse_receivable_payment', {
                      paymentId: payment.id, grossAmount: amount, feeReversed: '0', reason: reason.trim(), idempotencyKey: makeKey(),
                    }, 'Estorno registrado de forma compensatória.');
                  }}>Estornar</button>
                )}
              </div>
            ))}
          </div>
        )}
        {openBalance > 0 && !row.legacy_cashbook && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-2 border-t border-[#263653] pt-3">
            <form className="space-y-2 rounded-lg bg-[#0b1120] p-3" onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              void runAction('finance_confirm_receivable_discount', {
                receivableId: row.id,
                amount: String(data.get('amount') || ''),
                reason: String(data.get('reason') || ''),
                idempotencyKey: makeKey(),
              }, 'Desconto registrado e auditado; não foi contado como dinheiro recebido.').then((ok) => { if (ok) form.reset(); });
            }}>
              <h4 className="text-xs font-bold text-amber-200">Registrar desconto autorizado</h4>
              <label className={labelClass}>Desconto (R$)<input name="amount" className={inputClass} type="number" min="0.01" max={openBalance} step="0.01" required/></label>
              <label className={labelClass}>Motivo<input name="reason" className={inputClass} minLength={3} maxLength={500} required/></label>
              <button className={secondaryButtonClass} disabled={busy}>Confirmar desconto</button>
            </form>
            <form className="space-y-2 rounded-lg bg-[#0b1120] p-3" onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              void runAction('finance_confirm_payment', {
                receivableId: row.id,
                amount: String(data.get('amount') || ''),
                feeWithheld: String(data.get('fee') || '0'),
                paymentMethod: String(data.get('method') || row.payment_method),
                idempotencyKey: makeKey(),
              }, 'Recebimento confirmado e saldo recalculado.').then((ok) => { if (ok) form.reset(); });
            }}>
              <h4 className="text-xs font-bold text-emerald-200">Registrar recebimento parcial</h4>
              <label className={labelClass}>Valor recebido (R$)<input className={inputClass} name="amount" type="number" min="0.01" max={openBalance} step="0.01" required/></label>
              <label className={labelClass}>Taxa retida (R$)<input className={inputClass} name="fee" type="number" min="0" defaultValue="0" step="0.01"/></label>
              <label className={labelClass}>Forma<select className={inputClass} name="method" defaultValue={row.payment_method}>{METHODS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
              <button className={buttonClass} disabled={busy}>Confirmar recebimento</button>
            </form>
            {row.customer_id && (
              <form className="space-y-2 rounded-lg bg-[#0b1120] p-3" onSubmit={(event) => {
                event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
                void runAction('finance_create_payment_promise', {
                  receivableId: row.id, promisedAmount: String(data.get('amount') || ''), promisedDate: String(data.get('date') || ''),
                  sourceChannel: String(data.get('channel') || 'whatsapp'), notes: String(data.get('notes') || ''), idempotencyKey: makeKey(),
                }, 'Promessa de pagamento registrada.').then((ok) => { if (ok) form.reset(); });
              }}>
                <h4 className="text-xs font-bold text-amber-200">Registrar promessa</h4>
                <label className={labelClass}>Valor prometido (R$)<input name="amount" className={inputClass} type="number" min="0.01" max={openBalance} step="0.01" defaultValue={openBalance} required/></label>
                <label className={labelClass}>Data prometida<input name="date" className={inputClass} type="date" min={snapshot?.today || getBusinessDateISO()} required/></label>
                <label className={labelClass}>Canal<select name="channel" className={inputClass}><option value="whatsapp">WhatsApp</option><option value="phone">Telefone</option><option value="email">E-mail</option><option value="sms">SMS</option></select></label>
                <label className={labelClass}>Observação<input name="notes" className={inputClass} maxLength={500}/></label>
                <button className={secondaryButtonClass} disabled={busy}>Salvar promessa</button>
              </form>
            )}
            {row.customer_id && (
              <form className="space-y-2 rounded-lg bg-[#0b1120] p-3" onSubmit={(event) => {
                event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
                const scheduledInput = String(data.get('dateTime') || '');
                const scheduledDate = new Date(scheduledInput);
                if (!Number.isFinite(scheduledDate.getTime())) { setError('Informe uma data e hora válidas.'); return; }
                const scheduledAt = scheduledDate.toISOString();
                void runAction('finance_schedule_collection', {
                  receivableId: row.id, scheduledAt, channel: String(data.get('channel') || 'whatsapp_manual'),
                  messagePreview: String(data.get('message') || 'Lembrete de recebimento.'), idempotencyKey: makeKey(),
                }, 'Lembrete registrado. Nenhuma mensagem foi enviada automaticamente.').then((ok) => { if (ok) form.reset(); });
              }}>
                <h4 className="text-xs font-bold text-sky-200">Agendar lembrete manual</h4>
                <p className="text-[10px] text-slate-500">Este registro guarda somente a tarefa e o texto sugerido. O aplicativo não envia mensagens nem integra provedores de cobrança; o empreendedor realiza o contato manualmente pelo canal escolhido.</p>
                <label className={labelClass}>Data e hora<input name="dateTime" className={inputClass} type="datetime-local" required min={(() => { const d=new Date(Date.now()+60000); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16); })()}/></label>
                <label className={labelClass}>Canal<select name="channel" className={inputClass}><option value="whatsapp_manual">WhatsApp manual</option><option value="phone">Telefone</option><option value="email">E-mail (manual)</option><option value="sms">SMS (manual)</option></select></label>
                <label className={labelClass}>Mensagem sugerida<textarea name="message" className={inputClass} rows={2} maxLength={2000} defaultValue={'Olá! Passando para lembrar do pagamento de ' + moneyText(openBalance) + '.'}/></label>
                <button className={secondaryButtonClass} disabled={busy}>Agendar lembrete</button>
              </form>
            )}
          </div>
        )}
        {(row.promises?.length > 0 || row.schedules?.length > 0) && (
          <div className="border-t border-[#263653] pt-2 text-[11px] text-slate-400 space-y-1">
            {row.promises?.map((promise: AnyRow) => (
              <div key={promise.id} className="flex flex-wrap items-center gap-2">
                <span>Promessa: {moneyText(promise.promised_amount)} em {formatShortDateBR(promise.promised_date)} · {promise.status}</span>
                {['registered','overdue'].includes(promise.status) && (
                  <>
                    <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => {
                      const notes = window.prompt('Observação da renegociação:', promise.notes || '');
                      if (notes === null) return;
                      void runAction('finance_update_payment_promise', {
                        promiseId: promise.id, status: 'renegotiated', notes, 
                      }, 'Promessa marcada como renegociada.');
                    }}>Renegociar</button>
                    <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => {
                      const notes = window.prompt('Motivo do cancelamento da promessa:');
                      if (!notes?.trim()) return;
                      void runAction('finance_update_payment_promise', {
                        promiseId: promise.id, status: 'canceled', notes: notes.trim(),
                      }, 'Promessa cancelada.');
                    }}>Cancelar promessa</button>
                  </>
                )}
                {promise.status === 'fulfilled' && <span className="text-emerald-300">Recebível totalmente liquidado</span>}
              </div>
            ))}
            {row.schedules?.map((schedule: AnyRow) => (
              <p key={schedule.id} className="flex flex-wrap items-center gap-2">
                Lembrete: {formatShortDateBR(String(schedule.scheduled_at).slice(0,10))} · {schedule.status} · {schedule.channel}
                {schedule.status==='scheduled' && <button type="button" className={secondaryButtonClass} disabled={busy} onClick={()=>void runAction('finance_update_collection_schedule',{scheduleId:schedule.id,status:'canceled'},'Lembrete cancelado.')}>Cancelar</button>}
                {schedule.status==='scheduled' && <button type="button" className={secondaryButtonClass} disabled={busy} onClick={()=>void runAction('finance_update_collection_schedule',{scheduleId:schedule.id,status:'completed'},'Envio marcado como confirmado pelo usuário.')}>Confirmar envio manual</button>}
              </p>
            ))}
          </div>
        )}
      </article>
    );
  };

  return (
    <section id="per-monitorar-radar" data-testid="financial-radar-panel" className="space-y-4 rounded-2xl border border-sky-500/30 bg-[#101a2d] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-sky-300">Radar de Recebimentos · Central P.E.R.</p>
          <h2 className="mt-1 text-lg font-extrabold text-white">Previsto, recebido e recuperar agora</h2>
          <p className="mt-1 text-xs text-slate-400">Pix, cartão, fiado, despesas, promessas e ações. Valores recuperados só contam com comprovante validado.</p>
        </div>
        <button type="button" className={secondaryButtonClass} onClick={() => void refresh()} disabled={loading || busy}>Atualizar</button>
      </div>

      {error && <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">{notice}</p>}
      {loading && <p role="status" className="text-xs text-slate-400">Carregando dados financeiros da conta…</p>}

      {snapshot && <>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          {[
            ['Recebíveis previstos',snapshot.summary.expectedReceivables],
            ['Recebido confirmado',snapshot.summary.confirmedReceived],
            ['Saldo a receber',snapshot.summary.openReceivables],
            ['Taxas de cartão confirmadas',snapshot.summary.confirmedCardFees],
            ['Despesas em aberto',snapshot.summary.openExpenses],
          ].map(([label,value])=>(
            <article key={String(label)} className="rounded-xl border border-[#263653] bg-[#0b1120] p-3">
              <p className="text-[10px] text-slate-400">{label}</p><p className="mt-1 text-base font-extrabold text-white">{moneyText(value)}</p>
            </article>
          ))}
        </div>

        {cashFlowProjection && (
          <section data-testid="cash-flow-projection" className="space-y-3 rounded-xl border border-sky-500/20 bg-[#0b1120] p-3">
            <div>
              <h3 className="text-sm font-bold text-white">Projeção de movimentação · próximos 30 dias</h3>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                Entradas e saídas em aberto, agrupadas pelo vencimento e pelo saldo ainda não liquidado. Não é saldo bancário: não inclui saldo inicial, movimentações ainda não cadastradas nem integração bancária automática.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {cashFlowProjection.buckets.map((bucket) => (
                <article key={bucket.index} className="rounded-lg border border-[#263653] bg-[#101a2d] p-3">
                  <p className="text-[11px] font-bold text-slate-200">
                    {formatShortDateBR(bucket.startDate)} a {formatShortDateBR(bucket.endDate)}
                  </p>
                  <div className="mt-2 space-y-1 text-[11px]">
                    <p className="flex justify-between gap-2"><span className="text-slate-400">Entradas previstas</span><strong className="text-emerald-200">{moneyText(bucket.inflows)}</strong></p>
                    <p className="flex justify-between gap-2"><span className="text-slate-400">Saídas previstas</span><strong className="text-rose-200">{moneyText(bucket.outflows)}</strong></p>
                    <p className="flex justify-between gap-2 border-t border-[#263653] pt-1"><span className="text-slate-300">Movimento líquido</span><strong className={bucket.net >= 0 ? 'text-emerald-200' : 'text-rose-200'}>{moneyText(bucket.net)}</strong></p>
                  </div>
                </article>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#101a2d] px-3 py-2 text-xs">
              <span className="text-slate-300">Total previsto no período · entradas menos saídas</span>
              <strong className={cashFlowProjection.totalNet >= 0 ? 'text-emerald-200' : 'text-rose-200'}>{moneyText(cashFlowProjection.totalNet)}</strong>
            </div>
            <p className="text-[10px] text-slate-500">Contas vencidas antes de hoje permanecem sinalizadas na lista de pendências; não são deslocadas artificialmente para uma data futura.</p>
          </section>
        )}

        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
          <p className="text-xs font-bold text-emerald-200">Resultados comprovados</p>
          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div><p className="text-slate-400">Recuperado</p><strong className="text-white">{moneyText(snapshot.proven.recovered)}</strong></div>
            <div><p className="text-slate-400">Economia confirmada</p><strong className="text-white">{moneyText(snapshot.proven.confirmedSavings)}</strong></div>
            <div><p className="text-slate-400">Perda evitada</p><strong className="text-white">{moneyText(snapshot.proven.avoidedLoss)}</strong></div>
            <div><p className="text-slate-400">Total comprovado</p><strong className="text-white">{moneyText(snapshot.proven.total)}</strong></div>
          </div>
          <p className="mt-2 text-[10px] text-slate-500">{snapshot.proven.note}</p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <form className={panelClass + ' space-y-3'} onSubmit={createExpectedReceivable}>
            <h3 className="text-sm font-bold text-white">Cadastrar recebível previsto · Pix ou cartão</h3>
            <div className="grid grid-cols-2 gap-2">
              <label className={labelClass}>Tipo<select name="receivableType" className={inputClass}><option value="pix_pending">Pix previsto</option><option value="card_settlement">Repasse de cartão</option><option value="other">Outro</option></select></label>
              <label className={labelClass}>Forma<select name="paymentMethod" className={inputClass} defaultValue="pix">{METHODS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            </div>
            <label className={labelClass}>Pagador ou operadora<input name="payerLabel" className={inputClass} maxLength={160} placeholder="Nome do cliente ou adquirente"/></label>
            <label className={labelClass}>Descrição<input name="description" className={inputClass} required minLength={2} maxLength={200} placeholder="Ex.: Repasse lote de cartão"/></label>
            <div className="grid grid-cols-3 gap-2">
              <label className={labelClass}>Bruto (R$)<input name="amountDue" className={inputClass} type="number" required min="0.01" step="0.01"/></label>
              <label className={labelClass}>Taxa (R$)<input name="feeEstimated" className={inputClass} type="number" min="0" step="0.01" defaultValue="0"/></label>
              <label className={labelClass}>Previsão<input name="dueDate" className={inputClass} type="date" required/></label>
            </div>
            <button className={buttonClass} disabled={busy}>Salvar recebível previsto</button>
            <p className="text-[10px] text-slate-500">Sem integração bancária ativa: o registro é manual e não representa conciliação automática.</p>
          </form>

          <form className={panelClass + ' space-y-3'} onSubmit={createExpense}>
            <h3 className="text-sm font-bold text-white">Cadastrar despesa para monitoramento</h3>
            <label className={labelClass}>Descrição<input name="description" className={inputClass} required maxLength={200}/></label>
            <div className="grid grid-cols-2 gap-2">
              <label className={labelClass}>Categoria<input name="category" className={inputClass} maxLength={80} placeholder="Ex.: tarifas bancárias"/></label>
              <label className={labelClass}>Fornecedor<input name="supplierName" className={inputClass} maxLength={160}/></label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className={labelClass}>Valor (R$)<input name="amount" className={inputClass} type="number" min="0.01" step="0.01" required/></label>
              <label className={labelClass}>Competência<input name="competenceDate" className={inputClass} type="date"/></label>
              <label className={labelClass}>Vencimento<input name="dueDate" className={inputClass} type="date"/></label>
            </div>
            <button className={buttonClass} disabled={busy}>Salvar despesa</button>
          </form>
        </div>


        <section id="per-card-fee-audit" data-testid="card-fee-audit" className="space-y-3 rounded-xl border border-emerald-500/20 bg-[#0b1120] p-3">
          <div>
            <h3 className="text-sm font-bold text-white">Taxas da maquininha · contrato versus operação real</h3>
            <p className="mt-1 text-[10px] text-slate-400">Sem Open Finance e sem conexão paga. Você pode cadastrar manualmente a taxa de cada operadora e importar o CSV de cada adquirente, em separado. O cadastro da taxa é opcional: importe primeiro, se preferir. As operações sem condição cadastrada ficam identificadas como “Contrato ausente”, sem estimativa de excesso; ao cadastrar a taxa depois, o sistema recalcula a comparação do histórico.</p>
            <p className="mt-1 text-[10px] text-slate-500">O histórico importado é carregado em páginas sucessivas e os indicadores consideram todas as operações registradas nesta conta. Cada arquivo CSV pode conter até 1.000 operações; importe os períodos seguintes em arquivos adicionais.</p>
            <p className="mt-2 text-[11px] text-slate-300">Excedente para conferência: <strong className="text-amber-200">{moneyText(cardAuditSummary.amount)}</strong> em {cardAuditSummary.count} operação(ões) acima do contrato. {cardAuditSummary.missingContracts} operação(ões) sem condição contratual correspondente. Esses valores são alertas de conferência, não dinheiro recuperado.</p>
          </div>
          <form className="space-y-2 rounded-lg border border-[#263653] p-3" onSubmit={saveCardContractRate}>
            <h4 className="text-xs font-bold text-emerald-200">Cadastrar condição contratada</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className={labelClass}>Operadora (nome exatamente como aparece no CSV)<input name="machineName" className={inputClass} required maxLength={120} placeholder="Ex.: Stone"/></label>
              <label className={labelClass}>Modalidade<select name="paymentMethod" className={inputClass}><option value="debito">Débito</option><option value="credito_vista">Crédito à vista</option><option value="credito_parcelado">Crédito parcelado</option></select></label>
              <label className={labelClass}>Número de parcelas<input name="installmentCount" className={inputClass} type="number" min="1" max="12" defaultValue="1" required/></label>
              <label className={labelClass}>Taxa contratada (%)<input name="contractedRatePercent" className={inputClass} type="number" min="0" max="100" step="0.0001" required placeholder="Ex.: 1,39"/></label>
              <label className={labelClass}>Tarifa fixa por operação (R$)<input name="fixedFeeAmount" className={inputClass} type="number" min="0" step="0.01" defaultValue="0" required/></label>
              <label className={labelClass}>Vigente desde<input name="validFrom" className={inputClass} type="date" required/></label>
              <label className={labelClass}>Vigente até<input name="validUntil" className={inputClass} type="date"/></label>
              <label className={labelClass}>Referência do contrato / observação<input name="evidenceNote" className={inputClass} maxLength={500} placeholder="Ex.: proposta comercial, aditivo ou protocolo"/></label>
            </div>
            <p className="text-[10px] text-slate-500">O nome informado identifica a operadora e deve ser igual ao campo Maquininha do CSV. Cadastre uma condição para cada modalidade, quantidade de parcelas e período de vigência. Não use taxas simuladas como se fossem contratuais.</p>
            <button className={buttonClass} disabled={busy}>Salvar taxa contratada</button>
          </form>
          <form className="flex flex-wrap items-end gap-2 border-t border-[#263653] pt-3" onSubmit={importCardStatement}>
            <label className={labelClass+" min-w-[240px] flex-1"}>CSV de operações da maquininha<input name="cardStatement" className={inputClass} type="file" accept=".csv,text/csv" required/></label>
            <button className={buttonClass} disabled={busy||loading}>Importar e comparar operação por operação</button>
          </form>
          <p className="text-[10px] text-slate-500">Colunas obrigatórias: data, maquininha, NSU/referência, forma, parcelas, bruto, taxa efetivamente cobrada e líquido. Bruto − taxa deve ser igual ao líquido em cada linha.</p>
          {snapshot.cardContractRates?.length>0&&<div className="border-t border-[#263653] pt-2 space-y-1">
            <h4 className="text-xs font-bold text-slate-300">Taxas contratuais cadastradas</h4>
            {snapshot.cardContractRates.map((rate:AnyRow)=><p key={rate.id} className="text-[10px] text-slate-400">{rate.machine_name} · {rate.payment_method} · {rate.installment_count}x · contrato {Number(rate.contracted_rate_percent).toFixed(4)}% + {moneyText(rate.fixed_fee_amount)} · vigência {formatShortDateBR(rate.valid_from)} a {rate.valid_until?formatShortDateBR(rate.valid_until):'atual'}</p>)}
          </div>}
          {snapshot.cardStatementImports?.length>0&&<div className="border-t border-[#263653] pt-2 space-y-1">
            <h4 className="text-xs font-bold text-slate-300">Extratos de adquirentes importados</h4>
            {snapshot.cardStatementImports.slice(0,5).map((item:AnyRow)=><p key={item.id} className="text-[10px] text-slate-400">{item.file_name} · {item.rows_inserted} operação(ões) nova(s) · {item.duplicates_count} duplicada(s) · {formatShortDateBR(String(item.imported_at).slice(0,10))}</p>)}
          </div>}
          {snapshot.cardStatementOperations?.length>0&&<div className="overflow-x-auto border-t border-[#263653] pt-2">
            <h4 className="mb-2 text-xs font-bold text-slate-300">Auditoria por operação real</h4>
            <table className="w-full text-left text-[10px] text-slate-300">
              <thead><tr><th className="p-2">Data / NSU</th><th className="p-2">Máquina</th><th className="p-2">Modalidade</th><th className="p-2">Bruto</th><th className="p-2">Taxa cobrada</th><th className="p-2">Taxa efetiva</th><th className="p-2">Contrato</th><th className="p-2">Diferença</th><th className="p-2">Resultado</th></tr></thead>
              <tbody>{snapshot.cardStatementOperations.map((op:AnyRow)=><tr key={op.id} className="border-t border-[#263653]">
                <td className="p-2">{formatShortDateBR(op.transaction_date)}<br/>{op.external_reference}</td>
                <td className="p-2">{op.machine_name}</td><td className="p-2">{op.payment_method} · {op.installment_count}x</td>
                <td className="p-2">{moneyText(op.gross_amount)}</td><td className="p-2">{moneyText(op.fee_amount)}</td>
                <td className="p-2">{Number(op.effective_rate_percent).toFixed(4)}%</td>
                <td className="p-2">{op.contracted_rate_percent==null?'Não cadastrado':Number(op.contracted_rate_percent).toFixed(4)+'%'}</td>
                <td className="p-2">{op.fee_difference==null?'—':moneyText(op.fee_difference)}</td>
                <td className="p-2">{op.comparison_status==='overcharged'?'Acima do contrato':op.comparison_status==='within_contract'?'Conforme':op.comparison_status==='below_contract'?'Abaixo do contrato':'Contrato ausente'}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>

        <section id="per-bank-statement" data-testid="bank-statement-reconciliation" className="space-y-3 rounded-xl border border-sky-500/20 bg-[#0b1120] p-3">
          <div>
            <h3 className="text-sm font-bold text-white">Importar extrato bancário · CSV ou OFX</h3>
            <p className="mt-1 text-[10px] text-slate-400">Até 2 MB e 1.000 lançamentos. O arquivo é processado no servidor; duplicidades são identificadas. Nada é lançado automaticamente.</p>
          </div>
          <form className="flex flex-wrap items-end gap-2" onSubmit={importBankStatement}>
            <label className={labelClass + ' min-w-[220px] flex-1'}>Arquivo do extrato<input name="statement" className={inputClass} type="file" accept=".csv,.ofx,text/csv,application/x-ofx" required/></label>
            <button className={buttonClass} disabled={busy || loading}>Importar para revisão</button>
          </form>
          {snapshot.bankStatementImports?.length>0 && (
            <div className="space-y-1 border-t border-[#263653] pt-2">
              <p className="text-[11px] font-bold text-slate-300">Importações recentes</p>
              {snapshot.bankStatementImports.slice(0,5).map((item:AnyRow)=>(
                <p key={item.id} className="text-[10px] text-slate-400">{item.file_name} · {item.source_format.toUpperCase()} · {item.rows_inserted} novo(s) · {item.duplicates_count} duplicado(s) · {formatShortDateBR(String(item.imported_at).slice(0,10))}</p>
              ))}
            </div>
          )}
          {snapshot.bankStatementLines?.length>0 ? (
            <div className="space-y-2 border-t border-[#263653] pt-2">
              <p className="text-[11px] font-bold text-slate-300">Conciliação assistida · confirmação manual</p>
              {snapshot.bankStatementLines.map((line:AnyRow)=>{
                const suggestion=bankCardSuggestions[line.id];
                return (
                <article key={line.id} className="rounded-lg border border-[#263653] bg-[#101a2d] p-3 space-y-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">{line.description}</p>
                      <p className="text-[10px] text-slate-400">{formatShortDateBR(line.transaction_date)} · {line.direction==='credit'?'Crédito / entrada':'Débito / saída'}{line.external_reference?' · '+line.external_reference:''}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-extrabold text-white">{moneyText(line.amount)}</p>
                      <p className="text-[10px] text-slate-400">{line.status==='pending'?'Pendente':line.status==='matched'?'Conciliado':'Ignorado'}</p>
                    </div>
                  </div>
                  {suggestion && (
                    <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-[11px] text-sky-100 space-y-1">
                      {suggestion.status==='exact' && suggestion.cardOperation ? (
                        <>
                          <p className="font-bold">Correspondência exata por referência {suggestion.reference}. O líquido do banco confere com a maquininha.</p>
                          <p>{suggestion.cardOperation.machineName} · operação em {formatShortDateBR(suggestion.cardOperation.transactionDate)} · bruto {moneyText(suggestion.cardOperation.grossAmount)} · taxa efetiva {moneyText(suggestion.cardOperation.feeAmount)} · líquido {moneyText(suggestion.cardOperation.netAmount)}.</p>
                          <p>Bruto e taxa serão pré-preenchidos. Selecione o recebível correto e confirme; nenhum recebimento é baixado automaticamente.</p>
                        </>
                      ) : suggestion.status==='amount_mismatch' && suggestion.cardOperation ? (
                        <>
                          <p className="font-bold">Referência localizada, mas os valores não conferem.</p>
                          <p>Banco {moneyText(line.amount)} · líquido da maquininha {moneyText(suggestion.cardOperation.netAmount)} · diferença {moneyText(suggestion.difference)}. Não use a sugestão para baixar o recebível; revise lote, estorno ou tarifa.</p>
                        </>
                      ) : suggestion.status==='ambiguous' ? (
                        <p>Referência duplicada no extrato ou no arquivo da maquininha. Correspondência ambígua; faça a revisão manual.</p>
                      ) : (
                        <p>Os valores da operação associada à referência são inconsistentes. A conciliação automática foi bloqueada para revisão.</p>
                      )}
                    </div>
                  )}
                  {line.status==='pending' && (
                    <form key={line.id+":"+(suggestion?.cardOperation?.id||suggestion?.status||"manual")} className="grid grid-cols-1 md:grid-cols-4 gap-2" onSubmit={(event)=>void reconcileStatementLine(event,line)}>
                      {line.direction==='credit'?(
                        <>
                          <label className={labelClass}>Recebível<select name="targetId" className={inputClass} required defaultValue=""><option value="" disabled>Selecione o recebível</option>{snapshot.receivables.filter((item:AnyRow)=>!item.legacy_cashbook&&item.status==='open'&&Number(item.balance?.open_balance||0)>0).map((item:AnyRow)=><option key={item.id} value={item.id}>{item.customer?.name||item.payer_label||'Pagador'} · {item.origin_description} · saldo {moneyText(item.balance?.open_balance)}</option>)}</select></label>
                          <label className={labelClass}>Bruto recebido (R$)<input name="grossAmountReceived" className={inputClass} type="number" required min="0.01" step="0.01" defaultValue={suggestion?.status==='exact'?String(suggestion.cardOperation?.grossAmount):String(line.amount)}/></label>
                          <label className={labelClass}>Taxa retida (R$)<input name="feeWithheld" className={inputClass} type="number" min="0" step="0.01" defaultValue={suggestion?.status==='exact'?String(suggestion.cardOperation?.feeAmount):'0'}/></label>
                        </>
                      ):(
                        <label className={labelClass}>Despesa<select name="targetId" className={inputClass} required defaultValue=""><option value="" disabled>Selecione a despesa</option>{snapshot.expenses.filter((item:AnyRow)=>!item.legacy_cashbook&&Number(item.balance?.open_balance??item.amount)>0).map((item:AnyRow)=><option key={item.id} value={item.id}>{item.description} · saldo {moneyText(item.balance?.open_balance??item.amount)}</option>)}</select></label>
                      )}
                      <div className="flex items-end"><button className={buttonClass} disabled={busy}>Conciliar lançamento</button></div>
                    </form>
                  )}
                  {line.status==='matched' && <p className="text-[10px] text-emerald-200">Conciliado · bruto {moneyText(line.matched_gross_amount)} · taxa {moneyText(line.matched_fee_withheld)} · líquido {moneyText(line.amount)}</p>}
                  {line.status==='ignored' && <p className="text-[10px] text-slate-400">Ignorado · {line.ignored_reason}</p>}
                  {line.status==='pending' && <div className="flex justify-end"><button type="button" className={secondaryButtonClass} disabled={busy} onClick={()=>void ignoreStatementLine(line)}>Ignorar com justificativa</button></div>}
                </article>
                );
              })}
            </div>
          ) : <p className="text-[10px] text-slate-400">Nenhum lançamento importado. Importe um extrato para revisar e conciliar manualmente.</p>}
        </section>

        <section className="space-y-2">
          <div className="flex flex-wrap justify-between gap-2"><h3 id="per-receivables" className="text-sm font-bold text-white">Recebíveis · previsto versus confirmado</h3><span className="text-[10px] text-slate-500">{snapshot.receivables.length} registro(s) · {overdueReceivables.length} vencido(s)</span></div>
          {snapshot.receivables.length === 0 ? <p className={panelClass + ' text-xs text-slate-400'}>Nenhum recebível normalizado nesta conta. Cadastre um previsto ou use o painel de fiado.</p> : snapshot.receivables.map(renderReceivable)}
        </section>

        <section className="space-y-2">
          <h3 id="per-seven-leaks" className="text-sm font-bold text-white">Sete ralos financeiros · sinais para revisão</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {snapshot.detectors.map((detector)=>(
              <article key={detector.category} className="rounded-xl border border-[#263653] bg-[#0b1120] p-3">
                <div className="flex items-start justify-between gap-2"><p className="text-xs font-bold text-white">{detector.label}</p><span className="text-[10px] text-amber-200">{detector.count} sinal(is)</span></div>
                <p className="mt-1 text-base font-extrabold text-amber-100">{moneyText(detector.observedAmount)}</p>
                <p className="mt-1 text-[10px] text-slate-400">{detector.evidenceBasis}</p>
                <p className="mt-1 text-[10px] text-slate-500">{detector.guidance}</p>
                {detector.count>0 && <button type="button" className={secondaryButtonClass + ' mt-3'} disabled={busy} onClick={()=>void createActionFromDetector(detector)}>Criar ação para revisar</button>}
              </article>
            ))}
          </div>
          <p className="text-[10px] text-slate-500">Um sinal não comprova irregularidade, excesso ou desperdício. Valores observados não são somados aos resultados recuperados.</p>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-bold text-white">Despesas registradas e pagamentos</h3>
          {snapshot.expenses.length===0 ? <p className={panelClass + ' text-xs text-slate-400'}>Nenhuma despesa normalizada cadastrada.</p> : snapshot.expenses.map((expense)=>(
            <article key={expense.id} className="rounded-xl border border-[#263653] bg-[#0b1120] p-3 space-y-2">
              <div className="flex flex-wrap justify-between gap-2">
                <div><p className="text-sm font-bold text-white">{expense.description}</p><p className="text-[10px] text-slate-400">{expense.category || 'Sem categoria'} · {expense.supplier_name || 'Fornecedor não informado'} · {expense.status}</p></div>
                <div className="text-right"><p className="text-sm font-bold text-white">{moneyText(expense.amount)}</p><p className="text-[10px] text-amber-200">Em aberto: {moneyText(expense.balance?.open_balance ?? expense.amount)}</p></div>
              </div>
              {expense.payments?.filter((payment: AnyRow) => payment.status === 'confirmed').map((payment: AnyRow) => (
                <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#263653] pt-2 text-[11px] text-slate-400">
                  <span>Pagamento confirmado {formatShortDateBR(String(payment.paid_at || '').slice(0,10))} · {moneyText(payment.amount_paid)}</span>
                  <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => {
                    const reason=window.prompt('Motivo do estorno da despesa:');
                    if(!reason?.trim()) return;
                    const amount=window.prompt('Valor a estornar (R$):',String(payment.amount_paid));
                    if(!amount) return;
                    void runAction('finance_reverse_expense_payment',{
                      paymentId:payment.id,amountReversed:amount,reason:reason.trim(),idempotencyKey:makeKey(),
                    },'Estorno de despesa registrado de forma compensatória.');
                  }}>Estornar pagamento</button>
                </div>
              ))}
              {Number(expense.balance?.open_balance ?? expense.amount)>0 && (
                <form className="grid grid-cols-1 sm:grid-cols-5 gap-2" onSubmit={(event)=>{
                  event.preventDefault();
                  const form=event.currentTarget;
                  const data=new FormData(form);
                  void (async()=>{
                    try {
                      const file=data.get('evidence') as File|null;
                      const evidence=file&&file.size>0?(await uploadEvidence(file,'expense',expense.id)).id:null;
                      const ok=await runAction('finance_confirm_expense_payment',{
                        expenseId:expense.id,amountPaid:String(data.get('amount')||''),paidAt:new Date().toISOString(),
                        paymentMethod:String(data.get('method')||'pix'),externalReference:String(data.get('reference')||''),
                        evidenceFileId:evidence,idempotencyKey:makeKey(),
                      },'Pagamento da despesa confirmado.');
                      if(ok)form.reset();
                    } catch(cause) {
                      setError(cause instanceof Error?cause.message:'Não foi possível anexar o comprovante.');
                    }
                  })();
                }}>
                  <label className={labelClass}>Pago (R$)<input name="amount" className={inputClass} type="number" min="0.01" max={Number(expense.balance?.open_balance ?? expense.amount)} step="0.01" required/></label>
                  <label className={labelClass}>Forma<select name="method" className={inputClass}>{METHODS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
                  <label className={labelClass}>Referência<input name="reference" className={inputClass} maxLength={180}/></label>
                  <label className={labelClass}>Comprovante<input name="evidence" className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp"/></label>
                  <div className="flex items-end"><button className={buttonClass} disabled={busy}>Confirmar pagamento</button></div>
                </form>
              )}
            </article>
          ))}
        </section>

        <section className="space-y-2">
          <h3 id="per-central-acoes" className="text-sm font-bold text-white">Central de Ações P.E.R.</h3>
          {snapshot.actions.length===0 ? <p className={panelClass + ' text-xs text-slate-400'}>Nenhuma ação criada. Use os detectores acima para transformar sinais em tarefas com prazo e próximo passo.</p> : snapshot.actions.map((action)=>(
            <article key={action.id} className="rounded-xl border border-[#263653] bg-[#0b1120] p-3 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="text-sm font-bold text-white">{action.title}</p><p className="text-[10px] text-slate-400">{action.occurrence?.title || 'Ocorrência P.E.R.'} · Responsável indicado: {action.responsible_label || 'titular da conta'} · sem acesso próprio</p><p className="mt-1 text-[11px] text-slate-400">{action.description || action.next_step || 'Sem próximo passo definido.'}</p></div>
                <span className="text-[10px] text-amber-200">{action.status} · {action.due_at ? formatShortDateBR(String(action.due_at).slice(0,10)) : 'Sem prazo'}</span>
              </div>
              <form className="grid grid-cols-1 sm:grid-cols-4 gap-2" onSubmit={(event)=>{
                event.preventDefault();const form=event.currentTarget;const data=new FormData(form);
                void runAction('finance_update_per_action_with_responsible',{
                  actionId:action.id,status:String(data.get('status')||action.status),dueAt:data.get('dueAt')?new Date(String(data.get('dueAt'))).toISOString():null,
                  nextStep:String(data.get('nextStep')||''),responsibleLabel:String(data.get('responsibleLabel')||''),
                },'Acompanhamento e responsável atualizados.').then(ok=>{if(ok)form.reset();});
              }}>
                <label className={labelClass}>Situação<select name="status" className={inputClass} defaultValue={action.status}>{ACTION_STATUSES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
                <label className={labelClass}>Prazo<input name="dueAt" className={inputClass} type="datetime-local" defaultValue={action.due_at ? String(action.due_at).slice(0,16) : ''}/></label>
                <label className={labelClass}>Próximo passo<input name="nextStep" className={inputClass} defaultValue={action.next_step || ''} maxLength={500}/></label>
                <label className={labelClass}>Responsável indicado<input name="responsibleLabel" className={inputClass} defaultValue={action.responsible_label || ''} maxLength={120} placeholder="Nome da pessoa responsável"/><span className="text-[10px] text-slate-500">Registro interno, sem criar acesso ao sistema.</span></label>
                <div className="sm:col-span-4"><button className={secondaryButtonClass} disabled={busy}>Atualizar acompanhamento</button></div>
              </form>
              <form className="grid grid-cols-1 sm:grid-cols-4 gap-2 border-t border-[#263653] pt-3" onSubmit={(event)=>void handleResult(event,action)}>
                <label className={labelClass}>Resultado<select name="resultType" className={inputClass}>{RESULT_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
                <label className={labelClass}>Valor comprovado (R$)<input name="amount" className={inputClass} type="number" min="0.01" step="0.01"/></label>
                <label className={labelClass}>Comprovante (PDF/JPG/PNG/WebP)<input name="evidence" className={inputClass} type="file" accept="application/pdf,image/jpeg,image/png,image/webp"/></label>
                <label className={labelClass}>Observação<input name="confirmationNotes" className={inputClass} maxLength={1000}/></label>
                <div className="sm:col-span-4"><button className={buttonClass} disabled={busy}>Registrar resultado e evidência</button></div>
              </form>
              {action.results?.length>0 && <div className="border-t border-[#263653] pt-2 space-y-1">{action.results.map((result:AnyRow)=><p key={result.id} className="text-[10px] text-emerald-200">{result.result_type} · {result.amount==null?'Sem valor financeiro':moneyText(result.amount)} · comprovante {result.evidence_file_id?'vinculado':'não aplicável'}</p>)}</div>}
            </article>
          ))}
        </section>
      </>}
    </section>
  );
};
