import { describe, expect, it } from 'vitest';
import { detectFinancialLeaks } from './financialRadar';

describe('financial radar detectors', () => {
  it('identifies all seven categories from real account records without claiming recovered money', () => {
    const detectors = detectFinancialLeaks({
      receivables: [
        { id: 'late-1', status: 'open', due_date: '2020-01-01', amount_due: 120 },
      ],
      balances: [
        { receivable_id: 'late-1', open_balance: 90 },
      ],
      payments: [
        { id: 'card-1', status: 'confirmed', payment_method: 'credito_vista', fee_withheld: 7.5 },
      ],
      adjustments: [
        { id: 'discount-1', status: 'confirmed', adjustment_type: 'discount', amount: 10 },
      ],
      expenses: [
        { id: 'tariff-1', status: 'open', category: 'Tarifa bancária', description: 'Pacote mensal', supplier_name: 'Banco A', amount: 25, due_date: '2026-12-20' },
        { id: 'interest-1', status: 'open', category: 'Encargos', description: 'Juros de atraso', supplier_name: 'Fornecedor B', amount: 14, due_date: '2026-12-20' },
        { id: 'repeat-1', status: 'open', category: 'Software', description: 'Assinatura mensal', supplier_name: 'Serviço C', amount: 39, due_date: '2026-12-20' },
        { id: 'repeat-2', status: 'planned', category: 'Software', description: 'Assinatura mensal', supplier_name: 'Serviço C', amount: 39, due_date: '2027-01-20' },
        { id: 'disputed-1', status: 'disputed', category: 'Operacional', description: 'Cobrança contestada', supplier_name: 'Fornecedor D', amount: 55, due_date: '2026-12-20' },
      ],
    });

    expect(detectors.map((item) => item.category)).toEqual([
      'inadimplencia',
      'descontos_excessivos',
      'taxas_cartao',
      'tarifas_bancarias',
      'juros_encargos',
      'gastos_desnecessarios',
      'desperdicios_financeiros',
    ]);
    expect(detectors.map((item) => item.count)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(detectors.map((item) => item.observedAmount)).toEqual([90, 10, 7.5, 25, 14, 78, 55]);
    expect(detectors.every((item) => item.status === 'review')).toBe(true);
    expect(detectors.find((item) => item.category === 'inadimplencia')?.evidenceBasis)
      .toContain('não é valor recuperado');
    expect(detectors.find((item) => item.category === 'gastos_desnecessarios')?.evidenceBasis)
      .toContain('não prova desperdício');
  });

  it('returns no-data status instead of inventing amounts when account history is empty', () => {
    const detectors = detectFinancialLeaks({
      receivables: [], balances: [], payments: [], adjustments: [], expenses: [],
    });
    expect(detectors).toHaveLength(7);
    expect(detectors.every((item) => item.status === 'no_data')).toBe(true);
    expect(detectors.every((item) => item.count === 0 && item.observedAmount === 0)).toBe(true);
  });

  it('does not mistake a recurring expense for a proven loss', () => {
    const detectors = detectFinancialLeaks({
      receivables: [], balances: [], payments: [], adjustments: [],
      expenses: [
        { id: 'a', status: 'open', category: 'Internet', supplier_name: 'Operadora X', amount: 100 },
        { id: 'b', status: 'open', category: 'Internet', supplier_name: 'Operadora X', amount: 100 },
      ],
    });
    const repeated = detectors.find((item) => item.category === 'gastos_desnecessarios');
    expect(repeated?.count).toBe(1);
    expect(repeated?.observedAmount).toBe(200);
    expect(repeated?.evidenceBasis).toContain('Repetição não prova desperdício');
  });
});
