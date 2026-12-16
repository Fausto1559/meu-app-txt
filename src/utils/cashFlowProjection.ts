export interface CashProjectionRecord {
  status?: string | null;
  due_date?: string | null;
  balance?: { open_balance?: number | string | null } | null;
}

export interface CashProjectionBucket {
  index: number;
  startDate: string;
  endDate: string;
  inflows: number;
  outflows: number;
  net: number;
}

export interface CashFlowProjection {
  buckets: CashProjectionBucket[];
  totalInflows: number;
  totalOutflows: number;
  totalNet: number;
  startsOn: string;
  endsOn: string;
}

function addDays(dateISO: string, days: number): string {
  const date = new Date(dateISO + 'T12:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function openBalance(record: CashProjectionRecord): number {
  if (record.status !== 'open') return 0;
  const amount = Number(record.balance?.open_balance ?? 0);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0;
}

/**
 * Builds a 30-day view from registered open balances and due dates only.
 * It is a movement forecast, not a bank balance: no opening balance is inferred.
 */
export function buildCashFlowProjection(
  receivables: CashProjectionRecord[],
  expenses: CashProjectionRecord[],
  startDate: string,
): CashFlowProjection {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      new Date(startDate + 'T12:00:00.000Z').toISOString().slice(0, 10) !== startDate) {
    throw new Error('Data inicial inválida para a projeção de caixa.');
  }

  const lengths = [7, 7, 7, 9];
  let offset = 0;
  const buckets = lengths.map((length, index) => {
    const bucketStart = addDays(startDate, offset);
    const bucketEnd = addDays(startDate, offset + length - 1);
    offset += length;
    const sumWithin = (records: CashProjectionRecord[]) => records.reduce((total, record) => {
      const dueDate = record.due_date || '';
      if (dueDate < bucketStart || dueDate > bucketEnd) return total;
      return total + openBalance(record);
    }, 0);
    const inflows = Math.round(sumWithin(receivables) * 100) / 100;
    const outflows = Math.round(sumWithin(expenses) * 100) / 100;
    return {
      index,
      startDate: bucketStart,
      endDate: bucketEnd,
      inflows,
      outflows,
      net: Math.round((inflows - outflows) * 100) / 100,
    };
  });

  const totalInflows = Math.round(buckets.reduce((sum, bucket) => sum + bucket.inflows, 0) * 100) / 100;
  const totalOutflows = Math.round(buckets.reduce((sum, bucket) => sum + bucket.outflows, 0) * 100) / 100;
  return {
    buckets,
    totalInflows,
    totalOutflows,
    totalNet: Math.round((totalInflows - totalOutflows) * 100) / 100,
    startsOn: startDate,
    endsOn: addDays(startDate, 29),
  };
}
