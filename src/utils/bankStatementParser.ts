export type BankStatementFormat = 'csv' | 'ofx';
export type BankStatementDirection = 'credit' | 'debit';

export interface ParsedBankStatementLine {
  transactionDate: string;
  amount: number;
  direction: BankStatementDirection;
  description: string;
  externalReference: string | null;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 1000;

function normalizedHeader(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseDate(value: string): string {
  const raw=value.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const day=raw.slice(0,10);
    const date=new Date(day+'T12:00:00Z');
    if(Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day)return day;
  }
  const br=raw.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
  if(br){
    const year=br[3].length===2?Number(br[3])+2000:Number(br[3]);
    const day=String(br[1]).padStart(2,'0'),month=String(br[2]).padStart(2,'0');
    const result=`${year}-${month}-${day}`;
    const date=new Date(result+'T12:00:00Z');
    if(Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===result)return result;
  }
  const compact=raw.match(/^(\d{4})(\d{2})(\d{2})/);
  if(compact){
    const result=`${compact[1]}-${compact[2]}-${compact[3]}`;
    const date=new Date(result+'T12:00:00Z');
    if(Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===result)return result;
  }
  throw new Error(`Data bancária inválida: ${raw.slice(0,30)}`);
}

function parseMoney(value: string): { amount:number; direction:BankStatementDirection } {
  let raw=value.trim().replace(/\s/g,'').replace(/R\$/gi,'').replace(/BRL/gi,'');
  if(!raw)throw new Error('Valor bancário ausente.');
  // Accept accounting parentheses as a debit, but never strip arbitrary
  // letters or scientific notation into a different monetary value.
  let negative=false;
  const parenthesized=/^\(.*\)$/.test(raw);
  if(/[()]/.test(raw)&&!parenthesized)throw new Error(`Valor bancário inválido: ${value.slice(0,30)}`);
  if(parenthesized){
    negative=true;
    raw=raw.slice(1,-1);
    if(/^[+-]/.test(raw))throw new Error(`Valor bancário inválido: ${value.slice(0,30)}`);
  }else if(raw.startsWith('-')){
    negative=true;
    raw=raw.slice(1);
  }else if(raw.startsWith('+')){
    raw=raw.slice(1);
  }
  if(/[+-]/.test(raw)||/[^0-9.,]/.test(raw))throw new Error(`Valor bancário inválido: ${value.slice(0,30)}`);
  const comma=raw.lastIndexOf(','),dot=raw.lastIndexOf('.');
  if(comma>=0&&dot>=0){
    const decimal=comma>dot?',':'.';
    raw=decimal===','?raw.replace(/\./g,'').replace(',','.'):raw.replace(/,/g,'');
  }else if(comma>=0){
    raw=raw.replace(/,/g,'.');
  }else if((raw.match(/\./g)||[]).length>1){
    const last=raw.lastIndexOf('.');
    raw=raw.slice(0,last).replace(/\./g,'')+raw.slice(last);
  }else if(dot>=0&&raw.length-dot-1===3){
    raw=raw.replace('.','');
  }
  const parsed=Number(raw);
  if(!Number.isFinite(parsed)||parsed===0||Math.abs(parsed)>999999999999.99)throw new Error(`Valor bancário inválido: ${value.slice(0,30)}`);
  const signed=negative?-Math.abs(parsed):Math.abs(parsed);
  return {amount:Math.round(Math.abs(signed)*100)/100,direction:signed<0?'debit':'credit'};
}

function splitCsvLine(line:string,delimiter:string):string[]{
  const fields:string[]=[];let field='';let quoted=false;
  for(let i=0;i<line.length;i++){
    const char=line[i];
    if(char==='"'&&quoted&&line[i+1]==='"'){field+='"';i++;continue;}
    if(char==='"'){quoted=!quoted;continue;}
    if(char===delimiter&&!quoted){fields.push(field.trim());field='';continue;}
    field+=char;
  }
  if(quoted)throw new Error('CSV com aspas não fechadas.');
  fields.push(field.trim());
  return fields;
}

function parseCsv(content:string):ParsedBankStatementLine[]{
  const text=content.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(!text)throw new Error('O CSV está vazio.');
  const lines=text.split('\n').filter(line=>line.trim().length>0);
  if(lines.length<2)throw new Error('O CSV precisa conter cabeçalho e ao menos um lançamento.');
  const sample=lines[0];
  const delimiters=[';',',','\t'];
  const delimiter=delimiters.sort((a,b)=>splitCsvLine(sample,b).length-splitCsvLine(sample,a).length)[0];
  const header=splitCsvLine(sample,delimiter).map(normalizedHeader);
  const find=(names:string[])=>header.findIndex(h=>names.includes(h));
  const dateIndex=find(['data','date','transactiondate','datamovimento','dtposted','postingdate']);
  const amountIndex=find(['valor','amount','transactionamount','valortransacao','value','amountbrl']);
  const debitIndex=find(['debito','debit','saida','withdrawal']);
  const creditIndex=find(['credito','credit','entrada','deposit']);
  const descriptionIndex=find(['descricao','description','historico','memo','nome','name','details']);
  const typeIndex=find(['tipo','type','direction','creditdebit','indicador']);
  const referenceIndex=find(['referencia','reference','fitid','idtransacao','transactionid','documento']);
  if(dateIndex<0||(amountIndex<0&&debitIndex<0&&creditIndex<0)||descriptionIndex<0)throw new Error('Cabeçalho CSV não reconhecido. Informe colunas de data, valor (ou débito/crédito) e descrição/histórico.');
  const result:ParsedBankStatementLine[]=[];
  for(const [index,line] of lines.slice(1).entries()){
    const cells=splitCsvLine(line,delimiter);
    if(cells.length<header.length)throw new Error(`Colunas incompletas na linha ${index+2}.`);
    let money:{amount:number;direction:BankStatementDirection};
    if(amountIndex>=0){
      money=parseMoney(cells[amountIndex]||'');
    }else{
      const debitRaw=debitIndex>=0?(cells[debitIndex]||'').trim():'';
      const creditRaw=creditIndex>=0?(cells[creditIndex]||'').trim():'';
      if(Boolean(debitRaw)&&Boolean(creditRaw))throw new Error(`Linha ${index+2} tem débito e crédito simultaneamente.`);
      money=debitRaw?{...parseMoney(debitRaw),direction:'debit'}:{...parseMoney(creditRaw),direction:'credit'};
    }
    let direction=money.direction;
    const type=typeIndex>=0?normalizedHeader(cells[typeIndex]||''):'';
    if(['d','debito','debit','saida','out','dr'].includes(type))direction='debit';
    if(['c','credito','credit','entrada','in','cr'].includes(type))direction='credit';
    const description=(cells[descriptionIndex]||'').trim();
    if(!description)throw new Error(`Descrição ausente na linha ${index+2}.`);
    result.push({
      transactionDate:parseDate(cells[dateIndex]||''),
      amount:money.amount,
      direction,
      description:description.slice(0,500),
      externalReference:referenceIndex>=0?(cells[referenceIndex]||'').slice(0,200)||null:null,
    });
    if(result.length>MAX_ROWS)throw new Error('O extrato excede o limite de 1.000 lançamentos por arquivo.');
  }
  return result;
}

function ofxValue(block:string,tag:string):string|null{
  const match=block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`,'i'));
  return match?.[1]?.trim()||null;
}

function parseOfx(content:string):ParsedBankStatementLine[]{
  const blocks=[...content.matchAll(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi)].map(m=>m[1]);
  if(blocks.length===0)throw new Error('Nenhuma transação STMTTRN foi encontrada no arquivo OFX.');
  if(blocks.length>MAX_ROWS)throw new Error('O extrato excede o limite de 1.000 lançamentos por arquivo.');
  return blocks.map((block,index)=>{
    const rawDate=ofxValue(block,'DTPOSTED');
    const rawAmount=ofxValue(block,'TRNAMT');
    const description=ofxValue(block,'NAME')||ofxValue(block,'MEMO')||ofxValue(block,'TRNTYPE');
    const amount=rawAmount?parseMoney(rawAmount):null;
    if(!rawDate||!amount||!description)throw new Error(`Transação OFX incompleta na posição ${index+1}.`);
    const dateMatch=rawDate.match(/^(\d{4})(\d{2})(\d{2})/);
    if(!dateMatch)throw new Error(`Data OFX inválida na posição ${index+1}.`);
    const reference=ofxValue(block,'FITID');
    return {
      transactionDate:parseDate(`${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`),
      amount:amount.amount,
      direction:amount.direction,
      description:description.slice(0,500),
      externalReference:reference?.slice(0,200)||null,
    };
  });
}

export function parseBankStatementFile(fileName:string,content:string,sizeBytes:number):{
  format:BankStatementFormat;
  lines:ParsedBankStatementLine[];
}{
  const extension=fileName.split('.').pop()?.toLowerCase();
  if(sizeBytes===0&&!content.trim()&&extension==='csv')throw new Error('O CSV está vazio.');
  if(!Number.isFinite(sizeBytes)||sizeBytes<0||sizeBytes>MAX_FILE_BYTES)throw new Error('O extrato deve ter até 2 MB.');
  if(sizeBytes===0)throw new Error('O extrato deve ter até 2 MB.');
  if(extension==='csv')return {format:'csv',lines:parseCsv(content)};
  if(extension==='ofx')return {format:'ofx',lines:parseOfx(content)};
  throw new Error('Formato não suportado. Selecione CSV ou OFX.');
}
