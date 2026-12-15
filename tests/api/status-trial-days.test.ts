import { describe, expect, it } from 'vitest';
import { calculateRemainingTrialDays } from '../../api/billing/status';

describe('calculateRemainingTrialDays', () => {
  it('preserves four days in the original trial window after a paid subscription becomes active', () => {
    const now = Date.parse('2026-12-15T22:27:15.000Z');
    expect(calculateRemainingTrialDays('2026-12-19T11:44:39.513566+00:00', now)).toBe(4);
  });

  it('returns zero when the original trial period has ended', () => {
    const now = Date.parse('2026-12-20T00:00:00.000Z');
    expect(calculateRemainingTrialDays('2026-12-19T11:44:39.513566+00:00', now)).toBe(0);
  });

  it('fails safely for missing or invalid dates', () => {
    const now = Date.parse('2026-12-15T22:27:15.000Z');
    expect(calculateRemainingTrialDays(null, now)).toBe(0);
    expect(calculateRemainingTrialDays('invalid-date', now)).toBe(0);
  });
});
