import { describe, expect, it } from 'vitest';
import { parseBankStatementFile } from './bankStatementParser';
import { parseCardStatementCsv } from './cardStatementParser';
import { buildBankCardReconciliationSuggestions } from './bankCardReconciliation';

const bankCsv = [
  'Data;Descrição;Valor;Tipo;Referência',
  '2026-12-02;PIX recebido de cliente;150,00;Crédito;PIX-CLIENTE-001',
  '2026-12-03;Liquidação cartão NSU-001;492,55;Crédito;NSU-001',
  '2026-12-03;Liquidação cartão NSU-002;776,08;Crédito;NSU-002',
  '2026-12-03;Liquidação cartão NSU-003;1.159,32;Crédito;NSU-003',
  '2026-12-04;Liquidação cartão NSU-004;296,43;Crédito;NSU-004',
  '2026-12-04;Liquidação cartão NSU-005;576,86;Crédito;NSU-005',
  '2026-12-05;Liquidação cartão NSU-006;387,24;Crédito;NSU-006',
  '2026-12-06;Liquidação cartão NSU-008;959,10;Crédito;NSU-008',
  '2026-12-06;Tarifa bancária pacote;-12,50;Débito;TARIFA-001',
].join('\n');

const cardCsv = [
  'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido',
  '2026-12-01;Stone;NSU-001;Débito;1;500,00;7,45;492,55',
  '2026-12-01;Stone;NSU-002;Crédito à vista;1;800,00;23,92;776,08',
  '2026-12-01;Stone;NSU-003;Crédito parcelado;3;1.200,00;40,68;1.159,32',
  '2026-12-02;Stone;NSU-004;Débito;1;300,00;3,57;296,43',
  '2026-12-02;Stone;NSU-005;Crédito parcelado;6;600,00;22,14;577,86',
  '2026-12-03;Stone;NSU-006;Crédito à vista;1;400,00;12,76;387,24',
  '2026-12-03;Stone;NSU-007;Débito;1;200,00;2,38;197,62',
  '2026-12-04;Stone;NSU-008;Crédito parcelado;12;1.000,00;40,90;959,10',
].join('\n');

const size = (value: string) => new TextEncoder().encode(value).length;
const money = (value: number) => Math.round(value * 100) / 100;

describe('synthetic bank/card reconciliation example — parser regression', () => {
  it('parses the bank CSV fixture with credits, debit, PIX and operation references', () => {
    const parsed = parseBankStatementFile('extrato_bancario_exemplo.csv', bankCsv, size(bankCsv));
    expect(parsed.format).toBe('csv');
    expect(parsed.lines).toHaveLength(9);
    expect(parsed.lines.find(line => line.externalReference === 'NSU-005')).toMatchObject({
      transactionDate: '2026-12-04',
      amount: 576.86,
      direction: 'credit',
    });
    expect(parsed.lines.find(line => line.externalReference === 'TARIFA-001')).toMatchObject({
      amount: 12.5,
      direction: 'debit',
    });
  });

  it('parses all eight acquirer operations and validates gross minus actual fee equals net', () => {
    const operations = parseCardStatementCsv('operacoes_maquininha_exemplo.csv', cardCsv, size(cardCsv));
    expect(operations).toHaveLength(8);
    expect(money(operations.reduce((sum, op) => sum + op.grossAmount, 0))).toBe(5000);
    expect(money(operations.reduce((sum, op) => sum + op.feeAmount, 0))).toBe(153.8);
    for (const operation of operations) {
      expect(money(operation.grossAmount - operation.feeAmount)).toBe(operation.netAmount);
    }
    expect(operations.find(op => op.externalReference === 'NSU-007')).toMatchObject({
      grossAmount: 200,
      feeAmount: 2.38,
      netAmount: 197.62,
      effectiveRatePercent: 1.19,
    });
  });

  it('reconciles by NSU and preserves mismatches instead of inventing a settlement', () => {
    const bank = parseBankStatementFile('extrato_bancario_exemplo.csv', bankCsv, size(bankCsv)).lines;
    const cards = parseCardStatementCsv('operacoes_maquininha_exemplo.csv', cardCsv, size(cardCsv));
    const bankCredits = new Map(
      bank.filter(line => line.direction === 'credit' && line.externalReference)
        .map(line => [line.externalReference as string, line.amount]),
    );
    const exact: string[] = [];
    const mismatched: Array<{ nsu: string; difference: number }> = [];
    const missing: string[] = [];
    for (const operation of cards) {
      const credit = bankCredits.get(operation.externalReference);
      if (credit === undefined) missing.push(operation.externalReference);
      else if (money(credit - operation.netAmount) === 0) exact.push(operation.externalReference);
      else mismatched.push({ nsu: operation.externalReference, difference: money(credit - operation.netAmount) });
    }
    expect(exact).toHaveLength(6);
    expect(mismatched).toEqual([{ nsu: 'NSU-005', difference: -1 }]);
    expect(missing).toEqual(['NSU-007']);
    expect(bankCredits.has('PIX-CLIENTE-001')).toBe(true);
    expect(cards.some(op => op.externalReference === 'PIX-CLIENTE-001')).toBe(false);
  });


  it('creates automatic suggestions only for a unique NSU with an exact net settlement', () => {
    const bank = parseBankStatementFile('extrato_bancario_exemplo.csv', bankCsv, size(bankCsv)).lines
      .map((line, index) => ({ ...line, id: line.externalReference || 'BANK-' + index, status: 'pending' }));
    const cards = parseCardStatementCsv('operacoes_maquininha_exemplo.csv', cardCsv, size(cardCsv));
    const suggestions = buildBankCardReconciliationSuggestions(bank, cards);
    const values = Object.values(suggestions);

    expect(values.filter(item => item.status === 'exact')).toHaveLength(6);
    expect(values.filter(item => item.status === 'amount_mismatch')).toHaveLength(1);
    expect(suggestions['NSU-005']).toMatchObject({
      status: 'amount_mismatch',
      difference: -1,
      cardOperation: { grossAmount: 600, feeAmount: 22.14, netAmount: 577.86 },
    });
    expect(suggestions['NSU-001']).toMatchObject({
      status: 'exact',
      cardOperation: { grossAmount: 500, feeAmount: 7.45, netAmount: 492.55 },
    });
    expect(suggestions['NSU-007']).toBeUndefined();
  });

  it('blocks duplicated references on either imported file as ambiguous', () => {
    const bankLines = [
      { id: 'bank-1', direction: 'credit', status: 'pending', external_reference: 'NSU-DUP', amount: 99 },
      { id: 'bank-2', direction: 'credit', status: 'pending', external_reference: 'NSU-DUP', amount: 99 },
    ];
    const oneCardOperation = [{ external_reference: 'NSU-DUP', gross_amount: 100, fee_amount: 1, net_amount: 99 }];
    const duplicateBank = buildBankCardReconciliationSuggestions(bankLines, oneCardOperation);
    expect(duplicateBank['bank-1'].status).toBe('ambiguous');
    expect(duplicateBank['bank-2'].status).toBe('ambiguous');

    const oneBankLine = [{ id: 'bank-3', direction: 'credit', status: 'pending', external_reference: 'NSU-DUP', amount: 99 }];
    const duplicateCards = buildBankCardReconciliationSuggestions(oneBankLine, [...oneCardOperation, ...oneCardOperation]);
    expect(duplicateCards['bank-3'].status).toBe('ambiguous');
  });
});
