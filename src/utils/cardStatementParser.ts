export type CardPaymentMethod = 'debito' | 'credito_vista' | 'credito_parcelado';

export interface ParsedCardOperation {
  transactionDate: string;
  machineName: string;
  externalReference: string;
  paymentMethod: CardPaymentMethod;
  installmentCount: number;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  effectiveRatePercent: number;
}

function header(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function date(value: string): string {
  const raw = value.trim();
  const br = raw.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const result = br
    ? `${br[3]}-${br[2].padStart(2,'0')}-${br[1].padStart(2,'0')}`
    : iso ? raw : '';
  const parsed = new Date(result + 'T12:00:00Z');
  if (!result || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== result) {
    throw new Error(`Data inválida no extrato da maquininha: ${raw.slice(0,30)}`);
  }
  return result;
}

function money(value: string): number {
  let raw = value.trim().replace(/\s/g,'').replace(/R\$/gi,'').replace(/BRL/gi,'');
  if (!raw) throw new Error('Valor monetário ausente no extrato da maquininha.');
  let negative = false;
  if (/^\(.*\)$/.test(raw)) {
    negative = true;
    raw = raw.slice(1,-1);
  }
  if (raw.startsWith('-')) {
    negative = true;
    raw = raw.slice(1);
  } else if (raw.startsWith('+')) {
    raw = raw.slice(1);
  }
  if (/[+-]/.test(raw)) throw new Error('Valor inválido no extrato da maquininha: ' + value.slice(0,30));
  // Do not sanitize alphabetic or scientific notation into a different amount.
  if (!/[0-9]/.test(raw) || /[^0-9.,]/.test(raw)) {
    throw new Error('Valor inválido no extrato da maquininha: ' + value.slice(0,30));
  }
  raw = raw.replace(/[^0-9.,]/g,'');
  const comma = raw.lastIndexOf(','), dot = raw.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    if (comma > dot) raw = raw.replace(/\./g,'').replace(',','.');
    else raw = raw.replace(/,/g,'');
  } else if (comma >= 0) raw = raw.replace(',','.');
  else if ((raw.match(/\./g)||[]).length > 1) {
    const last = raw.lastIndexOf('.');
    raw = raw.slice(0,last).replace(/\./g,'') + raw.slice(last);
  } else if (dot >= 0 && raw.length-dot-1 === 3) raw = raw.replace('.','');
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 999999999999.99 || (negative && n > 0)) {
    throw new Error('Valor inválido no extrato da maquininha: ' + value.slice(0,30));
  }
  return Math.round(n * 100) / 100;
}

function split(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let value = '', quoted = false;
  for (let i=0;i<line.length;i++) {
    const c=line[i];
    if (c === '"' && quoted && line[i+1] === '"') { value+='"'; i++; continue; }
    if (c === '"') { quoted=!quoted; continue; }
    if (c === delimiter && !quoted) { cells.push(value.trim()); value=''; continue; }
    value+=c;
  }
  if (quoted) throw new Error('CSV da maquininha contém aspas não fechadas.');
  cells.push(value.trim());
  return cells;
}

