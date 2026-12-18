import { describe, expect, it } from 'vitest';
import { getFirstChargeDate } from '../../../api/_lib/billingDate.js';

describe('getFirstChargeDate', () => {
  it('uses the exact trial end date while the trial is active', () => {
    expect(getFirstChargeDate('2026-12-24T11:44:00.000Z', new Date('2026-12-18T12:00:00.000Z'))).toBe('2026-12-24');
  });

  it('moves the first charge to the next calendar day when the trial has ended', () => {
    expect(getFirstChargeDate('2026-12-17T11:44:00.000Z', new Date('2026-12-18T12:00:00.000Z'))).toBe('2026-12-19');
  });

  it('rejects an invalid trial end date', () => {
    expect(() => getFirstChargeDate('invalid', new Date('2026-12-18T12:00:00.000Z'))).toThrow('Data final do período gratuito inválida.');
  });
});
