import { describe, expect, it } from 'vitest';
import { buildBankCardReconciliationSuggestions } from './bankCardReconciliation';

const bank = (id: string, reference: string, amount: number, direction = 'credit', status = 'pending') => ({
  id, external_reference: reference, amount, direction, status,
});
const card = (reference: string, gross: number, fee: number, net: number, id = 'op-1') => ({
  id, external_reference: reference, gross_amount: gross, fee_amount: fee, net_amount: net,
  machine_name: 'Stone', transaction_date: '2026-12-01',
});

describe('EXTREME bank × card reconciliation safety suite', () => {
  it('suggests an exact unique reference and does not claim that money was recovered', () => {
    const result = buildBankCardReconciliationSuggestions(
      [bank('b-1',' nsu-001 ',98.61)],
      [card('NSU-001',100,1.39,98.61)],
    );
    expect(result['b-1']).toMatchObject({ status:'exact', difference:0, matchingBankRows:1, matchingCardRows:1 });
    expect(result['b-1'].cardOperation).toMatchObject({ grossAmount:100, feeAmount:1.39, netAmount:98.61 });
    expect(result['b-1']).not.toHaveProperty('recoveredAmount');
    expect(result['b-1']).not.toHaveProperty('reconciled');
  });

  it('flags amount differences instead of auto-matching or inventing recovery', () => {
    const result = buildBankCardReconciliationSuggestions(
      [bank('b-1','NSU-002',97.61)],
      [card('NSU-002',100,1.39,98.61)],
    );
    expect(result['b-1']).toMatchObject({ status:'amount_mismatch', difference:-1 });
  });

  it('marks duplicate bank references and duplicate card references as ambiguous', () => {
    const duplicateBank = buildBankCardReconciliationSuggestions(
      [bank('b-1','DUP-1',98.61),bank('b-2','DUP-1',98.61)],
      [card('DUP-1',100,1.39,98.61)],
    );
    expect(duplicateBank['b-1'].status).toBe('ambiguous');
    expect(duplicateBank['b-2'].status).toBe('ambiguous');

    const duplicateCard = buildBankCardReconciliationSuggestions(
      [bank('b-3','DUP-2',98.61)],
      [card('DUP-2',100,1.39,98.61,'op-1'),card('DUP-2',100,1.39,98.61,'op-2')],
    );
    expect(duplicateCard['b-3'].status).toBe('ambiguous');
  });

  it('ignores bank debits, settled lines, empty references and unrelated card rows', () => {
    const result = buildBankCardReconciliationSuggestions(
      [bank('debit','NSU-1',98.61,'debit'),bank('done','NSU-2',98.61,'credit','reconciled'),bank('no-ref','',98.61)],
      [card('NSU-1',100,1.39,98.61),card('NSU-2',100,1.39,98.61),card('OTHER',100,1.39,98.61)],
    );
    expect(result).toEqual({});
  });

  it('rejects negative, non-finite, fee-over-gross and internally inconsistent amounts', () => {
    const invalid = [
      buildBankCardReconciliationSuggestions([bank('a','A',-1)],[card('A',100,1,99)]),
      buildBankCardReconciliationSuggestions([bank('b','B',99)],[card('B',100,101,0)]),
      buildBankCardReconciliationSuggestions([bank('c','C',99)],[card('C',100,1,98)]),
      buildBankCardReconciliationSuggestions([bank('d','D',99)],[card('D',Number.NaN,1,99)]),
    ];
    expect(invalid.map(x=>Object.values(x)[0]?.status)).toEqual(['invalid_values','invalid_values','invalid_values','invalid_values']);
  });

  it('treats references with case and whitespace differences as the same identifier', () => {
    const result = buildBankCardReconciliationSuggestions(
      [bank('b-1','  abc  123 ',98.61)],
      [card('ABC123',100,1.39,98.61)],
    );
    expect(result['b-1'].status).toBe('exact');
  });

  it('never suggests a match without a unique reference or a pending credit row', () => {
    const result = buildBankCardReconciliationSuggestions(
      [bank('b-1','',98.61),bank('b-2','NSU-2',98.61,'debit'),bank('b-3','NSU-3',98.61,'credit','reconciled')],
      [card('',100,1.39,98.61),card('NSU-2',100,1.39,98.61),card('NSU-3',100,1.39,98.61)],
    );
    expect(result).toEqual({});
  });
});