export function parseCardStatementCsv(fileName: string, content: string, sizeBytes: number): ParsedCardOperation[] {
  if (!/\.csv$/i.test(fileName)) throw new Error('Use o CSV de operações exportado pela maquininha/adquirente.');
  if (sizeBytes === 0 && !content.trim()) throw new Error('O CSV deve conter cabeçalho e de 1 a 1.000 operações.');
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || sizeBytes > 2*1024*1024 || sizeBytes === 0) throw new Error('O extrato da maquininha deve ter até 2 MB.');
  const text = content.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  const rows = text.split('\n').filter(x=>x.trim());
  if (rows.length < 2 || rows.length > 1001) throw new Error('O CSV deve conter cabeçalho e de 1 a 1.000 operações.');
  const delimiters=[';',',','\t'];
  const delimiter=delimiters.sort((a,b)=>split(rows[0],b).length-split(rows[0],a).length)[0];
  const rawHeaders=split(rows[0],delimiter);
  const headers=rawHeaders.map(header);
  const col=(names:string[])=>headers.findIndex(x=>names.includes(x));
  const ix={
    date:col(['data','date','datavenda','datatransacao']),
    machine:col(['maquininha','maquina','operadora','adquirente','terminal']),
    ref:col(['nsu','autorizacao','codigoautorizacao','referencia','idtransacao','transactionid']),
    method:col(['forma','formapagamento','modalidade','tipopagamento','paymentmethod']),
    installments:col(['parcelas','numeroparcelas','installments']),
    gross:col(['valorbruto','bruto','venda','valordavenda','grossamount']),
    fee:col(['taxacobrada','valortaxacobrada','taxaretida','valortaxaretida','valorretido','valordesconto','valordescontado','valortaxaefetiva','valormdr','mdrvalor','fee','feeamount','valorfee']),
    net:col(['valorliquido','liquido','valorpago','netamount','creditado']),
  };
  const percentageFeeColumn = rawHeaders.findIndex((value) => {
    const normalized = header(value);
    return /(taxa|mdr|fee)/.test(normalized) &&
      (/[％%]/.test(value) || /(percent(?:ual)?|pct)/.test(normalized));
  });
  if (percentageFeeColumn >= 0) {
    throw new Error('A coluna selecionada informa percentual, não valor monetário. Inclua o valor em reais efetivamente retido em cada operação.');
  }
  if (ix.fee < 0) {
    throw new Error('Cabeçalho inválido: inclua a taxa efetivamente cobrada/retida em cada operação (MDR/fee), não apenas a taxa contratada.');
  }
  if (/[％%]|(^|[^a-z])(percent(?:ual)?|pct)($|[^a-z])/i.test(rawHeaders[ix.fee])) {
    throw new Error('A coluna selecionada informa percentual, não valor monetário. Inclua o valor em reais efetivamente retido em cada operação.');
  }
  if ([ix.date,ix.machine,ix.ref,ix.method,ix.installments,ix.gross,ix.net].some(x=>x<0)) {
    throw new Error('Cabeçalho não reconhecido. O CSV precisa ter data, maquininha, NSU/referência, forma, parcelas, valor bruto e valor líquido.');
  }
  return rows.slice(1).map((row,index)=>{
    const c=split(row,delimiter);
    if (c.length < headers.length) throw new Error(`Colunas incompletas na operação ${index+1}.`);
    const transactionDate=date(c[ix.date]);
    const machineName=c[ix.machine].trim().slice(0,120);
    const externalReference=c[ix.ref].trim().slice(0,120);
    const rawMethod=header(c[ix.method]);
    const paymentMethod:CardPaymentMethod =
      ['debito','debit','debitoavista'].includes(rawMethod) ? 'debito' :
      ['creditovista','creditoavista','credit','creditonex','creditosight'].includes(rawMethod) ? 'credito_vista' :
      ['creditoparcelado','parcelado','installment','creditoinstalado'].includes(rawMethod) ? 'credito_parcelado' : (()=>{throw new Error(`Forma de pagamento não reconhecida na operação ${index+1}.`);})();
    const installmentCount=Number(c[ix.installments] || (paymentMethod==='credito_parcelado'?'':'1'));
    if (!machineName || !externalReference) throw new Error(`Maquininha e NSU/referência são obrigatórios na operação ${index+1}.`);
    if (!Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 12 ||
      (paymentMethod==='debito' && installmentCount!==1) ||
      (paymentMethod==='credito_vista' && installmentCount!==1) ||
      (paymentMethod==='credito_parcelado' && installmentCount<2)) {
      throw new Error(`Quantidade de parcelas inválida na operação ${index+1}.`);
    }
    const grossAmount=money(c[ix.gross]), feeAmount=money(c[ix.fee]), netAmount=money(c[ix.net]);
    if (grossAmount<=0 || feeAmount<0 || netAmount<0 || Math.round((grossAmount-feeAmount)*100)!==Math.round(netAmount*100)) {
      throw new Error(`Bruto menos taxa não corresponde ao líquido na operação ${index+1}. Confira o extrato.`);
    }
    return {
      transactionDate,machineName,externalReference,paymentMethod,installmentCount,
      grossAmount,feeAmount,netAmount,
      effectiveRatePercent:Math.round((feeAmount/grossAmount)*1000000)/10000,
    };
  });
}
