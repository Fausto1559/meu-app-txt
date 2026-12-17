import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseBankStatementFile } from './bankStatementParser';
import { parseCardStatementCsv } from './cardStatementParser';
import { buildBankCardReconciliationSuggestions } from './bankCardReconciliation';

const fixtures = resolve(process.cwd(), 'docs/testing/stress');
const read = (name: string) => readFileSync(resolve(fixtures, name), 'utf8');
const bytes = (value: string) => new TextEncoder().encode(value).length;

describe('financial stress fixtures — hostile CSV formats', () => {
  it('parses BOM-free bank fixture with quoted delimiters, escaped quotes, BRL, parentheses, signed and mixed-locale amounts', () => {
    const csv = read('extrato_bancario_stress.csv');
    const parsed = parseBankStatementFile('extrato_bancario_stress.csv', csv, bytes(csv));
    expect(parsed.lines).toHaveLength(5);
    expect(parsed.lines[0]).toMatchObject({ amount: 1234.56, direction: 'credit', description: 'PIX; cliente "A"' });
    expect(parsed.lines[1]).toMatchObject({ amount: 12.5, direction: 'debit' });
    expect(parsed.lines[2]).toMatchObject({ amount: 89.9, direction: 'debit' });
    expect(parsed.lines[3]).toMatchObject({ amount: 1234.56, direction: 'credit' });
    expect(parsed.lines[4]).toMatchObject({ amount: 45.67, direction: 'credit' });
  });

  it('parses card fixture across providers, delimiters inside quotes, escaped quotes and locale formats', () => {
    const csv = read('operacoes_maquininha_stress.csv');
    const parsed = parseCardStatementCsv('operacoes_maquininha_stress.csv', csv, bytes(csv));
    expect(parsed).toHaveLength(4);
    expect(parsed.map(x => x.machineName)).toEqual(['Stone','PagSeguro','Cielo','Stone']);
    expect(parsed[0]).toMatchObject({ grossAmount: 1000, feeAmount: 14.9, netAmount: 985.1, paymentMethod: 'debito' });
    expect(parsed[1]).toMatchObject({ grossAmount: 1500, feeAmount: 43.35, netAmount: 1456.65, paymentMethod: 'credito_vista' });
    expect(parsed[2]).toMatchObject({ installmentCount: 3, grossAmount: 2000, feeAmount: 67.8, netAmount: 1932.2 });
    expect(parsed[3]).toMatchObject({ installmentCount: 12, grossAmount: 999.99, feeAmount: 39, netAmount: 960.99 });
  });

  it('rejects malformed quotes and impossible calendar dates instead of silently normalizing', () => {
    const malformed = 'Data;Descrição;Valor\n01/12/2026;"aberto;10,00';
    expect(() => parseBankStatementFile('bad.csv', malformed, bytes(malformed))).toThrow(/aspas não fechadas/);
    const impossible = 'Data;Descrição;Valor\n31/02/2026;PIX;10,00';
    expect(() => parseBankStatementFile('bad.csv', impossible, bytes(impossible))).toThrow(/Data bancária inválida/);
  });

  it('rejects zero, negative, non-finite and excessive bank values', () => {
    for (const amount of ['0,00','-9999999999999,00','abc','9999999999999,00']) {
      const csv = 'Data;Descrição;Valor\n01/12/2026;Teste;'+amount;
      expect(() => parseBankStatementFile('bad.csv', csv, bytes(csv))).toThrow(/Valor bancário inválido/);
    }
  });

  it('rejects card arithmetic drift, invalid installments, negative fees and percentage masquerading as money', () => {
    const base = 'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido\n01/12/2026;Stone;A-1;Débito;1;100,00;1,00;99,00';
    const cases = [
      base.replace('99,00','98,99'),
      base.replace('Débito;1;','Débito;2;'),
      base.replace('1,00;99,00','-1,00;101,00'),
      'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa efetiva (%) ;Valor líquido\n01/12/2026;Stone;A-1;Débito;1;100,00;1,00;99,00',
    ];
    for (const csv of cases) expect(() => parseCardStatementCsv('bad.csv', csv, bytes(csv))).toThrow();
  });
});

describe('bank × card reconciliation adversarial controls', () => {
  const operation = (overrides: Record<string, unknown> = {}) => ({
    id: 'card-1', external_reference: 'NSU-1', machine_name: 'Stone',
    transaction_date: '2026-12-01', gross_amount: 100, fee_amount: 2, net_amount: 98,
    ...overrides,
  });
  const bank = (overrides: Record<string, unknown> = {}) => ({
    id: 'bank-1', external_reference: ' nsu-1 ', amount: 98, direction: 'credit', status: 'pending',
    ...overrides,
  });

  it('suggests exact match case/whitespace-insensitively without mutating or confirming a receivable', () => {
    const line = bank();
    const suggestions = buildBankCardReconciliationSuggestions([line], [operation()]);
    expect(suggestions['bank-1']).toMatchObject({ status: 'exact', difference: 0, matchingBankRows: 1, matchingCardRows: 1 });
    expect(line.status).toBe('pending');
    expect(Object.keys(line)).not.toContain('reconciled_at');
  });

  it('flags amount mismatch and never calls a positive difference recovered money', () => {
    const result = buildBankCardReconciliationSuggestions([bank({ amount: 97 })], [operation()])['bank-1'];
    expect(result).toMatchObject({ status: 'amount_mismatch', difference: -1 });
    expect(result).not.toHaveProperty('recoveredAmount');
  });

  it('marks duplicate bank or card references ambiguous rather than double-counting', () => {
    const duplicateBank = buildBankCardReconciliationSuggestions([bank(), bank({ id: 'bank-2' })], [operation()]);
    expect(duplicateBank['bank-1'].status).toBe('ambiguous');
    expect(duplicateBank['bank-2'].status).toBe('ambiguous');
    const duplicateCard = buildBankCardReconciliationSuggestions([bank()], [operation(), operation({ id: 'card-2' })]);
    expect(duplicateCard['bank-1'].status).toBe('ambiguous');
  });

  it('ignores debits, already processed rows and rows without a stable reference', () => {
    const rows = [
      bank({ id: 'debit', direction: 'debit' }),
      bank({ id: 'done', status: 'reconciled' }),
      bank({ id: 'no-ref', external_reference: null }),
    ];
    expect(buildBankCardReconciliationSuggestions(rows, [operation()])).toEqual({});
  });

  it('rejects invalid financial arithmetic and negative amounts from automatic suggestion', () => {
    expect(buildBankCardReconciliationSuggestions([bank()], [operation({ fee_amount: 110, net_amount: -10 })])['bank-1'].status)
      .toBe('invalid_values');
    expect(buildBankCardReconciliationSuggestions([bank({ amount: -98 })], [operation()])['bank-1'].status)
      .toBe('invalid_values');
  });

  it('does not match a missing reference, and does not treat a debit with same NSU as a credit', () => {
    expect(buildBankCardReconciliationSuggestions([bank({ external_reference: 'OTHER' })], [operation()])).toEqual({});
    expect(buildBankCardReconciliationSuggestions([bank({ direction: 'debit' })], [operation()])).toEqual({});
  });
});
