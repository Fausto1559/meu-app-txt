import type { FinancialRecord } from '../types/finance';

export type BusinessClassification = 'autonomo' | 'nanoempreendedor' | 'mei' | 'me' | 'epp';
export type LimitBand = 'below60' | '60to79' | '80to89' | '90to99' | 'atOrAbove100' | 'notApplicable';

export const BUSINESS_CLASSIFICATION_LABELS: Record<BusinessClassification, string> = {
  autonomo: 'Autônomo (sem enquadramento formal informado)',
  nanoempreendedor: 'Nanoempreendedor (pessoa física, não optante pelo MEI)',
  mei: 'MEI · Microempreendedor Individual',
  me: 'ME · Microempresa',
  epp: 'EPP · Empresa de Pequeno Porte',
};

export function getAnnualBaseLimit(classification: BusinessClassification, year: number): number | null {
  if (!Number.isInteger(year) || year < 2026 || classification === 'autonomo') return null;
  if (classification === 'nanoempreendedor') {
    const meiLimit = year <= 2026 ? 81000 : year === 2027 ? 110000 : 140000;
    return meiLimit / 2;
  }
  if (classification === 'mei') return year <= 2026 ? 81000 : year === 2027 ? 110000 : 140000;
  if (classification === 'me') return 360000;
  if (classification === 'epp') return 4800000;
  return null;
}

function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** First-year ceilings are prorated by calendar months; the start month counts as a full month. */
export function getBusinessLimit(
  classification: BusinessClassification,
  year: number,
  businessStartDate = '',
  referenceDate = String(year) + '-12-31',
): number | null {
  const base = getAnnualBaseLimit(classification, year);
  if (base === null) return null;
  if (!isValidCalendarDate(businessStartDate) || !isValidCalendarDate(referenceDate) ||
      Number(businessStartDate.slice(0, 4)) !== year || businessStartDate > referenceDate) return base;
  const month = Number(businessStartDate.slice(5, 7));
  return Math.round((base * (13 - month) / 12 + Number.EPSILON) * 100) / 100;
}

export function parseGrossAmount(value: string | number): number {
  const parsed = typeof value === 'number' ? value : Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round((parsed + Number.EPSILON) * 100) / 100 : 0;
}

export function calculateAnnualGrossRevenue(records: FinancialRecord[], year: number, externalGrossRevenue: string | number = 0, referenceDate = String(year) + '-12-31'): number {
  const inAppGross = records.reduce((total, record) => {
    if (record.isDemo || record.type !== 'vendas' || record.status !== 'confirmado' ||
      !record.date.startsWith(String(year) + '-') || record.date > referenceDate) return total;
    return total + parseGrossAmount(record.grossAmount);
  }, 0);
  return Math.round((inAppGross + parseGrossAmount(externalGrossRevenue) + Number.EPSILON) * 100) / 100;
}

export function projectAnnualGrossRevenue(grossRevenueToDate: number, referenceDate: string): number {
  const parsed = new Date(referenceDate + 'T12:00:00Z');
  if (!Number.isFinite(parsed.getTime())) return 0;
  const elapsedMonths = parsed.getUTCMonth() + 1;
  if (elapsedMonths < 1 || elapsedMonths > 12) return 0;
  return Math.round((Math.max(0, grossRevenueToDate) / elapsedMonths * 12 + Number.EPSILON) * 100) / 100;
}

export function getLimitBand(grossRevenue: number, limit: number | null): LimitBand {
  if (limit === null || !Number.isFinite(limit) || limit <= 0) return 'notApplicable';
  const percentage = Math.max(0, grossRevenue) / limit * 100;
  if (percentage >= 100) return 'atOrAbove100';
  if (percentage >= 90) return '90to99';
  if (percentage >= 80) return '80to89';
  if (percentage >= 60) return '60to79';
  return 'below60';
}

export function getLimitPercentage(grossRevenue: number, limit: number | null): number | null {
  if (limit === null || !Number.isFinite(limit) || limit <= 0) return null;
  return Math.max(0, grossRevenue) / limit * 100;
}
