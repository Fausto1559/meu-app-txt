import { describe, expect, it } from 'vitest';
import { detectFinancialLeaks } from './financialRadar';

function localToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function shiftDay(day: string, offset: number): string {
  const value = new Date(day + 'T12:00:00-03:00');
  value.setDate(value.getDate() + offset);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(value);
}
function byCategory(rows: any[], category: string) {
  const row = rows.find((item) => item.category === category);
  if (!row) throw new Error('Detector not returned: ' + category);
  return row;
}

describe('P.E.R. seven financial detectors', () => {
  it('detects seven review signals from real account records without claiming recovered money', () => {
    const today = localToday();
    const recent = shiftDay(today, -4);
    const detectors = detectFinancialLeaks({
      receivables: [
        { id: 'overdue-1', status: 'open', due_date: shiftDay(today, -1), amount_due: 100 },
      ],
      balances: [
        { receivable_id: 'overdue-1', open_balance: 75 },
      ],
      payments: [
        { id: 'card-1', status: 'confirmed', payment_method: 'credito_vista', fee_withheld: 5 },
      ],
      adjustments: [
        { id: 'discount-1', status: 'confirmed', adjustment_type: 'discount', amount: 20 },
      ],
      expenses: [
        { id: 'tariff-1', status: 'open', category: 'Tarifas bancárias', description: 'Pacote de serviços', supplier_name: 'Banco A', amount: 20, competence_date: recent },
        { id: 'interest-1', status: 'open', category: 'Juros', description: 'Juros rotativo', supplier_name: 'Banco B', amount: 10, competence_date: recent },
        { id: 'repeat-1', status: 'open', category: 'Assinaturas', description: 'Software', supplier_name: 'Fornecedor C', amount: 30, competence_date: recent },
        { id: 'repeat-2', status: 'open', category: 'Assinaturas', description: 'Armazenamento', supplier_name: 'Fornecedor C', amount: 15, competence_date: today },
        { id: 'duplicate-1', status: 'open', category: 'Serviços', description: 'Mensalidade', supplier_name: 'Fornecedor D', amount: 40, competence_date: recent },
        { id: 'duplicate-2', status: 'open', category: 'Serviços', description: 'Mensalidade', supplier_name: 'Fornecedor D', amount: 40, competence_date: today },
        { id: 'disputed-1', status: 'disputed', category: 'Serviços', description: 'Lançamento contestado', supplier_name: 'Fornecedor E', amount: 12, competence_date: recent },
        { id: 'old-tariff', status: 'open', category: 'Tarifa bancária', description: 'Tarifa antiga', supplier_name: 'Banco F', amount: 99, competence_date: shiftDay(today, -120) },
      ],
    });

    expect(detectors).toHaveLength(7);
    expect(byCategory(detectors, 'inadimplencia')).toMatchObject({ status: 'review', count: 1, observedAmount: 75 });
    expect(byCategory(detectors, 'descontos_excessivos')).toMatchObject({ status: 'review', count: 1, observedAmount: 20 });
    expect(byCategory(detectors, 'taxas_cartao')).toMatchObject({ status: 'review', count: 1, observedAmount: 5 });
    expect(byCategory(detectors, 'tarifas_bancarias')).toMatchObject({ status: 'review', count: 1, observedAmount: 20 });
    expect(byCategory(detectors, 'juros_encargos')).toMatchObject({ status: 'review', count: 1, observedAmount: 10 });
    expect(byCategory(detectors, 'gastos_desnecessarios')).toMatchObject({ status: 'review', count: 2, observedAmount: 125 });
    expect(byCategory(detectors, 'desperdicios_financeiros')).toMatchObject({ status: 'review', count: 2, observedAmount: 52 });

    for (const item of detectors) {
      expect(item.evidenceBasis).toBeTruthy();
      expect(item.status).not.toBe('recovered');
      expect(item.items.length).toBeGreaterThan(0);
    }
  });

  it('returns seven no-data results for an empty account', () => {
    const detectors = detectFinancialLeaks({
      receivables: [], balances: [], payments: [], adjustments: [], expenses: [],
    });
    expect(detectors).toHaveLength(7);
    expect(detectors.every((item) => item.status === 'no_data' && item.count === 0 && item.observedAmount === 0)).toBe(true);
  });

  it('does not count canceled expenses, stale expenses or non-confirmed card fees', () => {
    const today = localToday();
    const detectors = detectFinancialLeaks({
      receivables: [],
      balances: [],
      payments: [
        { id: 'card-pending', status: 'reported', payment_method: 'credito_vista', fee_withheld: 50 },
      ],
      adjustments: [],
      expenses: [
        { id: 'cancelled-tariff', status: 'canceled', category: 'Tarifa bancária', supplier_name: 'Banco', amount: 80, competence_date: today },
        { id: 'old-tariff', status: 'open', category: 'Tarifa bancária', supplier_name: 'Banco', amount: 80, competence_date: shiftDay(today, -120) },
      ],
    });
    expect(byCategory(detectors, 'taxas_cartao')).toMatchObject({ status: 'no_data', count: 0, observedAmount: 0 });
    expect(byCategory(detectors, 'tarifas_bancarias')).toMatchObject({ status: 'no_data', count: 0, observedAmount: 0 });
  });
});
