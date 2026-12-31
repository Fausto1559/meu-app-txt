import type { VercelRequest, VercelResponse } from '@vercel/node';
import { parseBankStatementFile } from '../../src/utils/bankStatementParser.js';
import { parseCardStatementCsv } from '../../src/utils/cardStatementParser.js';
import { hasCurrentFinancialEntitlement } from './financeRecovery.js';

type AnyClient = any;
function fail(res: VercelResponse, status: number, error: string) { res.status(status).json({ ok: false, error }); }
function textValue(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const item = value.trim();
  return item.length > 0 && item.length <= max ? item : null;
}
function money(value: unknown, allowZero = false): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(',', '.')) : NaN;
  if (!Number.isFinite(parsed) || parsed > 999999999999.99 || (allowZero ? parsed < 0 : parsed <= 0)) return null;
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}
function dateOnly(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T12:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === value ? value : null;
}
function businessToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function rpcError(res: VercelResponse, error: any, fallback: string) {
  const message = String(error?.message || ''), code = String(error?.code || '');
  const known: Array<[string,number,string]> = [
    ['IDEMPOTENCY_KEY_REUSED',409,'A chave desta operação já foi usada com dados diferentes.'],
    ['REVERSAL_EXCEEDS_REMAINING_PAYMENT',409,'O estorno supera o valor ainda não estornado.'],
    ['PAYMENT_EXCEEDS_OPEN_BALANCE',409,'O recebimento supera o saldo em aberto.'],
    ['PROMISE_EXCEEDS_OPEN_BALANCE',409,'A promessa supera o saldo em aberto.'],
    ['DISCOUNT_EXCEEDS_OPEN_BALANCE',409,'O desconto supera o saldo em aberto.'],
    ['RECEIVABLE_ALREADY_SETTLED',409,'Este recebível já está quitado.'],
    ['RECEIVABLE_NOT_OPEN',409,'Este recebível não está aberto.'],
    ['CUSTOMER_RECEIVABLE_NOT_FOUND',404,'Recebível de cliente não encontrado nesta conta.'],
    ['CONFIRMED_PAYMENT_NOT_FOUND',404,'Pagamento confirmado não encontrado nesta conta.'],
    ['PER_ACTION_NOT_FOUND',404,'Ação não encontrada nesta conta.'],
    ['COLLECTION_SCHEDULE_NOT_FOUND',404,'Agendamento não encontrado nesta conta.'],
    ['EVIDENCE_FILE_NOT_FOUND',404,'Comprovante não encontrado nesta conta.'],
    ['FINANCIAL_RESULT_REQUIRES_AMOUNT_AND_EVIDENCE',400,'Resultado financeiro exige valor e comprovante.'],
    ['REVERSAL_REASON_REQUIRED',400,'Informe o motivo do estorno.'],
    ['COLLECTION_DATE_INVALID',400,'O lembrete precisa ter data futura.'],
    ['BANK_STATEMENT_DIRECTION_MISMATCH',400,'O tipo do lançamento não corresponde ao recebível ou despesa selecionado.'],
    ['BANK_STATEMENT_NET_AMOUNT_MISMATCH',400,'O valor líquido do recebimento precisa corresponder ao valor do extrato. Confira bruto e taxa.'],
    ['BANK_STATEMENT_LINE_ALREADY_MATCHED',409,'Este lançamento já foi conciliado com outro registro.'],
    ['BANK_STATEMENT_LINE_NOT_PENDING',409,'Este lançamento não está mais pendente.'],
    ['BANK_STATEMENT_LINE_NOT_FOUND',404,'Lançamento de extrato não encontrado nesta conta.'],
    ['BANK_STATEMENT_TARGET_INVALID',400,'Selecione um recebível ou despesa válido.'],
    ['BANK_STATEMENT_REASON_INVALID',400,'Informe um motivo para ignorar o lançamento.'],
    ['CARD_CONTRACT_RATE_INVALID',400,'Confira máquina, modalidade, parcelas, taxa e vigência do contrato.'],
    ['CARD_STATEMENT_OPERATION_INVALID',400,'Confira os dados de uma operação do extrato da maquininha.'],

  ];
  for (const [needle,status,label] of known) if (message.includes(needle)) return fail(res,status,label);
  if (code === '23503' || code === 'P0002') return fail(res,404,'Registro não encontrado nesta conta.');
  if (code === '23505') return fail(res,409,'Este registro já existe ou a operação foi repetida.');
  if (code === '22023') return fail(res,400,'Confira os dados informados.');
  console.error('Falha na operação do Radar P.E.R.:', message || code || 'erro desconhecido');
  return fail(res,503,fallback);
}

const CATEGORIES = [
  { key:'inadimplencia', label:'Inadimplência', guidance:'Recebíveis vencidos com saldo em aberto. Confirmar contato, contestação e promessa antes de cobrar.' },
  { key:'descontos_excessivos', label:'Descontos concedidos', guidance:'Descontos e baixas registrados. Rever política e autorização; o registro não prova excesso.' },
  { key:'taxas_cartao', label:'Excedente de taxas de cartão', guidance:'Somente operações reais do extrato da adquirente cuja taxa efetiva supera a taxa contratada vigente.' },
  { key:'tarifas_bancarias', label:'Tarifas bancárias', guidance:'Despesas classificadas por descrição/fornecedor. Validar extrato e pacote contratado.' },
  { key:'juros_encargos', label:'Juros e encargos', guidance:'Despesas identificadas como juros, multas ou encargos. Conferir contrato, fatura e período.' },
  { key:'gastos_desnecessarios', label:'Gastos recorrentes para revisar', guidance:'Repetição por fornecedor/categoria é apenas sinal para análise; não significa gasto desnecessário.' },
  { key:'desperdicios_financeiros', label:'Despesas contestadas', guidance:'Despesas marcadas como contestadas. Confirmar perda, estorno ou solução antes de contabilizar recuperação.' },
] as const;

