import { describe, expect, it } from 'vitest';
import type { FinancialRecord } from '../types/finance';
import { buildPerAnalysis, calculateBreakEven } from './perAnalysis';

function record(overrides: Partial<FinancialRecord> = {}): FinancialRecord {
  return {
    id: 'record-1',
    type: 'vendas',
    title: 'Venda',
    entityName: 'Cliente',
    grossAmount: 100,
    feeAmount: 2,
    netAmount: 98,
    date: '2026-12-04',
    time: '12:00',
    paymentMethod: 'pix',
    status: 'confirmado',
    subcategory: 'Venda',
    ...overrides,
  };
}

describe('P.E.R. financial analysis', () => {
  it('ignores fictitious demo rows and calculates real monthly activity', () => {
    const result = buildPerAnalysis([
      record({ id: 'sale-1', grossAmount: 200, netAmount: 198 }),
      record({ id: 'sale-demo', grossAmount: 9999, netAmount: 9999, isDemo: true }),
      record({ id: 'paid-bill', type: 'pagar', status: 'confirmado', grossAmount: 80, subcategory: 'Aluguel' }),
      record({ id: 'overdue-invoice', type: 'receber', status: 'pendente', date: '2026-12-01', grossAmount: 150 }),
      record({ id: 'open-invoice', type: 'receber', status: 'pendente', date: '2026-12-20', grossAmount: 60 }),
    ], '2026-12-08');

    expect(result.salesGross).toBe(200);
    expect(result.salesNet).toBe(198);
    expect(result.salesCount).toBe(1);
    expect(result.paidPayables).toBe(80);
    expect(result.overdueReceivables.map((item) => item.id)).toEqual(['overdue-invoice']);
    expect(result.openReceivablesTotal).toBe(210);
    expect(result.overdueReceivablesTotal).toBe(150);
  });

  it('finds repeated expense categories without labeling them as confirmed waste', () => {
    const result = buildPerAnalysis([
      record({ id: 'bill-1', type: 'pagar', status: 'confirmado', subcategory: 'Telefonia', grossAmount: 90, date: '2026-11-20' }),
      record({ id: 'bill-2', type: 'pagar', status: 'confirmado', subcategory: 'Telefonia', grossAmount: 90, date: '2026-12-02' }),
      record({ id: 'bill-3', type: 'pagar', status: 'confirmado', subcategory: 'Energia', grossAmount: 180, date: '2026-12-03' }),
    ], '2026-12-08');

    expect(result.recurringExpenseGroups).toEqual([
      { name: 'Telefonia', total: 180, count: 2 },
    ]);
    expect(result.topExpenseGroups).toContainEqual({ name: 'Energia', total: 180, count: 1 });
  });

  it('calculates the break-even reference only from explicit positive inputs', () => {
    expect(calculateBreakEven(1200, 60, 100, 10)).toEqual({
      targetSales: 20,
      remainingSales: 10,
      targetRevenue: 2000,
      achieved: false,
    });
    expect(calculateBreakEven(1200, 60, 100, 20)).toMatchObject({
      targetSales: 20,
      remainingSales: 0,
      achieved: true,
    });
    expect(calculateBreakEven(1200, 0, 100, 10)).toBeNull();
    expect(calculateBreakEven(0, 60, 100, 10)).toBeNull();
  });
});
