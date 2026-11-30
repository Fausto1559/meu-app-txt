import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';
import { getAdminSupabase } from '../_lib/adminSupabase.js';
import { asaasRequest, getAsaasEnvironment } from '../_lib/asaas.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const authorization = await requireAdmin(req, ['owner']);
  if ('status' in authorization) {
    return res.status(authorization.status).json({ ok: false, error: authorization.error });
  }

  const checks: Record<string, { ok: boolean; detail: string }> = {};
  const configuredAsaasEnvironment = process.env.ASAAS_ENVIRONMENT || 'not-set';
  const vercelEnvironment = process.env.VERCEL_ENV || 'unknown';

  try {
    const supabase = getAdminSupabase();
    const { error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1 });
    checks.supabase = error
      ? { ok: false, detail: 'A credencial privilegiada não foi aceita pelo projeto configurado.' }
      : { ok: true, detail: 'Credencial privilegiada aceita pelo projeto configurado no servidor.' };
  } catch {
    checks.supabase = { ok: false, detail: 'Configuração privilegiada do Supabase inválida ou indisponível.' };
  }

  try {
    const asaasEnvironment = getAsaasEnvironment();
    const account = await asaasRequest<{ id?: string; general?: string }>('/myAccount/status/');
    checks.asaas = {
      ok: Boolean(account && account.id),
      detail: account?.id
        ? `Chave aceita pela API ${asaasEnvironment === 'sandbox' ? 'Sandbox' : 'de Produção'} do Asaas.`
        : 'API respondeu, mas não retornou identificador de conta.',
    };
  } catch (error) {
    const status = typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: number }).status)
      : 0;
    const message = error instanceof Error ? error.message : '';

    // Exibe somente diagnósticos seguros; nunca retorna a chave ou cabeçalhos.
    let detail = 'Falha inesperada ao validar o Asaas. Nenhuma operação de cobrança foi executada.';
    if (/ASAAS_ENVIRONMENT deve ser definido explicitamente/i.test(message)) {
      detail = 'Configuração ausente: ASAAS_ENVIRONMENT não foi definida para este deployment.';
    } else if (/ASAAS_ENVIRONMENT inválido/i.test(message)) {
      detail = 'Configuração inválida: ASAAS_ENVIRONMENT deve ser sandbox ou production.';
    } else if (/credencial do Asaas ausente/i.test(message)) {
      detail = 'ASAAS_API_KEY não está disponível no ambiente de execução deste deployment.';
    } else if (/contém espaços extras/i.test(message)) {
      detail = 'ASAAS_API_KEY contém espaços no início ou no fim. A chave não foi enviada ao Asaas.';
    } else if (/não corresponde ao ambiente/i.test(message)) {
      detail = 'O prefixo da ASAAS_API_KEY não corresponde ao ambiente selecionado. A requisição foi bloqueada antes de chegar ao Asaas.';
    } else if (status === 401) {
      detail = 'O Asaas Sandbox recusou a credencial (HTTP 401). A variável chegou à API, mas a chave não foi autenticada.';
    } else if (status === 403) {
      detail = 'O Asaas Sandbox recusou a autorização (HTTP 403). Verifique permissões e situação da credencial.';
    } else if (status > 0) {
      detail = `O Asaas respondeu com HTTP ${status}. A autenticação/consulta não foi concluída.`;
    } else if (error instanceof TypeError) {
      detail = 'Falha de rede ao acessar o Asaas Sandbox. Verifique conectividade e disponibilidade da API.';
    }

    checks.asaas = { ok: false, detail };
  }

  return res.status(200).json({
    ok: Object.values(checks).every((check) => check.ok),
    environment: `${vercelEnvironment}-asaas-${configuredAsaasEnvironment}`,
    checks,
  });
}
