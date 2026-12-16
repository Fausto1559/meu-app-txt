import { describe, expect, it } from 'vitest';
import { buildCashFlowProjection } from './cashFlowProjection';

describe('buildCashFlowProjection', () => {
  it('groups open balances by due date into four periods covering exactly 30 days', () => {
    const projection = buildCashFlowProjection(
      [
        { status: 'open', due_date: '2026-12-16', balance: { open_balance: 70 } },
        { status: 'open', due_date: '2026-12-22', balance: { open_balance: 30 } },
        { status: 'open', due_date: '2026-12-23', balance: { open_balance: 40 } },
        { status: 'open', due_date: '2027-01-14', balance: { open_balance: 10 } },
        { status: 'open', due_date: '2026-12-15', balance: { open_balance: 999 } },
        { status: 'open', due_date: '2027-01-15', balance: { open_balance: 999 } },
        { status: 'settled', due_date: '2026-12-17', balance: { open_balance: 500 } },
      ],
      [
        { status: 'open', due_date: '2026-12-20', balance: { open_balance: 20 } },
        { status: 'open', due_date: '2026-12-30', balance: { open_balance: 15 } },
        { status: 'paid', due_date: '2026-12-19', balance: { open_balance: 800 } },
      ],
      '2026-12-16',
    );

    expect(projection.buckets).toHaveLength(4);
    expect(projection.buckets.map((bucket) => [bucket.startDate, bucket.endDate])).toEqual([
      ['2026-12-16', '2026-12-22'],
      ['2026-12-23', '2026-12-29'],
      ['2026-12-30', '2027-01-05'],
      ['2027-01-06', '2027-01-14'],
    ]);
    expect(projection.buckets.map((bucket) => [bucket.inflows, bucket.outflows, bucket.net])).toEqual([
      [100, 20, 80],
      [40, 0, 40],
      [0, 15, -15],
      [10, 0, 10],
    ]);
    expect(projection.totalInflows).toBe(150);
    expect(projection.totalOutflows).toBe(35);
    expect(projection.totalNet).toBe(115);
    expect(projection.startsOn).toBe('2026-12-16');
    expect(projection.endsOn).toBe('2027-01-14');
  });

  it('does not infer money when there is no registered open balance', () => {
    const projection = buildCashFlowProjection(
      [{ status: 'open', due_date: '2026-12-16' }],
      [{ status: 'open', due_date: '2026-12-17', balance: { open_balance: 'invalid' } }],
      '2026-12-16',
    );

    expect(projection.totalInflows).toBe(0);
    expect(projection.totalOutflows).toBe(0);
    expect(projection.totalNet).toBe(0);
  });

  it('rejects an invalid starting date', () => {
    expect(() => buildCashFlowProjection([], [], '2026-02-30')).toThrow('Data inicial inválida');
  });
});
