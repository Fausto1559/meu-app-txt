import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';
import { getAdminSupabase } from '../_lib/adminSupabase.js';
import { asaasRequest, getAsaasEnvironment } from '../_lib/asaas.js';

type HealthCheck = {
  ok: boolean;
  code: string;
  detail: string;
  httpStatus?: number | null;
};

function diagnoseAsaasFailure(error: unknown): HealthCheck {
  const status = typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status?: number }).status)
    : 0;
  const message = error instanceof Error ? error.message : '';

  // Diagnósticos estáveis: nunca devolver mensagem bruta, chave ou cabeçalhos.
  if (/ASAAS_ENVIRONMENT deve ser definido explicitamente/i.test(message)) {
    return {
      ok: false,
      code: 'ASAAS_ENVIRONMENT_MISSING',
      detail: 'ASAAS_ENVIRONMENT não está disponível no runtime deste deployment.',
      httpStatus: status || null,
    };
  }
  if (/ASAAS_ENVIRONMENT inválido/i.test(message)) {
    return {
      ok: false,
      code: 'ASAAS_ENVIRONMENT_INVALID',
      detail: 'ASAAS_ENVIRONMENT deve ser exatamente sandbox ou production.',
      httpStatus: status || null,
    };
  }
  if (/credencial do Asaas ausente/i.test(message)) {
    return {
      ok: false,
      code: 'ASAAS_API_KEY_MISSING',
      detail: 'ASAAS_API_KEY não está disponível no ambiente de execução deste deployment.',
      httpStatus: status || null,
    };
  }
  if (/contém espaços extras/i.test(message)) {
    return {
      ok: false,
      code: 'ASAAS_API_KEY_WHITESPACE',
      detail: 'ASAAS_API_KEY contém espaços no início ou no fim. A chave não foi enviada ao Asaas.',
      httpStatus: status || null,
    };
  }
  if (/não corresponde ao ambiente/i.test(message)) {
    return {
      ok: false,
      code: 'ASAAS_API_KEY_ENVIRONMENT_MISMATCH',
      detail: 'O prefixo da ASAAS_API_KEY não corresponde ao ambiente selecionado. A requisição foi bloqueada antes de chegar ao Asaas.',
      httpStatus: status || null,
    };
  }
  if (status === 401) {
    return {
      ok: false,
      code: 'ASAAS_HTTP_401',
      detail: 'O Asaas recusou a credencial (HTTP 401). A variável chegou à API, mas a chave não foi autenticada.',
      httpStatus: 401,
    };
  }
  if (status === 403) {
    return {
      ok: false,
      code: 'ASAAS_HTTP_403',
      detail: 'O Asaas recusou a autorização (HTTP 403). Verifique permissões e situação da credencial.',
      httpStatus: 403,
    };
  }
  if (status > 0) {
    return {
      ok: false,
      code: 'ASAAS_HTTP_ERROR',
      detail: `O Asaas respondeu com HTTP ${status}. A autenticação/consulta não foi concluída.`,
      httpStatus: status,
    };
  }
  if (error instanceof TypeError || (error instanceof Error && error.name === 'AbortError')) {
    return {
      ok: false,
      code: 'ASAAS_NETWORK_ERROR',
      detail: 'Falha de rede ao acessar o Asaas. Verifique conectividade e disponibilidade da API.',
      httpStatus: null,
    };
  }
  return {
    ok: false,
    code: 'ASAAS_UNEXPECTED_ERROR',
    detail: 'Falha inesperada ao validar o Asaas. Nenhuma operação de cobrança foi executada.',
    httpStatus: null,
  };
}

