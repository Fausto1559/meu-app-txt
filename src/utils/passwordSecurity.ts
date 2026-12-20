import { apiFetch } from './apiTransport';

const PASSWORD_POLICY_ENDPOINT = '/api/webhooks';

type PasswordPolicyResponse = {
  ok?: boolean;
  code?: string;
  message?: string;
};

/**
 * Confirma a política no servidor antes de enviar a senha ao Supabase Auth.
 * O servidor consulta o HIBP com k-anonymity e envia apenas 5 caracteres
 * do hash SHA-1 para o serviço externo.
 */
export async function enforcePasswordPolicy(password: string): Promise<void> {
  let response: Response;

  try {
    response = await apiFetch(PASSWORD_POLICY_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
  } catch {
    throw new Error(
      'Não foi possível verificar a senha com segurança. Verifique sua conexão e tente novamente.',
    );
  }

  let result: PasswordPolicyResponse;
  try {
    result = await response.json() as PasswordPolicyResponse;
  } catch {
    throw new Error('Não foi possível confirmar a segurança da senha. Tente novamente.');
  }

  if (response.ok && result.ok === true) return;

  if (response.status === 503 || result.code === 'PASSWORD_CHECK_UNAVAILABLE') {
    throw new Error(
      result.message ||
      'A consulta de senhas comprometidas está temporariamente indisponível. Tente novamente.',
    );
  }

  throw new Error(
    result.message ||
    'A senha não atende aos requisitos de segurança. Escolha outra senha e tente novamente.',
  );
}
