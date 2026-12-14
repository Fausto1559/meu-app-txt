import { describe, expect, it } from 'vitest';
import { parseCardStatementCsv } from './cardStatementParser';

describe('taxa contratada versus taxa efetiva por operação da maquininha', () => {
  const csv = [
    'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido',
    '14/12/2026;Stone;NSU-001;Débito;1;100,00;1,39;98,61',
    '14/12/2026;Stone;NSU-002;Crédito à vista;1;200,00;6,18;193,82',
    '14/12/2026;Stone;NSU-003;Crédito parcelado;6;300,00;18,00;282,00',
  ].join('\n');

  it('parses each sale separately and computes the effective rate from the fee actually withheld', () => {
    const rows = parseCardStatementCsv('operacoes.csv', csv, new TextEncoder().encode(csv).length);
    expect(rows).toHaveLength(3);
    expect(rows.map(x=>x.effectiveRatePercent)).toEqual([1.39,3.09,6]);
    expect(rows[2]).toMatchObject({ paymentMethod:'credito_parcelado', installmentCount:6, grossAmount:300, feeAmount:18, netAmount:282 });
  });

  it('rejects a statement when gross minus fee does not equal net on a specific operation', () => {
    const bad=csv.replace('300,00;18,00;282,00','300,00;18,00;281,90');
    expect(()=>parseCardStatementCsv('operacoes.csv',bad,new TextEncoder().encode(bad).length)).toThrow(/não corresponde ao líquido na operação 3/);
  });

  it('rejects parcelled credit without installment count, unsupported method and missing operation reference', () => {
    const missingInstallments=csv.replace('Crédito parcelado;6;','Crédito parcelado;;');
    expect(()=>parseCardStatementCsv('operacoes.csv',missingInstallments,new TextEncoder().encode(missingInstallments).length)).toThrow(/parcelas inválida/);
    const unknown=csv.replace('Crédito à vista','Voucher');
    expect(()=>parseCardStatementCsv('operacoes.csv',unknown,new TextEncoder().encode(unknown).length)).toThrow(/Forma de pagamento não reconhecida/);
    const noRef=csv.replace('NSU-001;',';');
    expect(()=>parseCardStatementCsv('operacoes.csv',noRef,new TextEncoder().encode(noRef).length)).toThrow(/NSU\/referência são obrigatórios/);
  });

  it('requires the actual withheld fee column and never substitutes a contracted rate column', () => {
    const contractedOnly = [
      'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa contratada;Valor líquido',
      '14/12/2026;Stone;NSU-009;Débito;1;100,00;1,39;98,61',
    ].join('\n');
    expect(() => parseCardStatementCsv('operacoes.csv',contractedOnly,new TextEncoder().encode(contractedOnly).length))
      .toThrow(/taxa efetivamente cobrada\/retida/i);
  });

  it.each(['-1,39','(1,39)'])('rejects negative fee value %s instead of converting it into a positive fee', (negativeFee) => {
    const negative = csv
      .replace('1,39;98,61', `${negativeFee};101,39`);
    expect(() => parseCardStatementCsv('operacoes.csv',negative,new TextEncoder().encode(negative).length))
      .toThrow(/Valor inválido no extrato da maquininha/i);
  });

  it('rejects percentage-only fee columns even when a sample row could reconcile by coincidence', () => {
    const percentageOnly = [
      'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Valor taxa efetiva (%);Valor líquido',
      '14/12/2026;Stone;NSU-010;Débito;1;100,00;2,39;97,61',
    ].join('\n');
    expect(() => parseCardStatementCsv('operacoes.csv',percentageOnly,new TextEncoder().encode(percentageOnly).length))
      .toThrow(/percentual, não valor monetário/i);
  });

  it('requires an operation-level CSV, not a bank statement or aggregate settlement', () => {
    expect(()=>parseCardStatementCsv('conta.ofx',csv,csv.length)).toThrow(/Use o CSV/);
    expect(()=>parseCardStatementCsv('operacoes.csv','Data;Valor\n14/12/2026;100',25)).toThrow(/Cabeçalho inválido: inclua a taxa efetivamente cobrada\/retida/i);
  });
});
