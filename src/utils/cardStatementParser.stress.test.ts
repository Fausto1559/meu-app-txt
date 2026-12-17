import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseCardStatementCsv } from './cardStatementParser';

const fixture = readFileSync(resolve(process.cwd(), 'docs/testing/stress/operacoes_maquininha_stress.csv'), 'utf8');
const parse = (content: string, name = 'stress.csv') => parseCardStatementCsv(name, content, new TextEncoder().encode(content).length);

describe('EXTREME card-acquirer parser stress suite', () => {
  it('parses mixed Brazilian and international numeric notation and quoted CSV fields', () => {
    const rows = parse(fixture);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ machineName: 'Stone', externalReference: 'CARD-001', grossAmount: 1000, feeAmount: 14.9, netAmount: 985.1, effectiveRatePercent: 1.49 });
    expect(rows[1]).toMatchObject({ machineName: 'PagSeguro', externalReference: 'CARD-002', grossAmount: 1500, feeAmount: 43.35, netAmount: 1456.65 });
    expect(rows[2]).toMatchObject({ paymentMethod: 'credito_parcelado', installmentCount: 3 });
    expect(rows[3]).toMatchObject({ installmentCount: 12 });
  });

  it.each(['2026-02-30','31/04/2026','2026-13-01'])('rejects impossible transaction date %s', date => {
    const csv = 'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido\n' + date + ';Stone;X-1;Débito;1;100,00;1,00;99,00';
    expect(() => parse(csv)).toThrow(/Data inválida/);
  });

  it('rejects duplicate/missing identifiers, unknown acquirer and unknown payment type', () => {
    const noReference = fixture.replace('CARD-001;', ';');
    expect(() => parse(noReference)).toThrow(/NSU\/referência são obrigatórios/);
    const noMachine = fixture.replace('Stone;CARD-001;', ';CARD-001;');
    expect(() => parse(noMachine)).toThrow(/Maquininha e NSU\/referência são obrigatórios/);
    const unknown = fixture.replace('Débito;1;1.000,00','Voucher;1;1000,00');
    expect(() => parse(unknown)).toThrow(/Forma de pagamento não reconhecida/);
  });

  it.each(['-1,00','(1,00)','abc','1000000000000,00'])('rejects invalid or negative fee %s', fee => {
    const csv = 'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido\n01/12/2026;Stone;X-1;Débito;1;100,00;' + fee + ';99,00';
    expect(() => parse(csv)).toThrow(/Valor inválido/);
  });

  it('rejects fee greater than gross, net inconsistency, and negative net', () => {
    const base = 'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido\n01/12/2026;Stone;X-1;Débito;1;100,00;1,00;99,00';
    expect(() => parse(base.replace('100,00;1,00;99,00','100,00;101,00;0,00'))).toThrow(/Bruto menos taxa/);
    expect(() => parse(base.replace('100,00;1,00;99,00','100,00;1,00;98,00'))).toThrow(/Bruto menos taxa/);
    expect(() => parse(base.replace('100,00;1,00;99,00','100,00;101,00;-1,00'))).toThrow(/Valor inválido/);
  });

  it('rejects malformed installments and debit/one-shot credit with multiple installments', () => {
    const base = 'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido\n01/12/2026;Stone;X-1;Débito;1;100,00;1,00;99,00';
    expect(() => parse(base.replace(';Débito;1;',';Débito;2;'))).toThrow(/parcelas inválida/);
    expect(() => parse(base.replace(';Débito;1;',';Crédito à vista;2;'))).toThrow(/parcelas inválida/);
    expect(() => parse(base.replace(';Débito;1;',';Crédito parcelado;;'))).toThrow(/parcelas inválida/);
    expect(() => parse(base.replace(';Débito;1;',';Crédito parcelado;1;'))).toThrow(/parcelas inválida/);
    expect(() => parse(base.replace(';Débito;1;',';Crédito parcelado;13;'))).toThrow(/parcelas inválida/);
  });

  it('rejects percentage-only fee columns and contracted-rate-only exports', () => {
    const percent = 'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa efetiva (%);Valor líquido\n01/12/2026;Stone;X-1;Débito;1;100,00;1,00;99,00';
    expect(() => parse(percent)).toThrow(/percentual, não valor monetário/);
    const contracted = percent.replace('Taxa efetiva (%)','Taxa contratada');
    expect(() => parse(contracted)).toThrow(/taxa efetivamente cobrada\/retida/);
  });

  it('rejects bad extension, empty/header-only files, oversized files, and more than 1,000 operations', () => {
    expect(() => parse(fixture,'bank.ofx')).toThrow(/Use o CSV/);
    expect(() => parse('')).toThrow(/cabeçalho e de 1 a 1.000 operações/);
    expect(() => parse('Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido')).toThrow(/cabeçalho e de 1 a 1.000 operações/);
    expect(() => parseCardStatementCsv('x.csv','x',2*1024*1024+1)).toThrow(/até 2 MB/);
    const header='Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido';
    const rows=[header,...Array.from({length:1001},(_,i)=>`01/12/2026;Stone;NSU-${i};Débito;1;100,00;1,00;99,00`)].join('\n');
    expect(() => parse(rows)).toThrow(/1.000 operações/);
  });
});
