export type BankCardSuggestionStatus = 'exact' | 'amount_mismatch' | 'ambiguous' | 'invalid_values';

export type BankCardSuggestion = {
  status: BankCardSuggestionStatus;
  reference: string;
  difference?: number;
  cardOperation?: {
    id?: string;
    machineName: string;
    transactionDate: string;
    grossAmount: number;
    feeAmount: number;
    netAmount: number;
  };
  matchingBankRows: number;
  matchingCardRows: number;
};

type AnyRow = Record<string, unknown>;

function value(row: AnyRow, snake: string, camel: string): unknown {
  return row[snake] ?? row[camel];
}

function normalizedReference(input: unknown): string {
  return typeof input === 'string'
    ? input.normalize('NFKC').trim().replace(/\s+/g, '').toLocaleUpperCase('pt-BR')
    : '';
}

function cents(input: unknown): number | null {
  const number = typeof input === 'number' ? input : Number(input);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.round((number + Number.EPSILON) * 100) / 100;
}

/**
 * Builds review suggestions only when a bank credit and a card operation share
 * one unique external reference. It never marks a line as reconciled or records
 * a payment; the user must still select the receivable and confirm the RPC.
 */
export function buildBankCardReconciliationSuggestions(
  bankLines: AnyRow[],
  cardOperations: AnyRow[],
): Record<string, BankCardSuggestion> {
  const bankByReference = new Map<string, AnyRow[]>();
  const cardByReference = new Map<string, AnyRow[]>();

  for (const line of bankLines) {
    if (value(line, 'direction', 'direction') !== 'credit') continue;
    const reference = normalizedReference(value(line, 'external_reference', 'externalReference'));
    if (!reference) continue;
    const rows = bankByReference.get(reference) ?? [];
    rows.push(line);
    bankByReference.set(reference, rows);
  }

  for (const operation of cardOperations) {
    const reference = normalizedReference(value(operation, 'external_reference', 'externalReference'));
    if (!reference) continue;
    const rows = cardByReference.get(reference) ?? [];
    rows.push(operation);
    cardByReference.set(reference, rows);
  }

  const suggestions: Record<string, BankCardSuggestion> = {};
  for (const line of bankLines) {
    if (value(line, 'direction', 'direction') !== 'credit') continue;
    if ((value(line, 'status', 'status') ?? 'pending') !== 'pending') continue;

    const lineId = value(line, 'id', 'id');
    if (typeof lineId !== 'string' || !lineId) continue;
    const reference = normalizedReference(value(line, 'external_reference', 'externalReference'));
    if (!reference) continue;

    const bankMatches = bankByReference.get(reference) ?? [];
    const cardMatches = cardByReference.get(reference) ?? [];
    if (cardMatches.length === 0) continue;

    const base = {
      reference,
      matchingBankRows: bankMatches.length,
      matchingCardRows: cardMatches.length,
    };

    if (bankMatches.length !== 1 || cardMatches.length !== 1) {
      suggestions[lineId] = { ...base, status: 'ambiguous' };
      continue;
    }

    const operation = cardMatches[0];
    const bankAmount = cents(value(line, 'amount', 'amount'));
    const grossAmount = cents(value(operation, 'gross_amount', 'grossAmount'));
    const feeAmount = cents(value(operation, 'fee_amount', 'feeAmount'));
    const netAmount = cents(value(operation, 'net_amount', 'netAmount'));

    if (
      bankAmount === null ||
      grossAmount === null ||
      feeAmount === null ||
      netAmount === null ||
      grossAmount <= 0 ||
      feeAmount > grossAmount ||
      Math.abs(grossAmount - feeAmount - netAmount) > 0.01
    ) {
      suggestions[lineId] = { ...base, status: 'invalid_values' };
      continue;
    }

    const difference = Math.round((bankAmount - netAmount + Number.EPSILON) * 100) / 100;
    const status = Math.abs(difference) <= 0.01 ? 'exact' : 'amount_mismatch';
    const machineName = value(operation, 'machine_name', 'machineName');
    const transactionDate = value(operation, 'transaction_date', 'transactionDate');

    suggestions[lineId] = {
      ...base,
      status,
      difference,
      cardOperation: {
        id: typeof operation.id === 'string' ? operation.id : undefined,
        machineName: typeof machineName === 'string' ? machineName : 'Maquininha não identificada',
        transactionDate: typeof transactionDate === 'string' ? transactionDate : '',
        grossAmount,
        feeAmount,
        netAmount,
      },
    };
  }

  return suggestions;
}