export function detectFinancialLeaks(input: { receivables:any[]; balances:any[]; payments:any[]; adjustments:any[]; expenses:any[]; cardStatementOperations?:any[] }) {
  const today=businessToday();
  const cutoff=new Date(today+'T12:00:00-03:00');
  cutoff.setDate(cutoff.getDate()-89);
  const cutoffDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(cutoff);
  const within90Days=(row:any)=>String(row.competence_date||row.due_date||row.created_at||'').slice(0,10)>=cutoffDay
    && String(row.competence_date||row.due_date||row.created_at||'').slice(0,10)<=today;

  const balanceById=new Map(input.balances.map((row:any)=>[row.receivable_id,row]));
  const overdue=input.receivables.filter((row:any)=>{
    const balance:any=balanceById.get(row.id);
    return row.status==='open' && row.due_date<today && Number(balance?.open_balance??row.amount_due)>0;
  });
  const overdueAmount=overdue.reduce((sum:number,row:any)=>sum+Math.max(0,Number((balanceById.get(row.id) as any)?.open_balance??row.amount_due)||0),0);

  const discounts=input.adjustments.filter((row:any)=>row.status==='confirmed' && ['discount','write_off'].includes(row.adjustment_type));
  const discountAmount=discounts.reduce((sum:number,row:any)=>sum+Number(row.amount||0),0);

  const cardOvercharges=(input.cardStatementOperations||[]).filter((row:any)=>row.comparison_status==='overcharged' && Number(row.fee_difference||0)>0);
  const cardOverchargeAmount=cardOvercharges.reduce((sum:number,row:any)=>sum+Number(row.fee_difference||0),0);

  const tariffPattern=/tarifa|pacote banc[aá]rio|anuidade|manuten[cç][aã]o de conta|ted|doc|servi[cç]o banc[aá]rio/i;
  const interestPattern=/juros|multa|mora|encargo|iof/i;
  const recentExpenses=input.expenses.filter((row:any)=>row.status!=='canceled'&&within90Days(row));
  const tariffs=recentExpenses.filter((row:any)=>tariffPattern.test([row.category,row.description,row.supplier_name].filter(Boolean).join(' ')));
  const interest=recentExpenses.filter((row:any)=>interestPattern.test([row.category,row.description,row.supplier_name].filter(Boolean).join(' ')));
  const disputed=recentExpenses.filter((row:any)=>row.status==='disputed');

  const recurrent=new Map<string,{label:string,count:number,total:number;items:any[]}>();
  for(const expense of recentExpenses){
    const supplier=String(expense.supplier_name||'').trim().toLowerCase();
    const category=String(expense.category||'Sem categoria').trim();
    if(!supplier&&category==='Sem categoria')continue;
    const key=(supplier||category.toLowerCase())+'|'+category.toLowerCase();
    const group=recurrent.get(key)||{label:expense.supplier_name||category,count:0,total:0,items:[]};
    group.count+=1;group.total+=Number(expense.amount||0);group.items.push(expense);
    recurrent.set(key,group);
  }
  const recurring=[...recurrent.values()].filter(item=>item.count>=2).sort((a,b)=>b.total-a.total).slice(0,8);

  // Duplicate invoices are only candidates for human review. Identical amount,
  // supplier/category and close dates can still represent legitimate installments.
  const duplicateGroups=new Map<string,any[]>();
  for(const expense of recentExpenses){
    const supplier=String(expense.supplier_name||'').trim().toLowerCase().replace(/\\s+/g,' ');
    const category=String(expense.category||'').trim().toLowerCase();
    const description=String(expense.description||'').trim().toLowerCase().replace(/\\s+/g,' ');
    const amount=Number(expense.amount||0).toFixed(2);
    if(!supplier||!amount||Number(amount)<=0)continue;
    const key=[supplier,category,description,amount].join('|');
    const group=duplicateGroups.get(key)||[];
    group.push(expense);
    duplicateGroups.set(key,group);
  }
  const duplicateCandidates:any[]=[];
  for(const group of duplicateGroups.values()){
    if(group.length<2)continue;
    const sorted=[...group].sort((a,b)=>String(a.competence_date||a.due_date||a.created_at).localeCompare(String(b.competence_date||b.due_date||b.created_at)));
    for(let index=1;index<sorted.length;index++){
      const prior=new Date(String(sorted[index-1].competence_date||sorted[index-1].due_date||sorted[index-1].created_at).slice(0,10)+'T12:00:00-03:00');
      const current=new Date(String(sorted[index].competence_date||sorted[index].due_date||sorted[index].created_at).slice(0,10)+'T12:00:00-03:00');
      const days=Math.abs(current.getTime()-prior.getTime())/86400000;
      if(days<=7)duplicateCandidates.push({kind:'possible_duplicate',previousExpenseId:sorted[index-1].id,expense:sorted[index],amount:Number(sorted[index].amount||0),daysBetween:Math.round(days)});
    }
  }

  const totals={
    inadimplencia:{count:overdue.length,amount:overdueAmount,items:overdue,note:'Saldo vencido em aberto; não é valor recuperado.'},
    descontos_excessivos:{count:discounts.length,amount:discountAmount,items:discounts,note:'Descontos/baixas confirmados; revisar autorização e política. O sistema não presume excesso.'},
    taxas_cartao:{count:cardOvercharges.length,amount:cardOverchargeAmount,items:cardOvercharges,note:'Somente o excedente positivo entre a taxa efetiva de cada operação real do extrato e a condição contratual vigente. Não é valor recuperado até haver devolução comprovada.'},
    tarifas_bancarias:{count:tariffs.length,amount:tariffs.reduce((sum:number,row:any)=>sum+Number(row.amount||0),0),items:tariffs,note:'Classificação textual preliminar dos últimos 90 dias; confirmar no extrato.'},
    juros_encargos:{count:interest.length,amount:interest.reduce((sum:number,row:any)=>sum+Number(row.amount||0),0),items:interest,note:'Classificação textual preliminar dos últimos 90 dias; confirmar origem e período.'},
    gastos_desnecessarios:{count:recurring.length,amount:recurring.reduce((sum:number,row)=>sum+row.total,0),items:recurring,note:'Repetição no mesmo fornecedor/categoria nos últimos 90 dias; não prova necessidade ou desperdício.'},
    desperdicios_financeiros:{count:disputed.length+duplicateCandidates.length,amount:disputed.reduce((sum:number,row:any)=>sum+Number(row.amount||0),0)+duplicateCandidates.reduce((sum:number,row:any)=>sum+Number(row.amount||0),0),items:[...disputed,...duplicateCandidates],note:'Despesas contestadas ou possíveis duplicidades; validar documentos antes de reconhecer perda.'},
  };
  return CATEGORIES.map(category=>{
    const value=(totals as any)[category.key];
    return {category:category.key,label:category.label,guidance:category.guidance,status:value.count>0?'review':'no_data',
      count:value.count,observedAmount:value.amount,evidenceBasis:value.note,items:value.items.slice(0,20)};
  });
}

