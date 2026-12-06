type PasswordPolicyResponse = { ok?: boolean; code?: string; message?: string };

/** Run before Supabase signUp() and updateUser({ password }). */
export async function enforcePasswordPolicy(password: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch('/api/password-policy', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
  } catch {
    throw new Error('Não foi possível verificar a senha com segurança. Verifique sua conexão e tente novamente.');
  }

  let result: PasswordPolicyResponse;
  try {
    result = await response.json() as PasswordPolicyResponse;
  } catch {
    throw new Error('Não foi possível confirmar a segurança da senha. Tente novamente.');
  }

  if (response.ok && result.ok === true) return;
  throw new Error(result.message || 'A senha não foi aprovada pela política de segurança.');
}
