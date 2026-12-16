import { describe, expect, it } from 'vitest';
import { getBusinessDateISO } from './businessDate';

describe('getBusinessDateISO', () => {
  it('uses the São Paulo business date rather than the UTC date', () => {
    expect(getBusinessDateISO(new Date('2026-12-17T01:30:00.000Z'))).toBe('2026-12-16');
  });

  it('keeps the same date when the UTC instant is still the same local calendar day', () => {
    expect(getBusinessDateISO(new Date('2026-12-16T15:00:00.000Z'))).toBe('2026-12-16');
  });
});