export function mapLegacyCashbookRecords(records: unknown) {
  const empty = { receivables: [] as any[], balances: [] as any[], payments: [] as any[], expenses: [] as any[], expenseBalances: [] as any[], expensePayments: [] as any[] };
  if (!Array.isArray(records)) return empty;

  const validMethods = new Set(['pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia']);
  const result = { ...empty };
  for (const candidate of records) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    const row = candidate as Record<string, any>;
    // Demo/example rows must never enter the live Radar or its totals.
    if (row.isDemo === true) continue;
    const id = textValue(row.id, 160);
    const type = row.type;
    const date = dateOnly(row.date);
    const gross = money(row.grossAmount);
    if (!id || !date || gross === null || !['receber','pagar'].includes(type)) continue;

    const fee = money(row.feeAmount ?? 0, true);
    if (fee === null || fee > gross) continue;
    const net = money(row.netAmount ?? gross - fee, true);
    if (net === null || Math.abs((gross - fee) - net) > 0.02) continue;
    const confirmed = row.status === 'confirmado';
    const paymentMethod = validMethods.has(row.paymentMethod) ? row.paymentMethod : 'transferencia';
    const time = typeof row.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.time) ? row.time : '12:00';
    const occurredAt = date + 'T' + time + ':00-03:00';
    const title = textValue(row.title, 200) || (type === 'receber' ? 'Recebimento' : 'Despesa');
    const entityName = textValue(row.entityName, 160);
    const subcategory = textValue(row.subcategory, 120) || 'Sem categoria';

    if (type === 'receber') {
      const receivableId = 'legacy-cashbook:' + id;
      result.receivables.push({
        id: receivableId, legacy_cashbook: true, legacy_record_id: id, source_label: 'Painel principal',
        customer_id: null, receivable_type: 'legacy_cashbook', payer_label: entityName,
        payment_method: paymentMethod, machine_id: null, amount_due: gross, fee_estimated: fee,
        net_estimated: net, due_date: date, status: confirmed ? 'settled' : 'open',
        origin_description: title, created_at: occurredAt,
        balance: {
          receivable_id: receivableId, open_balance: confirmed ? 0 : gross,
          confirmed_gross_received: confirmed ? gross : 0,
          confirmed_fees_withheld: confirmed ? fee : 0,
          confirmed_net_received: confirmed ? net : 0,
          balance_status: confirmed ? 'settled' : 'open',
        },
        payments: confirmed ? [{
          id: 'legacy-cashbook-payment:' + id, receivable_id: receivableId,
          gross_amount_received: gross, fee_withheld: fee, net_amount_received: net,
          received_at: occurredAt, payment_method: paymentMethod, status: 'confirmed',
          external_reference: null, notes: 'Confirmado no painel principal.',
          legacy_cashbook: true,
        }] : [],
        promises: [], schedules: [],
      });
      result.balances.push(result.receivables[result.receivables.length - 1].balance);
      if (confirmed) result.payments.push(result.receivables[result.receivables.length - 1].payments[0]);
    } else {
      const expenseId = 'legacy-cashbook:' + id;
      const expensePayment = confirmed ? {
        id: 'legacy-cashbook-expense-payment:' + id, expense_id: expenseId,
        amount_paid: gross, paid_at: occurredAt, payment_method: paymentMethod,
        status: 'confirmed', external_reference: null, evidence_file_id: null, legacy_cashbook: true,
      } : null;
      result.expenses.push({
        id: expenseId, legacy_cashbook: true, legacy_record_id: id, source_label: 'Painel principal',
        description: title, category: subcategory, supplier_name: entityName,
        amount: gross, competence_date: date, due_date: date, status: confirmed ? 'paid' : 'open',
        notes: typeof row.notes === 'string' ? row.notes.slice(0, 1000) : null,
        created_at: occurredAt,
        balance: { expense_id: expenseId, open_balance: confirmed ? 0 : gross, confirmed_paid: confirmed ? gross : 0, payment_status: confirmed ? 'paid' : 'open' },
        payments: expensePayment ? [expensePayment] : [],
      });
      result.expenseBalances.push(result.expenses[result.expenses.length - 1].balance);
      if (expensePayment) result.expensePayments.push(expensePayment);
    }
  }
  return result;
}

export async function fetchAllRows(query:AnyClient,pageSize=500):Promise<{data:any[]|null;error:any}> {
  if(!Number.isInteger(pageSize)||pageSize<1||pageSize>1000) return {data:null,error:new Error('INVALID_PAGE_SIZE')};
  const rows:any[]=[];
  let offset=0;
  while(true){
    const {data,error}=await query.range(offset,offset+pageSize-1);
    if(error)return {data:null,error};
    const page=Array.isArray(data)?data:[];
    rows.push(...page);
    if(page.length<pageSize)break;
    offset+=pageSize;
  }
  return {data:rows,error:null};
}

