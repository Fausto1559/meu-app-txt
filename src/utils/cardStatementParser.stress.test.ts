import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseCardStatementCsv} from './cardStatementParser';
const fixture=readFileSync(resolve(process.cwd(),'docs/testing/stress/operacoes_maquininha_stress.csv'),'utf8');
const parse=(content:string,name='stress.csv')=>parseCardStatementCsv(name,content,new TextEncoder().encode(content).length);
const header='Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido';
const row=(fee='1,00',gross='100,00',net='99,00')=>'01/12/2026;Stone;X-1;Débito;1;'+gross+';'+fee+';'+net;
describe('EXTREME card-acquirer parser stress suite',()=>{
 it('parses BRL/international notation and quoted CSV',()=>{
  const rows=parse(fixture);expect(rows).toHaveLength(4);
  expect(rows[0]).toMatchObject({machineName:'Stone',externalReference:'CARD-001',grossAmount:1000,feeAmount:14.9,netAmount:985.1,effectiveRatePercent:1.49});
  expect(rows[1]).toMatchObject({machineName:'PagSeguro',externalReference:'CARD-002',grossAmount:1500,feeAmount:43.35,netAmount:1456.65});
  expect(rows[2]).toMatchObject({paymentMethod:'credito_parcelado',installmentCount:3});
  expect(rows[3]).toMatchObject({installmentCount:12});
 });
 it.each(['2026-02-30','31/04/2026','2026-13-01'])('rejects impossible date %s',date=>expect(()=>parse(header+'\n'+date+';Stone;X-1;Débito;1;100,00;1,00;99,00')).toThrow(/Data inválida/));
 it('rejects missing identifiers and unknown payment method',()=>{
  expect(()=>parse(fixture.replace('CARD-001;',';'))).toThrow(/NSU\/referência são obrigatórios/);
  expect(()=>parse(fixture.replace('Stone;CARD-001;',';CARD-001;'))).toThrow(/Maquininha e NSU\/referência são obrigatórios/);
  expect(()=>parse(fixture.replace('Débito;1;1.000,00','Voucher;1;1000,00'))).toThrow(/Forma de pagamento não reconhecida/);
 });
 it.each(['-1,00','(1,00)','abc','1e3','R$ xyz','1000000000000,00'])('rejects invalid fee %s',fee=>expect(()=>parse(header+'\n'+row(fee))).toThrow(/Valor inválido/));
 it('rejects negative amounts and gross-fee-net inconsistencies',()=>{
  expect(()=>parse(header+'\n'+row('1,00','-100,00','-99,00'))).toThrow(/Valor inválido/);
  expect(()=>parse(header+'\n'+row('101,00','100,00','0,00'))).toThrow(/Bruto menos taxa/);
  expect(()=>parse(header+'\n'+row('1,00','100,00','98,00'))).toThrow(/Bruto menos taxa/);
 });
 it('rejects invalid installment combinations',()=>{
  for(const [method,count] of [['Débito','2'],['Crédito à vista','2'],['Crédito parcelado',''],['Crédito parcelado','1'],['Crédito parcelado','13']])
   expect(()=>parse(header+'\n01/12/2026;Stone;X-1;'+method+';'+count+';100,00;1,00;99,00')).toThrow(/parcelas inválida/);
 });
 it('rejects percentage-only and contracted-rate-only fee columns',()=>{
  const percent='Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa efetiva (%);Valor líquido\n01/12/2026;Stone;X-1;Débito;1;100,00;1,00;99,00';
  expect(()=>parse(percent)).toThrow(/percentual, não valor monetário/);
  expect(()=>parse(percent.replace('Taxa efetiva (%)','Taxa contratada'))).toThrow(/taxa efetivamente cobrada\/retida/);
 });
 it('rejects empty/header-only, unsupported extension, oversize and >1,000 rows',()=>{
  expect(()=>parse('')).toThrow(/cabeçalho e de 1 a 1.000 operações/);
  expect(()=>parse(header)).toThrow(/cabeçalho e de 1 a 1.000 operações/);
  expect(()=>parseCardStatementCsv('x.xlsx','x',1)).toThrow(/Use o CSV/);
  expect(()=>parseCardStatementCsv('x.csv','x',2*1024*1024+1)).toThrow(/até 2 MB/);
  const rows=[header,...Array.from({length:1001},(_,i)=>'01/12/2026;Stone;NSU-'+i+';Débito;1;100,00;1,00;99,00')].join('\n');
  expect(()=>parse(rows)).toThrow(/1.000 operações/);
 });
 it('accepts 1,000 operations without losing or duplicating NSUs',()=>{
  const rows=[header,...Array.from({length:1000},(_,i)=>'01/12/2026;Stone;NSU-'+i+';Débito;1;100,00;1,00;99,00')].join('\n');
  const parsed=parse(rows);expect(parsed).toHaveLength(1000);expect(new Set(parsed.map(x=>x.externalReference)).size).toBe(1000);
 });
});