async function verifyWebhookToken(): Promise<HealthCheck> {
  const token = process.env.ASAAS_WEBHOOK_TOKEN || '';
  const apiKey = process.env.ASAAS_API_KEY || '';
  if (!token) {
    return {
      ok: false,
      code: 'ASAAS_WEBHOOK_TOKEN_MISSING',
      detail: 'ASAAS_WEBHOOK_TOKEN não está disponível neste deployment Preview.',
      httpStatus: null,
    };
  }
  if (token.length < 32 || token.length > 255 || token !== token.trim() ||
      /\\s/.test(token) || token === apiKey) {
    return {
      ok: false,
      code: 'ASAAS_WEBHOOK_TOKEN_INVALID',
      detail: 'O token do webhook não atende aos requisitos de tamanho, formato e separação da chave API.',
      httpStatus: null,
    };
  }

  const deploymentHost = process.env.VERCEL_URL;
  if (!deploymentHost) {
    return {
      ok: false,
      code: 'WEBHOOK_ENDPOINT_UNAVAILABLE',
      detail: 'A URL interna desta implantação não está disponível para validar o webhook.',
      httpStatus: null,
    };
  }

  try {
    const endpoint = new URL('/api/webhook', `https://${deploymentHost}`);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'asaas-access-token': token,
      },
      body: '{}',
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });

    // The current webhook validates the secret first, then rejects this deliberately
    // malformed payload with HTTP 400 before touching webhook_events or billing data.
    if (response.status === 400) {
      return {
        ok: true,
        code: 'ASAAS_WEBHOOK_TOKEN_OK',
        detail: 'O token foi aceito pelo endpoint desta implantação; o payload de teste inválido foi recusado antes de gravar qualquer evento.',
        httpStatus: 400,
      };
    }
    if (response.status === 401) {
      return {
        ok: false,
        code: 'ASAAS_WEBHOOK_TOKEN_REJECTED',
        detail: 'O endpoint recusou o token configurado. A credencial do webhook não corresponde à usada pelo runtime.',
        httpStatus: 401,
      };
    }
    return {
      ok: false,
      code: 'ASAAS_WEBHOOK_PROBE_UNEXPECTED',
      detail: `O endpoint do webhook respondeu HTTP ${response.status}; era esperado HTTP 400 para um payload inválido autenticado.`,
      httpStatus: response.status,
    };
  } catch {
    return {
      ok: false,
      code: 'ASAAS_WEBHOOK_PROBE_NETWORK_ERROR',
      detail: 'Não foi possível alcançar o endpoint interno do webhook para validar o token.',
      httpStatus: null,
    };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Copiloto-Diagnostic-Version', '3');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const authorization = await requireAdmin(req, ['owner']);
  if ('status' in authorization) {
    return res.status(authorization.status).json({ ok: false, error: authorization.error });
  }

  const checks: Record<string, HealthCheck> = {};
  const configuredAsaasEnvironment = process.env.ASAAS_ENVIRONMENT?.trim().toLowerCase() || 'not-set';
  const vercelEnvironment = process.env.VERCEL_ENV || 'unknown';
  const runtimeApiKey = process.env.ASAAS_API_KEY || '';
  let authenticatedAsaasEnvironment: string | null = null;
  const apiKeyPrefixClass = runtimeApiKey.startsWith('$aact_hmlg_')
    ? 'sandbox'
    : runtimeApiKey.startsWith('$aact_prod_')
      ? 'production'
      : runtimeApiKey
        ? 'other'
        : 'missing';
  console.info('[copiloto-asaas-health]', JSON.stringify({
    event: 'connection_test_started',
    vercelEnvironment,
    configuredAsaasEnvironment,
    apiKeyPresent: runtimeApiKey.length > 0,
    apiKeyHasOuterWhitespace: runtimeApiKey !== runtimeApiKey.trim(),
    apiKeyPrefixClass,
  }));

  try {
    const supabase = getAdminSupabase();
    const { error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1 });
    checks.supabase = error
      ? {
          ok: false,
          code: 'SUPABASE_CREDENTIAL_REJECTED',
          detail: 'A credencial privilegiada não foi aceita pelo projeto configurado.',
        }
      : {
          ok: true,
          code: 'SUPABASE_OK',
          detail: 'Credencial privilegiada aceita pelo projeto configurado no servidor.',
        };
  } catch {
    checks.supabase = {
      ok: false,
      code: 'SUPABASE_CONFIG_OR_NETWORK_ERROR',
      detail: 'Configuração privilegiada do Supabase inválida ou indisponível.',
    };
  }

  try {
    const asaasEnvironment = getAsaasEnvironment();
    authenticatedAsaasEnvironment = asaasEnvironment;
    const account = await asaasRequest<{ id?: string }>('/myAccount/status/');
    checks.asaas = account?.id
      ? {
          ok: true,
          code: 'ASAAS_AUTHENTICATED',
          detail: `Chave aceita pela API ${asaasEnvironment === 'sandbox' ? 'Sandbox' : 'de Produção'} do Asaas.`,
          httpStatus: 200,
        }
      : {
          ok: false,
          code: 'ASAAS_ACCOUNT_ID_MISSING',
          detail: 'O Asaas respondeu, mas não retornou identificador de conta.',
          httpStatus: 200,
        };
  } catch (error) {
    checks.asaas = diagnoseAsaasFailure(error);
    console.warn('[copiloto-asaas-health]', JSON.stringify({
      event: 'connection_test_failed',
      code: checks.asaas.code,
      httpStatus: checks.asaas.httpStatus ?? null,
    }));
  }

  // A real token probe is run only in the P127 Preview Sandbox. It never runs
  // against Production and sends an invalid body that the webhook rejects before persistence.
  if (vercelEnvironment === 'preview' && authenticatedAsaasEnvironment === 'sandbox' && checks.asaas?.ok === true && checks.asaas.code === 'ASAAS_AUTHENTICATED') {
    checks.webhook = await verifyWebhookToken();
    if (!checks.webhook.ok) {
      console.warn('[copiloto-asaas-health]', JSON.stringify({
        event: 'webhook_token_probe_failed',
        code: checks.webhook.code,
        httpStatus: checks.webhook.httpStatus ?? null,
      }));
    }
  }

  return res.status(200).json({
    ok: Object.values(checks).every((check) => check.ok),
    diagnosticVersion: 3,
    environment: `${vercelEnvironment}-asaas-${configuredAsaasEnvironment}`,
    checks,
  });
}
