/**
 * Returns the calendar date for the business timezone used by the product.
 * Date-only financial deadlines must not be compared against UTC midnight.
 */
export function getBusinessDateISO(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(date);
}
