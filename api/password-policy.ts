import { createHash } from 'node:crypto';

const HIBP_RANGE_ENDPOINT = 'https://api.pwnedpasswords.com/range/';
const HIBP_TIMEOUT_MS = 8_000;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 256;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 10;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function validatePasswordStrength(password: string): string | null {
  const length = [...password].length;
  if (length < MIN_PASSWORD_LENGTH) return 'A senha precisa ter pelo menos 12 caracteres.';
  if (length > MAX_PASSWORD_LENGTH) return 'A senha deve ter no máximo 256 caracteres.';
  if (!/[a-z]/.test(password)) return 'Inclua pelo menos uma letra minúscula.';
  if (!/[A-Z]/.test(password)) return 'Inclua pelo menos uma letra maiúscula.';
  if (!/[0-9]/.test(password)) return 'Inclua pelo menos um número.';
  if (!/[^\p{L}\p{N}\s]/u.test(password)) return 'Inclua pelo menos um símbolo.';
  return null;
}

export async function isPasswordCompromised(password: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const hash = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HIBP_TIMEOUT_MS);
  try {
    const response = await fetcher(HIBP_RANGE_ENDPOINT + prefix, {
      method: 'GET',
      headers: { 'Add-Padding': 'true', 'User-Agent': 'CopilotoFinanceiro-PasswordCheck/1.0' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('HIBP unavailable');
    const body = await response.text();
    for (const line of body.split(/\r?\n/)) {
      const [candidate, count] = line.trim().split(':', 2);
      if (candidate?.toUpperCase() === suffix) return Number(count) > 0;
    }
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function clientKey(req: any): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  const candidate = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '';
  const realIp = typeof req.headers?.['x-real-ip'] === 'string' ? req.headers['x-real-ip'] : '';
  // Vercel supplies x-forwarded-for. This value is used only in ephemeral memory.
  return candidate || realIp || 'unknown';
}

function allowRequest(key: string, now = Date.now()): boolean {
  for (const [bucketKey, bucket] of rateBuckets) {
    if (bucket.resetAt <= now) rateBuckets.delete(bucketKey);
  }
  const current = rateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (current.count >= RATE_LIMIT) return false;
  current.count += 1;
  return true;
}

function send(res: any, status: number, payload: Record<string, unknown>) {
  return res.status(status).json(payload);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED' });
  }

  const contentLength = Number(req.headers?.['content-length'] || 0);
  if (contentLength > 4096) return send(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE' });
  if (!allowRequest(clientKey(req))) {
    res.setHeader('Retry-After', '60');
    return send(res, 429, { ok: false, code: 'RATE_LIMITED', message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
  }

  const body = typeof req.body === 'string'
    ? (() => { try { return JSON.parse(req.body); } catch { return null; } })()
    : req.body;
  const password = body && typeof body === 'object' ? body.password : undefined;
  if (typeof password !== 'string' || password.length === 0) {
    return send(res, 400, { ok: false, code: 'PASSWORD_REQUIRED', message: 'Informe a senha para validação.' });
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) return send(res, 400, { ok: false, code: 'WEAK_PASSWORD', message: strengthError });

  try {
    if (await isPasswordCompromised(password)) {
      return send(res, 409, { ok: false, code: 'PASSWORD_COMPROMISED', message: 'Esta senha apareceu em vazamentos conhecidos. Escolha outra senha.' });
    }
    return send(res, 200, { ok: true, compromised: false });
  } catch {
    // Never log the password, its hash, HIBP prefix, or provider response.
    return send(res, 503, { ok: false, code: 'PASSWORD_CHECK_UNAVAILABLE', message: 'A consulta de senhas comprometidas está indisponível. Nenhuma senha foi alterada; tente novamente.' });
  }
}