export async function loadFinancialRadar(supabase:AnyClient,userId:string) {
  const [r,b,p,rev,adj,e,eb,ep,m,prom,sched,occ,act,res,bankImports,bankLines,cardContracts,cardImports,cardOperations,legacyRecordResult]=await Promise.all([
    fetchAllRows(supabase.from('receivables').select('id,user_id,customer_id,receivable_type,payer_label,payment_method,machine_id,amount_due,fee_estimated,net_estimated,due_date,status,origin_description,created_at').eq('user_id',userId).neq('status','canceled').order('due_date').order('id')),
    fetchAllRows(supabase.from('receivable_balances').select('receivable_id,user_id,open_balance,confirmed_gross_received,confirmed_fees_withheld,confirmed_net_received,balance_status').eq('user_id',userId).order('receivable_id')),
    fetchAllRows(supabase.from('receivable_payments').select('id,receivable_id,gross_amount_received,fee_withheld,net_amount_received,received_at,payment_method,status,external_reference,notes').eq('user_id',userId).order('received_at',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('receivable_payment_reversals').select('id,payment_id,gross_amount_reversed,fee_reversed,net_amount_reversed,reversed_at,reason').eq('user_id',userId).order('reversed_at',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('receivable_adjustments').select('id,receivable_id,adjustment_type,effect,amount,reason,status,created_at').eq('user_id',userId).order('created_at',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('expenses').select('id,description,category,supplier_name,amount,competence_date,due_date,status,notes,created_at,recurrence_id,evidence_file_id').eq('user_id',userId).neq('status','canceled').order('due_date').order('id')),
    fetchAllRows(supabase.from('expense_balances').select('expense_id,user_id,open_balance,confirmed_paid,payment_status').eq('user_id',userId).order('expense_id')),
    fetchAllRows(supabase.from('expense_payments').select('id,expense_id,amount_paid,paid_at,payment_method,status,external_reference,evidence_file_id').eq('user_id',userId).order('paid_at',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('payment_machines').select('id,name,brand,debit_rate,credit_sight_rate,credit_installment_rate,pix_rate,settlement_days,connection_status').eq('user_id',userId).order('name').order('id')),
    fetchAllRows(supabase.from('payment_promises').select('id,receivable_id,customer_id,promised_amount,promised_date,status,source_channel,notes,created_at').eq('user_id',userId).order('promised_date').order('id')),
    fetchAllRows(supabase.from('collection_schedules').select('id,receivable_id,customer_id,scheduled_at,channel,message_preview,status,created_at').eq('user_id',userId).order('scheduled_at').order('id')),
    fetchAllRows(supabase.from('per_occurrences').select('id,category,title,source_type,source_id,estimated_amount,confirmed_amount,status,certainty,limitations,created_at').eq('user_id',userId).order('created_at',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('per_actions').select('id,occurrence_id,title,description,responsible_user_id,responsible_label,due_at,status,next_step,created_at,updated_at').eq('user_id',userId).order('due_at').order('id')),
    fetchAllRows(supabase.from('per_occurrence_results').select('id,occurrence_id,action_id,result_type,amount,confirmed_at,evidence_file_id,confirmation_notes').eq('user_id',userId).order('confirmed_at',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('bank_statement_imports').select('id,user_id,source_format,file_name,rows_received,rows_inserted,duplicates_count,import_count,imported_at').eq('user_id',userId).order('imported_at',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('bank_statement_lines').select('id,user_id,import_id,transaction_date,amount,direction,description,external_reference,status,matched_entity_type,matched_entity_id,matched_payment_id,matched_gross_amount,matched_fee_withheld,ignored_reason,created_at').eq('user_id',userId).order('transaction_date',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('card_machine_contract_rates').select('id,machine_key,machine_name,payment_method,installment_count,contracted_rate_percent,fixed_fee_amount,valid_from,valid_until,evidence_note').eq('user_id',userId).order('valid_from',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('card_statement_imports').select('id,file_name,rows_received,rows_inserted,duplicates_count,import_count,imported_at').eq('user_id',userId).order('imported_at',{ascending:false}).order('id')),
    fetchAllRows(supabase.from('card_statement_operations').select('id,import_id,transaction_date,machine_name,external_reference,payment_method,installment_count,gross_amount,fee_amount,net_amount,effective_rate_percent,contracted_rate_percent,expected_fee_amount,fee_difference,comparison_status').eq('user_id',userId).order('transaction_date',{ascending:false}).order('id')),
    supabase.from('financial_records').select('records').eq('user_id',userId).maybeSingle(),

  ]);
  const all=[r,b,p,rev,adj,e,eb,ep,m,prom,sched,occ,act,res,bankImports,bankLines,cardContracts,cardImports,cardOperations,legacyRecordResult];
  if(all.some((x:any)=>x.error)){console.error('Falha ao montar Radar financeiro:',all.filter((x:any)=>x.error).map((x:any)=>x.error.message).join(' | '));throw new Error('RADAR_READ_FAILED');}
  const legacy=mapLegacyCashbookRecords(legacyRecordResult.data?.records);
  const receivables=[...(r.data||[]),...legacy.receivables],balances=[...(b.data||[]),...legacy.balances];
  const payments=[...(p.data||[]),...legacy.payments],reversals=rev.data||[],adjustments=adj.data||[];
  const expenses=[...(e.data||[]),...legacy.expenses],expenseBalances=[...(eb.data||[]),...legacy.expenseBalances];
  const expensePayments=[...(ep.data||[]),...legacy.expensePayments],promises=prom.data||[],schedules=sched.data||[];
  const balanceMap=new Map(balances.map((row:any)=>[row.receivable_id,row]));
  const customerIds=[...new Set(receivables.map((row:any)=>row.customer_id).filter(Boolean))];
  const customerChunks:any[]=[];
  for(let index=0;index<customerIds.length;index+=250)customerChunks.push(customerIds.slice(index,index+250));
  const customerPages=await Promise.all(customerChunks.map((ids:any[])=>fetchAllRows(
    supabase.from('customers').select('id,name,phone,email').eq('user_id',userId).in('id',ids).order('id')
  )));
  const customerError=customerPages.find((page:any)=>page.error)?.error;
  const customerResult={data:customerPages.flatMap((page:any)=>page.data||[]),error:customerError||null};
  if(customerResult.error)throw new Error('RADAR_CUSTOMERS_READ_FAILED');
  const customers=new Map((customerResult.data||[]).map((row:any)=>[row.id,row]));
  const receivableItems=receivables.map((row:any)=>({...row,
    balance:balanceMap.get(row.id)||{open_balance:row.amount_due,confirmed_gross_received:0,confirmed_fees_withheld:0,confirmed_net_received:0,balance_status:'open'},
    customer:customers.get(row.customer_id)||null,
    payments:payments.filter((item:any)=>item.receivable_id===row.id),
    promises:promises.filter((item:any)=>item.receivable_id===row.id),
    schedules:schedules.filter((item:any)=>item.receivable_id===row.id),
  }));
  const actions=act.data||[],occurrences=occ.data||[],results=res.data||[];
  const occurrenceMap=new Map(occurrences.map((row:any)=>[row.id,row]));
  const actionsEnriched=actions.map((row:any)=>({...row,occurrence:occurrenceMap.get(row.occurrence_id)||null,results:results.filter((item:any)=>item.occurrence_id===row.occurrence_id)}));
  const expected=receivables.filter((row:any)=>row.status==='open').reduce((s:number,row:any)=>{
    const balance:any=balanceMap.get(row.id);
    return s+Math.max(0,Number(balance?.open_balance||0)+Number(balance?.confirmed_gross_received||0));
  },0);
  const received=balances.reduce((s:number,row:any)=>s+Number(row.confirmed_gross_received||0),0);
  const fees=balances.reduce((s:number,row:any)=>s+Number(row.confirmed_fees_withheld||0),0);
  const open=receivableItems.reduce((s:number,row:any)=>s+Math.max(0,Number(row.balance.open_balance)||0),0);
  const expenseBalanceMap=new Map(expenseBalances.map((row:any)=>[row.expense_id,row]));
  const expenseItems=expenses.map((row:any)=>({
    ...row,
    balance:expenseBalanceMap.get(row.id)||{open_balance:row.status==='paid'?0:Number(row.amount||0),confirmed_paid:row.status==='paid'?Number(row.amount||0):0,payment_status:row.status==='paid'?'paid':'open'},
    payments:expensePayments.filter((item:any)=>item.expense_id===row.id),
  }));
  const openExpenses=expenseItems.reduce((s:number,row:any)=>s+Math.max(0,Number(row.balance?.open_balance??(row.status==='paid'?0:row.amount))||0),0);
  const financialResults=results.filter((row:any)=>row.result_type!=='non_financial' && Boolean(row.evidence_file_id));
  const sumType=(type:string)=>financialResults.filter((row:any)=>row.result_type===type).reduce((s:number,row:any)=>s+Number(row.amount||0),0);
  return {
    today:businessToday(),receivables:receivableItems,
    expenses:expenseItems,
    machines:m.data||[],payments,reversals,adjustments,expensePayments,promises,schedules,
    bankStatementImports:bankImports.data||[],bankStatementLines:bankLines.data||[],
    cardContractRates:cardContracts.data||[],cardStatementImports:cardImports.data||[],cardStatementOperations:cardOperations.data||[],
    summary:{expectedReceivables:expected,confirmedReceived:received,openReceivables:open,confirmedCardFees:fees,openExpenses},
    detectors:detectFinancialLeaks({receivables,balances,payments,adjustments,expenses,cardStatementOperations:cardOperations.data||[]}),
    occurrences,actions:actionsEnriched,results,
    proven:{recovered:sumType('recovered_value'),confirmedSavings:sumType('confirmed_saving'),avoidedLoss:sumType('avoided_loss_with_evidence'),
      total:sumType('recovered_value')+sumType('confirmed_saving')+sumType('avoided_loss_with_evidence'),
      note:'Somente resultados financeiros com comprovante vinculado entram nos totais.'},
  };
}

export async function handleFinancialRadarAction(req:VercelRequest,res:VercelResponse,supabase:AnyClient,userId:string,body:Record<string,any>):Promise<boolean>{
  const action=textValue(body.action,64);
  if(!action||!action.startsWith('finance_'))return false;
  try {
    if(!(await hasCurrentFinancialEntitlement(supabase,userId))) {
      fail(res,403,'Seu período de acesso financeiro terminou. Consulte Planos e contratação para continuar.');
      return true;
    }
  } catch (error) {
    console.error('Falha ao validar permissão para alteração financeira:',error instanceof Error?error.message:'erro desconhecido');
    fail(res,503,'Não foi possível validar o acesso financeiro. Nenhuma alteração foi realizada.');
    return true;
  }
  const key=(value:unknown)=>textValue(value,128);
  let rpcName:string|undefined,args:Record<string,unknown>={};
  if(action==='finance_upsert_card_contract_rate'){
    const machineKey=textValue(body.machineKey,120),machineName=textValue(body.machineName,120);
    const method=textValue(body.paymentMethod,32),installments=Number(body.installmentCount);
    const rate=money(body.contractedRatePercent,true),fixedFee=money(body.fixedFeeAmount??0,true);
    const validFrom=dateOnly(body.validFrom),validUntil=body.validUntil?dateOnly(body.validUntil):null;
    const evidenceNote=body.evidenceNote==null||body.evidenceNote===''?null:textValue(body.evidenceNote,500);
    if(!machineKey||!machineName||!['debito','credito_vista','credito_parcelado'].includes(method||'')||
      !Number.isInteger(installments)||(method==='debito'&&installments!==1)||(method==='credito_vista'&&installments!==1)||
      (method==='credito_parcelado'&&(installments<2||installments>12))||rate===null||rate>100||
      fixedFee===null||!validFrom||(body.validUntil&&!validUntil)||(validUntil&&validUntil<validFrom)||
      (body.evidenceNote&&evidenceNote===null)){
      fail(res,400,'Informe máquina, modalidade, parcelas, taxa contratada e vigência válidas.');return true;
    }
    rpcName='finance_upsert_card_contract_rate';
    args={p_user_id:userId,p_machine_key:machineKey,p_machine_name:machineName,p_payment_method:method,
      p_installment_count:installments,p_contracted_rate_percent:rate,p_fixed_fee_amount:fixedFee,
      p_valid_from:validFrom,p_valid_until:validUntil,p_evidence_note:evidenceNote};
  }else if(action==='finance_import_card_statement'){
    const fileName=textValue(body.fileName,255),size=Number(body.fileSize);
    const contentBase64=typeof body.contentBase64==='string'?body.contentBase64:'';
    if(!fileName||!Number.isSafeInteger(size)||size<=0||size>2*1024*1024||
      !contentBase64||contentBase64.length>Math.ceil((2*1024*1024)/3)*4+8||contentBase64.length%4!==0||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(contentBase64)){
      fail(res,400,'Envie o CSV de operações da maquininha com até 2 MB.');return true;
    }
    const bytes=Buffer.from(contentBase64,'base64');
    if(bytes.length!==size||bytes.toString('base64')!==contentBase64){
      fail(res,400,'O conteúdo do CSV não corresponde ao tamanho informado.');return true;
    }
    let operations;
    try{
      const content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      operations=parseCardStatementCsv(fileName,content,bytes.length);
    }catch(error){
      fail(res,400,error instanceof Error?error.message:'Não foi possível interpretar o CSV da maquininha.');return true;
    }
    const digestHex=async(input:Uint8Array):Promise<string>=>{
      const stableBytes=new Uint8Array(input.byteLength);stableBytes.set(input);
      const digest=await globalThis.crypto.subtle.digest('SHA-256',stableBytes.buffer);
      return Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,'0')).join('');
    };
    const sourceHash=await digestHex(bytes);
    const seen=new Map<string,number>();
    const rows=await Promise.all(operations.map(async(operation)=>{
      const canonical=[operation.transactionDate,operation.machineName.toLocaleUpperCase('pt-BR'),
        operation.externalReference.toLocaleUpperCase('pt-BR'),operation.paymentMethod,String(operation.installmentCount),
        operation.grossAmount.toFixed(2),operation.feeAmount.toFixed(2),operation.netAmount.toFixed(2)].join('|');
      const occurrence=seen.get(canonical)||0;seen.set(canonical,occurrence+1);
      const fingerprint=await digestHex(new TextEncoder().encode(userId+'|'+canonical+'|'+occurrence));
      return {...operation,fingerprint};
    }));
    rpcName='finance_import_card_statement';args={p_user_id:userId,p_source_hash:sourceHash,p_file_name:fileName,p_operations:rows};
  }else if(action==='finance_import_bank_statement'){
    const fileName=textValue(body.fileName,255);
    const size=Number(body.fileSize);
    const contentBase64=typeof body.contentBase64==='string'?body.contentBase64:'';
    if(!fileName||!Number.isSafeInteger(size)||size<=0||size>2*1024*1024||
      !contentBase64||contentBase64.length>Math.ceil((2*1024*1024)/3)*4+8||
      contentBase64.length%4!==0||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(contentBase64)){
      fail(res,400,'Envie um extrato CSV ou OFX válido de até 2 MB.');return true;
    }
    const bytes=Buffer.from(contentBase64,'base64');
    if(bytes.length!==size||bytes.toString('base64')!==contentBase64){
      fail(res,400,'O conteúdo do extrato não corresponde ao tamanho informado.');return true;
    }
    let parsed;
    try{
      const content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      parsed=parseBankStatementFile(fileName,content,bytes.length);
    }catch(error){
      fail(res,400,error instanceof Error?error.message:'Não foi possível interpretar o extrato CSV/OFX.');return true;
    }
    const digestHex=async(input:Uint8Array):Promise<string>=>{
      const stableBytes=new Uint8Array(input.byteLength);
      stableBytes.set(input);
      const digest=await globalThis.crypto.subtle.digest('SHA-256',stableBytes.buffer);
      return Array.from(new Uint8Array(digest)).map((value)=>value.toString(16).padStart(2,'0')).join('');
    };
    const sourceHash=await digestHex(bytes);
    const seen=new Map<string,number>();
    const lines=await Promise.all(parsed.lines.map(async(line)=>{
      const canonical=[
        line.transactionDate,
        line.amount.toFixed(2),
        line.direction,
        (line.externalReference||line.description).normalize('NFKC').trim().toLocaleUpperCase('pt-BR'),
        line.description.normalize('NFKC').trim().toLocaleUpperCase('pt-BR'),
      ].join('|');
      const occurrence=seen.get(canonical)||0;
      seen.set(canonical,occurrence+1);
      const fingerprint=await digestHex(new TextEncoder().encode(userId+'|'+canonical+'|'+occurrence));
      return {...line,fingerprint};
    }));
    rpcName='finance_import_bank_statement';
    args={p_user_id:userId,p_source_hash:sourceHash,p_source_format:parsed.format,p_file_name:fileName,p_lines:lines};
  }else if(action==='finance_reconcile_bank_statement_line'){
    const lineId=textValue(body.lineId,64),targetType=textValue(body.targetType,16),targetId=textValue(body.targetId,64);
    const gross=body.grossAmountReceived==null||body.grossAmountReceived===''?null:money(body.grossAmountReceived);
    const fee=money(body.feeWithheld??0,true);
    if(!lineId||!['receivable','expense'].includes(targetType||'')||!targetId||
      (body.grossAmountReceived!=null&&body.grossAmountReceived!==''&&gross===null)||fee===null||
      (targetType==='expense'&&(gross!==null||fee!==0))){
      fail(res,400,'Confira lançamento, destino, valor bruto e taxa retida.');return true;
    }
    rpcName='finance_reconcile_bank_statement_line';
    args={p_user_id:userId,p_line_id:lineId,p_target_type:targetType,p_target_id:targetId,
      p_gross_amount_received:gross,p_fee_withheld:fee};
  }else if(action==='finance_ignore_bank_statement_line'){
    const lineId=textValue(body.lineId,64),reason=textValue(body.reason,300);
    if(!lineId||!reason||reason.length<3){fail(res,400,'Informe o lançamento e um motivo com pelo menos 3 caracteres.');return true;}
    rpcName='finance_ignore_bank_statement_line';
    args={p_user_id:userId,p_line_id:lineId,p_reason:reason};
  }else if(action==='finance_create_expected_receivable'){
    const type=textValue(body.receivableType,32),payer=textValue(body.payerLabel,160),method=textValue(body.paymentMethod,32);
    const description=textValue(body.description,200),amountDue=money(body.amountDue),fee=money(body.feeEstimated??0,true);
    const dueDate=dateOnly(body.dueDate),idempotencyKey=key(body.idempotencyKey);
    const machineId=body.machineId==null||body.machineId===''?null:textValue(body.machineId,64);
    if(!['card_settlement','pix_pending','other'].includes(type||'')||!method||!description||!amountDue||fee===null||fee>amountDue||!dueDate||!idempotencyKey||idempotencyKey.length<8){
      fail(res,400,'Informe tipo, descrição, valor, vencimento, forma de pagamento e taxa válida.');return true;
    }
    rpcName='finance_create_nonfiado_receivable';args={p_user_id:userId,p_receivable_type:type,p_payer_label:payer,p_payment_method:method,p_machine_id:machineId,p_amount_due:amountDue,p_fee_estimated:fee,p_due_date:dueDate,p_description:description,p_idempotency_key:idempotencyKey};
  }else if(action==='finance_reverse_receivable_payment'){
    const paymentId=textValue(body.paymentId,64),gross=money(body.grossAmount),fee=money(body.feeReversed??0,true),reason=textValue(body.reason,500),idempotencyKey=key(body.idempotencyKey);
    if(!paymentId||!gross||fee===null||fee>gross||!reason||reason.length<3||!idempotencyKey||idempotencyKey.length<8){fail(res,400,'Informe pagamento, valor do estorno, taxa revertida, motivo e chave.');return true;}
    rpcName='finance_reverse_receivable_payment';args={p_user_id:userId,p_payment_id:paymentId,p_gross_amount_reversed:gross,p_fee_reversed:fee,p_reason:reason,p_idempotency_key:idempotencyKey};
  }else if(action==='finance_create_payment_promise'){
    const receivableId=textValue(body.receivableId,64),promisedAmount=money(body.promisedAmount),promisedDate=dateOnly(body.promisedDate),idempotencyKey=key(body.idempotencyKey);
    if(!receivableId||!promisedAmount||!promisedDate||!idempotencyKey||idempotencyKey.length<8){fail(res,400,'Informe recebível, valor, data prometida e chave.');return true;}
    rpcName='finance_create_payment_promise';args={p_user_id:userId,p_receivable_id:receivableId,p_promised_amount:promisedAmount,p_promised_date:promisedDate,p_source_channel:textValue(body.sourceChannel,40),p_notes:textValue(body.notes,500),p_idempotency_key:idempotencyKey};
  }else if(action==='finance_schedule_collection'){
    const receivableId=textValue(body.receivableId,64),scheduledAt=typeof body.scheduledAt==='string'&&Number.isFinite(Date.parse(body.scheduledAt))?new Date(body.scheduledAt).toISOString():null;
    const channel=textValue(body.channel,32),preview=textValue(body.messagePreview,2000),idempotencyKey=key(body.idempotencyKey);
    if(!receivableId||!scheduledAt||!channel||!preview||!idempotencyKey||idempotencyKey.length<8){fail(res,400,'Informe recebível, data/hora futura, canal, mensagem e chave.');return true;}
    rpcName='finance_schedule_collection';args={p_user_id:userId,p_receivable_id:receivableId,p_scheduled_at:scheduledAt,p_channel:channel,p_message_preview:preview,p_idempotency_key:idempotencyKey};
  }else if(action==='finance_update_collection_schedule'){
    const scheduleId=textValue(body.scheduleId,64),status=textValue(body.status,24);
    if(!scheduleId||!['canceled','completed','failed'].includes(status||'')){fail(res,400,'Agendamento ou situação inválida.');return true;}
    rpcName='finance_update_collection_schedule';args={p_user_id:userId,p_schedule_id:scheduleId,p_status:status};
  }else if(action==='finance_create_per_action'){
    const category=textValue(body.category,40),title=textValue(body.title,180),actionTitle=textValue(body.actionTitle,180);
    const estimate=body.estimatedAmount==null||body.estimatedAmount===''?null:money(body.estimatedAmount,true);
    const dueAt=body.dueAt==null||body.dueAt===''?null:(typeof body.dueAt==='string'&&Number.isFinite(Date.parse(body.dueAt))?new Date(body.dueAt).toISOString():null);
    const idempotencyKey=key(body.idempotencyKey);
    if(!CATEGORIES.some(item=>item.key===category)||!title||!actionTitle||!idempotencyKey||idempotencyKey.length<8||(body.estimatedAmount!=null&&body.estimatedAmount!==''&&estimate===null)||(body.dueAt&&dueAt===null)){fail(res,400,'Confira categoria, ocorrência, ação e dados opcionais.');return true;}
    rpcName='finance_create_per_action';args={p_user_id:userId,p_category:category,p_source_type:textValue(body.sourceType,40),p_source_id:textValue(body.sourceId,64),p_title:title,p_limitation:textValue(body.limitation,500),p_estimated_amount:estimate,p_action_title:actionTitle,p_action_description:textValue(body.description,1000),p_due_at:dueAt,p_next_step:textValue(body.nextStep,500),p_idempotency_key:idempotencyKey};
  }else if(action==='finance_update_per_action'){
    const actionId=textValue(body.actionId,64),status=textValue(body.status,32),dueAt=body.dueAt==null||body.dueAt===''?null:(typeof body.dueAt==='string'&&Number.isFinite(Date.parse(body.dueAt))?new Date(body.dueAt).toISOString():null);
    if(!actionId||!['to_do','in_progress','waiting_third_party','waiting_confirmation','completed','canceled','not_executable'].includes(status||'')||(body.dueAt&&dueAt===null)){fail(res,400,'Confira ação, situação e prazo.');return true;}
    rpcName='finance_update_per_action';args={p_user_id:userId,p_action_id:actionId,p_status:status,p_due_at:dueAt,p_next_step:textValue(body.nextStep,500)};
  }else if(action==='finance_update_per_action_with_responsible'){
    const actionId=textValue(body.actionId,64),status=textValue(body.status,32);
    const dueAt=body.dueAt==null||body.dueAt===''?null:(typeof body.dueAt==='string'&&Number.isFinite(Date.parse(body.dueAt))?new Date(body.dueAt).toISOString():null);
    const rawResponsible=body.responsibleLabel==null?'':String(body.responsibleLabel);
    const responsibleLabel=rawResponsible.trim();
    if(!actionId||!['to_do','in_progress','waiting_third_party','waiting_confirmation','completed','canceled','not_executable'].includes(status||'')||
       (body.dueAt&&dueAt===null)||responsibleLabel.length>120){
      fail(res,400,'Confira ação, situação, prazo e responsável (até 120 caracteres).');return true;
    }
    rpcName='finance_update_per_action_with_responsible';
    args={p_user_id:userId,p_action_id:actionId,p_status:status,p_due_at:dueAt,
      p_next_step:textValue(body.nextStep,500),p_responsible_label:responsibleLabel||null};
  }else if(action==='finance_record_per_result'){
    const occurrenceId=textValue(body.occurrenceId,64),actionId=body.actionId==null||body.actionId===''?null:textValue(body.actionId,64);
    const resultType=textValue(body.resultType,40),amount=body.amount==null||body.amount===''?null:money(body.amount,true),evidenceId=body.evidenceFileId==null||body.evidenceFileId===''?null:textValue(body.evidenceFileId,64),idempotencyKey=key(body.idempotencyKey);
    if(!occurrenceId||!idempotencyKey||idempotencyKey.length<8||!['recovered_value','confirmed_saving','avoided_loss_with_evidence','non_financial'].includes(resultType||'')||(resultType==='non_financial'?(amount!==null||evidenceId!==null):(amount===null||amount<=0||!evidenceId))){fail(res,400,'Resultado financeiro exige valor positivo, comprovante e chave da operação. Resultado não financeiro não deve ter valor.');return true;}
    rpcName='finance_record_per_result';args={p_user_id:userId,p_occurrence_id:occurrenceId,p_action_id:actionId,p_result_type:resultType,p_amount:amount,p_evidence_file_id:evidenceId,p_confirmation_notes:textValue(body.confirmationNotes,1000),p_idempotency_key:idempotencyKey};
  }else if(action==='finance_confirm_receivable_discount'){
    const receivableId=textValue(body.receivableId,64),amount=money(body.amount),reason=textValue(body.reason,500),idempotencyKey=key(body.idempotencyKey);
    if(!receivableId||!amount||!reason||reason.length<3||!idempotencyKey||idempotencyKey.length<8){fail(res,400,'Informe recebível, desconto, justificativa e chave da operação.');return true;}
    rpcName='finance_confirm_receivable_discount';args={p_user_id:userId,p_receivable_id:receivableId,p_amount:amount,p_reason:reason,p_idempotency_key:idempotencyKey};
  }else if(action==='finance_create_expense'){
    const description=textValue(body.description,200),category=textValue(body.category,80),supplier=textValue(body.supplierName,160);
    const amount=money(body.amount),competenceDate=body.competenceDate?dateOnly(body.competenceDate):null,dueDate=body.dueDate?dateOnly(body.dueDate):null;
    const status=textValue(body.status,16)||'open',idempotencyKey=key(body.idempotencyKey);
    if(!description||!amount||(body.competenceDate&&!competenceDate)||(body.dueDate&&!dueDate)||!['planned','open'].includes(status)||!idempotencyKey||idempotencyKey.length<8){
      fail(res,400,'Informe descrição, valor, datas válidas e chave da operação.');return true;
    }
    rpcName='finance_create_expense';args={p_user_id:userId,p_description:description,p_category:category,p_supplier_name:supplier,p_amount:amount,p_competence_date:competenceDate,p_due_date:dueDate,p_status:status,p_idempotency_key:idempotencyKey};
  }else if(action==='finance_confirm_expense_payment'){
    const expenseId=textValue(body.expenseId,64),amountPaid=money(body.amountPaid),idempotencyKey=key(body.idempotencyKey);
    const paidAt=typeof body.paidAt==='string'&&Number.isFinite(Date.parse(body.paidAt))?new Date(body.paidAt).toISOString():null;
    const paymentMethod=body.paymentMethod==null||body.paymentMethod===''?null:textValue(body.paymentMethod,32);
    const externalReference=textValue(body.externalReference,180),evidenceFileId=body.evidenceFileId?textValue(body.evidenceFileId,64):null;
    if(!expenseId||!amountPaid||!paidAt||!idempotencyKey||idempotencyKey.length<8|| (body.paymentMethod&&!['pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia'].includes(paymentMethod||''))){
      fail(res,400,'Informe despesa, valor pago, data válida e chave da operação.');return true;
    }
    rpcName='finance_confirm_expense_payment';args={p_user_id:userId,p_expense_id:expenseId,p_amount_paid:amountPaid,p_paid_at:paidAt,p_payment_method:paymentMethod,p_external_reference:externalReference,p_evidence_file_id:evidenceFileId,p_idempotency_key:idempotencyKey};
  }else if(action==='finance_reverse_expense_payment'){
    const paymentId=textValue(body.paymentId,64),amountReversed=money(body.amountReversed),reason=textValue(body.reason,500),idempotencyKey=key(body.idempotencyKey);
    if(!paymentId||!amountReversed||!reason||reason.length<3||!idempotencyKey||idempotencyKey.length<8){fail(res,400,'Informe pagamento, valor do estorno, motivo e chave da operação.');return true;}
    rpcName='finance_reverse_expense_payment';args={p_user_id:userId,p_payment_id:paymentId,p_amount_reversed:amountReversed,p_reason:reason,p_idempotency_key:idempotencyKey};
  }else if(action==='finance_update_payment_promise'){
    const promiseId=textValue(body.promiseId,64),status=textValue(body.status,24);
    if(!promiseId||!['fulfilled','overdue','renegotiated','canceled'].includes(status||'')){fail(res,400,'Promessa ou situação inválida.');return true;}
    rpcName='finance_update_payment_promise';args={p_user_id:userId,p_promise_id:promiseId,p_status:status,p_notes:textValue(body.notes,500)};
  }else if(action==='finance_register_evidence'){
    const path=textValue(body.storagePath,500),fileName=textValue(body.fileName,255),mime=textValue(body.mimeType,100),size=Number(body.fileSize),sha=textValue(body.sha256,64);
    const entityType=textValue(body.entityType,32),entityId=textValue(body.entityId,64);
    if(!path||!path.startsWith(userId+'/')||path.includes('..')||path.includes('\\')||!fileName||!['application/pdf','image/jpeg','image/png','image/webp'].includes(mime||'')||!Number.isSafeInteger(size)||size<=0||size>10485760||!sha||!/^[0-9a-f]{64}$/.test(sha)||!['per_occurrence','expense'].includes(entityType||'')||!entityId){
      fail(res,400,'Comprovante inválido. Use PDF/JPG/PNG/WebP até 10 MB e vincule a uma ocorrência ou despesa.');return true;
    }
    const table=entityType==='per_occurrence'?'per_occurrences':'expenses';
    const linked=await supabase.from(table).select('id').eq('id',entityId).eq('user_id',userId).maybeSingle();
    if(linked.error||!linked.data){fail(res,404,'O registro vinculado não foi encontrado nesta conta.');return true;}
    const slash=path.lastIndexOf('/'),folder=path.slice(0,slash),name=path.slice(slash+1);
    const stored=await supabase.storage.from('copiloto-evidencias').list(folder,{search:name,limit:100});
    if(stored.error||!(stored.data||[]).some((item:any)=>item.name===name)){fail(res,400,'O arquivo não foi encontrado no armazenamento privado.');return true;}
    const downloaded=await supabase.storage.from('copiloto-evidencias').download(path);
    if(downloaded.error||!downloaded.data){fail(res,400,'Não foi possível ler o arquivo enviado.');return true;}
    if(downloaded.data.size!==size){fail(res,400,'O tamanho real do arquivo não confere com o informado.');return true;}
    const actualMime=downloaded.data.type||mime;
    if(actualMime!==mime){fail(res,400,'O tipo real do arquivo não confere com o informado.');return true;}
    const digest=await globalThis.crypto.subtle.digest('SHA-256',await downloaded.data.arrayBuffer());
    const actualSha=Array.from(new Uint8Array(digest)).map((value)=>value.toString(16).padStart(2,'0')).join('');
    if(actualSha!==sha){fail(res,400,'O hash SHA-256 do arquivo não confere.');return true;}
    const saved=await supabase.from('evidence_files').insert({user_id:userId,storage_path:path,file_name:fileName,mime_type:mime,file_size:size,sha256:actualSha,related_entity_type:entityType,related_entity_id:entityId}).select('id,file_name,mime_type,file_size,created_at').single();
    if(saved.error){console.error('Falha ao registrar comprovante:',saved.error.message);fail(res,503,'Não foi possível registrar os metadados do comprovante.');return true;}
    res.status(201).json({ok:true,evidence:saved.data});return true;
  }else return false;

  const result=await supabase.rpc(rpcName,args);
  if(result.error){rpcError(res,result.error,'Não foi possível concluir a operação financeira.');return true;}
  res.status(['finance_create_expected_receivable','finance_create_per_action','finance_create_expense','finance_import_bank_statement','finance_import_card_statement'].includes(action)?201:200).json({ok:true,result:result.data});
  return true;
}


export async function handleFinancialRadarRead(
  req: VercelRequest,
  res: VercelResponse,
  context: { supabase: AnyClient; user: { id: string } },
) {
  let hasAccess = false;
  try {
    hasAccess = await hasCurrentFinancialEntitlement(context.supabase, context.user.id);
  } catch (error) {
    console.error('Falha ao validar acesso ao Radar financeiro:', error instanceof Error ? error.message : 'erro desconhecido');
    return fail(res, 503, 'Não foi possível validar o acesso financeiro.');
  }
  if (!hasAccess) {
    return fail(res, 403, 'Seu período de acesso financeiro terminou. Consulte Planos e contratação para continuar.');
  }
  try {
    const radar=await loadFinancialRadar(context.supabase,context.user.id);
    return res.status(200).json({ok:true,...radar});
  } catch (error) {
    console.error('Falha ao consultar Radar financeiro:',error instanceof Error?error.message:'erro desconhecido');
    return fail(res,503,'Não foi possível carregar o Radar de Recebimentos. Seus dados foram preservados.');
  }
}
