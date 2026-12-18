/**
 * Validate a Supabase browser key before exposing it through Vite.
 *
 * Modern publishable keys are opaque and scoped by the Supabase project.
 * Legacy anon keys are JWTs and must carry the expected project's ref and
 * the anon role. Vercel's encrypted environment-value envelope is not a key.
 */
export function isValidSupabasePublicKey(value, expectedProjectRef) {
  if (typeof value !== 'string' || typeof expectedProjectRef !== 'string') return false;
  const key = value.trim();
  if (!key || !expectedProjectRef) return false;

  if (/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key)) return true;

  const segments = key.split('.');
  if (segments.length !== 3 || segments.some((segment) => !segment)) return false;

  try {
    const header = JSON.parse(Buffer.from(segments[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8'));
    return header?.alg === 'HS256' &&
      payload?.iss === 'supabase' &&
      payload?.ref === expectedProjectRef &&
      payload?.role === 'anon' &&
      Number.isFinite(payload?.iat) &&
      Number.isFinite(payload?.exp) &&
      payload.exp > payload.iat;
  } catch {
    return false;
  }
}
