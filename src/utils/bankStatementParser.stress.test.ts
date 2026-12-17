import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseBankStatementFile } from './bankStatementParser';
const fixture=readFileSync(resolve(process.cwd(),'docs/testing/stress/extrato_bancario_stress.csv'),'utf8');
const parse=(name:string,content:string)=>parseBankStatementFile(name,content,new TextEncoder().encode(content).length);
describe('EXTREME bank statement parser stress suite',()=>{
 it('parses BOM, quoted delimiters, currency symbols, parentheses and mixed dates',()=>{
  const parsed=parse('stress.csv','\uFEFF'+fixture); expect(parsed.lines).toHaveLength(5);
  expect(parsed.lines[0]).toMatchObject({transactionDate:'2026-12-01',amount:1234.56,direction:'credit',description:'PIX; cliente "A"',externalReference:'PIX-001'});
  expect(parsed.lines[1]).toMatchObject({transactionDate:'2026-12-02',amount:12.5,direction:'debit'});
  expect(parsed.lines[2]).toMatchObject({transactionDate:'2026-12-03',amount:89.9,direction:'debit'});
  expect(parsed.lines[3]).toMatchObject({transactionDate:'2026-12-04',amount:1234.56,direction:'credit'});
  expect(parsed.lines[4]).toMatchObject({transactionDate:'2026-12-05',amount:45.67,direction:'credit'});
 });
 it.each(['2026-02-30','31/04/2026','2026-13-01','2026-00-01','2026-12-00'])('rejects impossible date %s',date=>expect(()=>parse('bad.csv','Data;Descrição;Valor\n'+date+';Teste;10,00')).toThrow(/Data bancária inválida/));
 it.each(['0,00','-0,00','abc','1e6','1E+6','R$ 1e3','12abc34','9999999999999,00'])('rejects malformed/out-of-range amount %s',amount=>expect(()=>parse('bad.csv','Data;Descrição;Valor\n01/12/2026;Teste;'+amount)).toThrow(/Valor bancário inválido/));
 it.each(['1e6','1E+6','R$ 1e3','12abc34','1,2,3','--10,00','10-','(10,00','10,00)'])('rejects malformed amount syntax %s',amount=>expect(()=>parse('bad.csv','Data;Descrição;Valor\n01/12/2026;Teste;'+amount)).toThrow(/Valor bancário inválido/));
 it.each(['+10,00','-10,00','(10,00)'])('handles signed amount %s',amount=>{
  const line=parse('signed.csv','Data;Descrição;Valor\n01/12/2026;Teste;'+amount).lines[0];
  expect(line.amount).toBe(10); expect(line.direction).toBe(amount.startsWith('+')?'credit':'debit');
 });
 it('rejects conflicting debit and credit',()=>expect(()=>parse('bad.csv','Data;Descrição;Débito;Crédito\n01/12/2026;Conflito;10,00;10,00')).toThrow(/débito e crédito simultaneamente/));
 it('rejects unclosed quotes and missing descriptions',()=>{
  expect(()=>parse('bad.csv','Data;Descrição;Valor\n01/12/2026;"aberto;10,00')).toThrow(/aspas não fechadas/);
  expect(()=>parse('bad.csv','Data;Descrição;Valor\n01/12/2026;;10,00')).toThrow(/Descrição ausente/);
 });
 it('rejects empty/header-only files, invalid size and unsupported extension',()=>{
  expect(()=>parse('empty.csv','')).toThrow(/CSV está vazio/);
  expect(()=>parseBankStatementFile('x.csv','x',0)).toThrow(/até 2 MB/);
  expect(()=>parse('header.csv','Data;Descrição;Valor')).toThrow(/cabeçalho e ao menos um lançamento/);
  expect(()=>parseBankStatementFile('x.xlsx','x',1)).toThrow(/Formato não suportado/);
 });
 it('accepts 1,000 rows and rejects 1,001',()=>{
  const rows=['Data;Descrição;Valor',...Array.from({length:1000},(_,i)=>'01/12/2026;Linha '+i+';1,00')];
  expect(parse('max.csv',rows.join('\n')).lines).toHaveLength(1000);
  rows.push('01/12/2026;Linha extra;1,00'); expect(()=>parse('over.csv',rows.join('\n'))).toThrow(/1.000 lançamentos/);
 });
 it('rejects ambiguous malformed numeric',()=>expect(()=>parse('bad.csv','Data;Descrição;Valor\n01/12/2026;Teste;12,34,56')).toThrow(/Valor bancário inválido/));
});
