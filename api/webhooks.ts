import * as nodeCrypto from 'node:crypto';

const createHash = (nodeCrypto as unknown as {
  createHash: (algorithm: string) => { update(value: string, encoding: string): { digest(encoding: string): string } };
}).createHash;

const HIBP_RANGE_ENDPOINT = 'https://api.pwnedpasswords.com/range/';
const HIBP_TIMEOUT_MS = 8_000;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 256;

export function validatePasswordStrength(password: string): string | null {
  const length = [...password].length;

  if (length < MIN_PASSWORD_LENGTH) return 'A senha precisa ter pelo menos 12 caracteres.';
  if (length > MAX_PASSWORD_LENGTH) return 'A senha deve ter no máximo 256 caracteres.';
  if (!/[a-z]/.test(password)) return 'Inclua pelo menos uma letra minúscula.';
  if (!/[A-Z]/.test(password)) return 'Inclua pelo menos uma letra maiúscula.';
  if (!/[0-9]/.test(password)) return 'Inclua pelo menos um número.';
  if (!/[^\p{L}\p{N}\s]/u.test(password)) {
    return 'Inclua pelo menos um símbolo, como !, @, # ou $.';
  }

  return null;
}

/**
 * Usa k-anonymity: apenas os cinco primeiros caracteres do SHA-1
 * são enviados. A senha e o hash completo nunca saem deste servidor.
 */
export async function isPasswordCompromised(
  password: string,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const fullHash = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  const prefix = fullHash.slice(0, 5);
  const suffix = fullHash.slice(5);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HIBP_TIMEOUT_MS);

  try {
    const response = await fetcher(HIBP_RANGE_ENDPOINT + prefix, {
      method: 'GET',
      headers: {
        'Add-Padding': 'true',
        'User-Agent': 'CopilotoFinanceiro-PasswordCheck/1.0',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) throw new Error('Pwned Passwords indisponível.');

    const rangeBody = await response.text();
    for (const line of rangeBody.split(/\r?\n/)) {
      const [candidateSuffix, countValue] = line.trim().split(':', 2);
      if (candidateSuffix?.toUpperCase() === suffix) return Number(countValue) > 0;
    }

    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function legacyResponse(res: any) {
  // Preserva o contrato público do endpoint legado de webhooks.
  return res.status(410).json({
    ok: false,
    error: 'Endpoint legado desativado. Utilize /api/webhook.',
  });
}

function respondError(res: any, status: number, code: string, message: string) {
  return res.status(status).json({ ok: false, code, message });
}

async function handlePasswordPolicy(password: string, res: any) {
  if (typeof password !== 'string' || password.length === 0) {
    return respondError(res, 400, 'PASSWORD_REQUIRED', 'Informe a nova senha para validação.');
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) return respondError(res, 400, 'WEAK_PASSWORD', strengthError);

  try {
    const compromised = await isPasswordCompromised(password);
    if (compromised) {
      return respondError(
        res,
        409,
        'PASSWORD_COMPROMISED',
        'Esta senha apareceu em vazamentos conhecidos. Escolha uma senha diferente.',
      );
    }

    return res.status(200).json({ ok: true, compromised: false });
  } catch {
    // Não registrar senha, hash, prefixo, resposta HIBP ou corpo da requisição.
    // Falha fechada: não permitir cadastro ou troca sem a consulta.
    return respondError(
      res,
      503,
      'PASSWORD_CHECK_UNAVAILABLE',
      'Não foi possível consultar a base de senhas comprometidas agora. Nenhuma senha foi alterada; tente novamente.',
    );
  }
}

/**
 * A rota /api/webhooks era um endpoint legado desativado (HTTP 410).
 * Seu contrato é preservado para todas as chamadas antigas. O método POST
 * com um campo "password" é reservado à política de senha do aplicativo,
 * evitando adicionar uma 13ª função serverless no plano atual.
 */
export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method === 'POST') {
    const body = typeof req.body === 'string'
      ? (() => {
          try { return JSON.parse(req.body); } catch { return null; }
        })()
      : req.body;

    if (body && typeof body === 'object' &&
        Object.prototype.hasOwnProperty.call(body, 'password')) {
      return handlePasswordPolicy(body.password, res);
    }
  }

  return legacyResponse(res);
}
