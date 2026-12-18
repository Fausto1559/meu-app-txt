import { describe, expect, it } from 'vitest';
import { isValidSupabasePublicKey } from '../../scripts/supabasePublicKey.mjs';

const PROJECT_REF = 'eerqeimqzkgdpvutjfhm';
const jwt = (payload: Record<string, unknown>) => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return [
    encode({ alg: 'HS256', typ: 'JWT' }),
    encode(payload),
    'signature-placeholder',
  ].join('.');
};

describe('Supabase browser public-key validation', () => {
  it('accepts the official modern publishable-key format', () => {
    expect(isValidSupabasePublicKey(
      'sb_publishable_b50NkMAi2uJE_hp7YRHreA_8b90j0FE',
      PROJECT_REF,
    )).toBe(true);
  });

  it('accepts a legacy anon JWT only when the project ref and role match', () => {
    const legacy = jwt({
      iss: 'supabase',
      ref: PROJECT_REF,
      role: 'anon',
      iat: 1794509928,
      exp: 2110085928,
    });
    expect(isValidSupabasePublicKey(legacy, PROJECT_REF)).toBe(true);
  });

  it('rejects a Vercel encrypted environment-value envelope', () => {
    const encryptedEnvelope = 'eyJ2IjoidjIiLCJjIjoi' + 'A'.repeat(1000);
    expect(isValidSupabasePublicKey(encryptedEnvelope, PROJECT_REF)).toBe(false);
  });

  it('rejects a service-role JWT even if it belongs to the expected project', () => {
    const serviceRole = jwt({
      iss: 'supabase',
      ref: PROJECT_REF,
      role: 'service_role',
      iat: 1794509928,
      exp: 2110085928,
    });
    expect(isValidSupabasePublicKey(serviceRole, PROJECT_REF)).toBe(false);
  });

  it('rejects a legacy anon JWT from a different Supabase project', () => {
    const wrongProject = jwt({
      iss: 'supabase',
      ref: 'differentprojectref123',
      role: 'anon',
      iat: 1794509928,
      exp: 2110085928,
    });
    expect(isValidSupabasePublicKey(wrongProject, PROJECT_REF)).toBe(false);
  });

  it('rejects malformed, empty and non-string values', () => {
    expect(isValidSupabasePublicKey('', PROJECT_REF)).toBe(false);
    expect(isValidSupabasePublicKey(null as unknown as string, PROJECT_REF)).toBe(false);
    expect(isValidSupabasePublicKey('not-a-key', PROJECT_REF)).toBe(false);
  });
});
