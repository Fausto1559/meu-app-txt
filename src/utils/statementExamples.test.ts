import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBankStatementFile } from './bankStatementParser';
import { parseCardStatementCsv } from './cardStatementParser';

const sampleDirectory = resolve(process.cwd(), 'docs/testing/exemplos-conciliacao-2026-12-16');

function readSample(name: string): string {
  return readFileSync(resolve(sampleDirectory, name), 'utf8');
}

function cents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

describe('demonstrative bank/card reconciliation files', () => {
  const bankCsv = readSample('extrato_bancario_exemplo.csv');
  const cardCsv = readSample('operacoes_maquininha_exemplo.csv');
  const contractCsv = readSample('taxas_contratadas_exemplo.csv');

  it('parses both supplied examples and reconciles card settlements by NSU', () => {
    const bank = parseBankStatementFile('extrato_bancario_exemplo.csv', bankCsv, Buffer.byteLength(bankCsv)).lines;
    const operations = parseCardStatementCsv('operacoes_maquininha_exemplo.csv', cardCsv, Buffer.byteLength(cardCsv));
    const bankCredits = new Map(bank.filter((line) => line.direction === 'credit' && line.externalReference)
      .map((line) => [line.externalReference as string, line.amount]));

    expect(operations).toHaveLength(8);
    expect(cents(operations.reduce((sum, item) => sum + item.grossAmount, 0))).toBe(5000);

    const reconciled = operations.filter((item) => bankCredits.has(item.externalReference));
    const missing = operations.filter((item) => !bankCredits.has(item.externalReference)).map((item) => item.externalReference);
    const differences = reconciled.map((item) => ({
      reference: item.externalReference,
      bankDifference: cents((bankCredits.get(item.externalReference) || 0) - item.netAmount),
    })).filter((item) => item.bankDifference !== 0);

    expect(reconciled).toHaveLength(7);
    expect(differences).toEqual([{ reference: 'NSU-005', bankDifference: -1 }]);
    expect(missing).toEqual(['NSU-007']);
  });

  it('compares every operation with the matching illustrative contractual rate', () => {
    const rows = contractCsv.trim().split(/\r?\n/).slice(1).map((line) => line.split(';'));
    const contracts = new Map(rows.map((row) => [
      [row[0], row[2], row[3]].join('|'),
      { rate: Number(row[4].replace(',', '.')), fixed: Number(row[5].replace(',', '.')) },
    ]));
    const operations = parseCardStatementCsv('operacoes_maquininha_exemplo.csv', cardCsv, Buffer.byteLength(cardCsv));
    const positiveDifferences = operations.map((item) => {
      const contract = contracts.get(['stone', item.paymentMethod, String(item.installmentCount)].join('|'));
      expect(contract).toBeDefined();
      const expectedFee = cents(item.grossAmount * (contract?.rate || 0) / 100 + (contract?.fixed || 0));
      return cents(item.feeAmount - expectedFee);
    }).filter((difference) => difference > 0);

    expect(positiveDifferences).toHaveLength(5);
    expect(cents(positiveDifferences.reduce((sum, difference) => sum + difference, 0))).toBe(7.3);
  });
});
