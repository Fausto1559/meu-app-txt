import type { FinancialRecord } from '../types/finance';
import { getStartOfMonth, toISODate } from './financeUtils';

export interface PerExpenseGroup {
  name: string;
  total: number;
  count: number;
}

export interface PerAnalysis {
  salesGross: number;
  salesNet: number;
  salesCount: number;
  paidPayables: number;
  overdueReceivables: FinancialRecord[];
  openReceivables: FinancialRecord[];
  overduePayables: FinancialRecord[];
  openReceivablesTotal: number;
  overdueReceivablesTotal: number;
  overduePayablesTotal: number;
  recurringExpenseGroups: PerExpenseGroup[];
  topExpenseGroups: PerExpenseGroup[];
  averageSaleTicket: number;
}

function shiftDate(date: string, days: number): string {
  const parsed = new Date(date + 'T12:00:00');
  parsed.setDate(parsed.getDate() + days);
  return toISODate(parsed);
}

function isOverdue(record: FinancialRecord, referenceDate: string): boolean {
  if (record.status === 'confirmado') return false;
  return record.status === 'atrasado' || record.date < referenceDate;
}

function sumAmount(records: FinancialRecord[]): number {
  return records.reduce((total, record) => total + Math.max(0, Number(record.grossAmount) || 0), 0);
}

/**
 * Reads only real financial records. Demo rows are deliberately excluded so
 * fictitious data can never influence the user's P.E.R. indicators.
 */
export function buildPerAnalysis(
  records: FinancialRecord[],
  referenceDate: string,
): PerAnalysis {
  const realRecords = records.filter((record) => record.isDemo !== true);
  const monthStart = getStartOfMonth(referenceDate);
  const monthRecords = realRecords.filter(
    (record) => record.date >= monthStart && record.date <= referenceDate,
  );

  const sales = monthRecords.filter(
    (record) => record.type === 'vendas' && record.status === 'confirmado',
  );
  const paidPayables = monthRecords.filter(
    (record) => record.type === 'pagar' && record.status === 'confirmado',
  );
  const openReceivables = realRecords
    .filter((record) => record.type === 'receber' && record.status !== 'confirmado')
    .sort((a, b) => {
      const overdueDifference = Number(isOverdue(b, referenceDate)) - Number(isOverdue(a, referenceDate));
      return overdueDifference || a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
    });
  const overdueReceivables = openReceivables.filter((record) => isOverdue(record, referenceDate));
  const overduePayables = realRecords
    .filter((record) => record.type === 'pagar' && isOverdue(record, referenceDate))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));

  const recentStart = shiftDate(referenceDate, -89);
  const recentExpenses = realRecords.filter(
    (record) =>
      record.type === 'pagar' &&
      record.date >= recentStart &&
      record.date <= referenceDate,
  );
  const expenseMap = new Map<string, PerExpenseGroup>();
  for (const record of recentExpenses) {
    const name = record.subcategory?.trim() || 'Sem categoria';
    const current = expenseMap.get(name) ?? { name, total: 0, count: 0 };
    current.total += Math.max(0, Number(record.grossAmount) || 0);
    current.count += 1;
    expenseMap.set(name, current);
  }

  const topExpenseGroups = Array.from(expenseMap.values())
    .sort((a, b) => b.total - a.total || b.count - a.count)
    .slice(0, 5);
  const recurringExpenseGroups = Array.from(expenseMap.values())
    .filter((group) => group.count >= 2)
    .sort((a, b) => b.total - a.total || b.count - a.count)
    .slice(0, 5);

  const salesGross = sumAmount(sales);
  const salesNet = sales.reduce(
    (total, record) => total + Math.max(0, Number(record.netAmount) || 0),
    0,
  );

  return {
    salesGross,
    salesNet,
    salesCount: sales.length,
    paidPayables: sumAmount(paidPayables),
    overdueReceivables,
    openReceivables,
    overduePayables,
    openReceivablesTotal: sumAmount(openReceivables),
    overdueReceivablesTotal: sumAmount(overdueReceivables),
    overduePayablesTotal: sumAmount(overduePayables),
    recurringExpenseGroups,
    topExpenseGroups,
    averageSaleTicket: sales.length > 0 ? salesGross / sales.length : 0,
  };
}

export interface BreakEvenEstimate {
  targetSales: number;
  remainingSales: number;
  targetRevenue: number | null;
  achieved: boolean;
}

/**
 * Fixed costs and contribution per sale are explicit user inputs. The average
 * ticket is calculated only from confirmed, non-demo sales in the selected month.
 */
export function calculateBreakEven(
  fixedMonthlyCosts: number,
  contributionPerSale: number,
  averageSaleTicket: number,
  confirmedSalesCount: number,
): BreakEvenEstimate | null {
  if (
    !Number.isFinite(fixedMonthlyCosts) ||
    !Number.isFinite(contributionPerSale) ||
    fixedMonthlyCosts <= 0 ||
    contributionPerSale <= 0
  ) {
    return null;
  }

  const targetSales = Math.ceil(fixedMonthlyCosts / contributionPerSale);
  return {
    targetSales,
    remainingSales: Math.max(0, targetSales - Math.max(0, confirmedSalesCount)),
    targetRevenue:
      Number.isFinite(averageSaleTicket) && averageSaleTicket > 0
        ? targetSales * averageSaleTicket
        : null,
    achieved: confirmedSalesCount >= targetSales,
  };
}
