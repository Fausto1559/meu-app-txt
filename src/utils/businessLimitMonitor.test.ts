import { describe, expect, it } from 'vitest';
import { calculateAnnualGrossRevenue, getAnnualBaseLimit, getBusinessLimit, getLimitBand, projectAnnualGrossRevenue } from './businessLimitMonitor';
import type { FinancialRecord } from '../types/finance';

const sale = (overrides: Partial<FinancialRecord> = {}): FinancialRecord => ({
  id: 'sale-1', type: 'vendas', title: 'Venda', entityName: 'Cliente',
  grossAmount: 1000, feeAmount: 20, netAmount: 980, date: '2026-03-10',
  time: '10:00', paymentMethod: 'pix', status: 'confirmado', subcategory: 'Venda', ...overrides,
});

describe('business limit monitor', () => {
  it('uses the statutory annual ceilings by calendar year', () => {
    expect(getAnnualBaseLimit('mei', 2026)).toBe(81000);
    expect(getAnnualBaseLimit('mei', 2027)).toBe(110000);
    expect(getAnnualBaseLimit('mei', 2028)).toBe(140000);
    expect(getAnnualBaseLimit('nanoempreendedor', 2027)).toBe(55000);
    expect(getAnnualBaseLimit('me', 2027)).toBe(360000);
    expect(getAnnualBaseLimit('epp', 2027)).toBe(4800000);
  });
  it('does not assign a universal turnover ceiling to self-employed status alone', () => {
    expect(getAnnualBaseLimit('autonomo', 2026)).toBeNull();
  });
  it('prorates first-year ceilings by remaining calendar months', () => {
    expect(getBusinessLimit('mei', 2027, '2027-07-15')).toBe(55000);
    expect(getBusinessLimit('epp', 2027, '2027-07-15')).toBe(2400000);
    expect(getBusinessLimit('mei', 2027, '2026-07-15')).toBe(110000);
  });
  it('does not prorate from impossible or future business start dates', () => {
    expect(getBusinessLimit('mei', 2027, '2027-02-30', '2027-06-30')).toBe(110000);
    expect(getBusinessLimit('mei', 2027, '2027-07-01', '2027-06-30')).toBe(110000);
    expect(getBusinessLimit('mei', 2027, '2027-07-01', '2027-07-31')).toBe(55000);
  });
  it('counts only real confirmed gross sales, excluding pending, demo, expenses and future entries', () => {
    const records = [
      sale(),
      sale({ id: 'pending', grossAmount: 9000, status: 'pendente' }),
      sale({ id: 'demo', grossAmount: 50000, isDemo: true }),
      sale({ id: 'expense', type: 'pagar', grossAmount: 3000 }),
      sale({ id: 'future', grossAmount: 5000, date: '2026-12-31' }),
      sale({ id: 'old-year', grossAmount: 7000, date: '2025-12-31' }),
    ];
    expect(calculateAnnualGrossRevenue(records, 2026, '250,50', '2026-03-31')).toBe(1250.5);
  });
  it('uses the strict nano threshold at 50% of the MEI ceiling', () => {
    expect(getLimitBand(54999.99, 55000)).toBe('90to99');
    expect(getLimitBand(55000, 55000)).toBe('atOrAbove100');
  });
  it('projects gross revenue linearly from elapsed calendar months', () => {
    expect(projectAnnualGrossRevenue(30000, '2026-03-31')).toBe(120000);
  });
});
