import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseBankStatementFile } from './bankStatementParser';

const fixture = readFileSync(resolve(process.cwd(), 'docs/testing/stress/extrato_bancario_stress.csv'), 'utf8');
const parse = (name: string, content: string) => parseBankStatementFile(name, content, new TextEncoder().encode(content).length);

describe('EXTREME bank statement parser stress suite', () => {
  it('parses BOM, quoted delimiters, escaped quotes, currency symbols, parentheses and mixed date formats', () => {
    const parsed = parse('stress.csv', '\uFEFF' + fixture);
    expect(parsed.lines).toHaveLength(5);
    expect(parsed.lines[0]).toMatchObject({ transactionDate: '2026-12-01', amount: 1234.56, direction: 'credit', description: 'PIX; cliente "A"', externalReference: 'PIX-001' });
    expect(parsed.lines[1]).toMatchObject({ transactionDate: '2026-12-02', amount: 12.5, direction: 'debit' });
    expect(parsed.lines[2]).toMatchObject({ transactionDate: '2026-12-03', amount: 89.9, direction: 'debit' });
    expect(parsed.lines[3]).toMatchObject({ transactionDate: '2026-12-04', amount: 1234.56, direction: 'credit' });
    expect(parsed.lines[4]).toMatchObject({ transactionDate: '2026-12-05', amount: 45.67, direction: 'credit' });
  });

  it.each(['2026-02-30','31/04/2026','2026-13-01','2026-00-01','2026-12-00'])('rejects impossible calendar date %s', date => {
    const csv = 'Data;Descrição;Valor\n' + date + ';Teste;10,00';
    expect(() => parse('bad.csv', csv)).toThrow(/Data bancária inválida/);
  });

  it.each(['0,00','-0,00','abc','1e6','9999999999999,00'])('rejects zero, malformed or out-of-range amounts %s', amount => {
    const csv = 'Data;Descrição;Valor\n01/12/2026;Teste;' + amount;
    expect(() => parse('bad.csv', csv)).toThrow(/Valor bancário inválido/);
  });

  it('rejects conflicting debit and credit columns on the same row', () => {
    const csv = 'Data;Descrição;Débito;Crédito\n01/12/2026;Conflito;10,00;10,00';
    expect(() => parse('bad.csv', csv)).toThrow(/débito e crédito simultaneamente/);
  });

  it('rejects unclosed quoted fields and missing descriptions', () => {
    expect(() => parse('bad.csv', 'Data;Descrição;Valor\n01/12/2026;"aberto;10,00')).toThrow(/aspas não fechadas/);
    expect(() => parse('bad.csv', 'Data;Descrição;Valor\n01/12/2026;;10,00')).toThrow(/Descrição ausente/);
  });

  it('rejects empty input, header-only input, invalid size and unsupported extension', () => {
    expect(() => parse('empty.csv', '')).toThrow(/CSV está vazio/);
    expect(() => parse('header.csv', 'Data;Descrição;Valor')).toThrow(/cabeçalho e ao menos um lançamento/);
    expect(() => parseBankStatementFile('x.csv','x',0)).toThrow(/até 2 MB/);
    expect(() => parseBankStatementFile('x.xlsx','x',1)).toThrow(/Formato não suportado/);
  });

  it('accepts the maximum row count and rejects the next row', () => {
    const rows = ['Data;Descrição;Valor', ...Array.from({length:1000},(_,i)=>`01/12/2026;Linha ${i};1,00`)];
    expect(parse('max.csv', rows.join('\n')).lines).toHaveLength(1000);
    rows.push('01/12/2026;Linha extra;1,00');
    expect(() => parse('over.csv', rows.join('\n'))).toThrow(/1.000 lançamentos/);
  });

  it('never silently treats an ambiguous malformed numeric as a valid amount', () => {
    const csv = 'Data;Descrição;Valor\n01/12/2026;Teste;12,34,56';
    expect(() => parse('bad.csv', csv)).toThrow(/Valor bancário inválido/);
  });
});
