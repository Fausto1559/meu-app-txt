/**
 * Entry-point rules for the public landing/login screen and Supabase callbacks.
 * A normal visit to "/" is public; an auth callback may complete on the same origin.
 */
export function isAuthCallbackUrl(search = "", hash = ""): boolean {
  const params = new URLSearchParams(search);
  return (
    params.has("code") ||
    params.has("token_hash") ||
    /(?:^|[&#])access_token=/.test(hash) ||
    /(?:^|[&#])error=/.test(hash)
  );
}

export function shouldForcePublicEntry(search = "", hash = ""): boolean {
  if (isAuthCallbackUrl(search, hash)) return false;
  const params = new URLSearchParams(search);
  if (params.get("app") === "1" || params.has("tab") || params.get("lgpd") === "1") return false;
  return params.get("login") === "1";
}

/**
 * Resolve the public callback origin for Supabase Auth.
 * Preview deployments should provide VITE_AUTH_REDIRECT_URL with the stable
 * branch alias; production can omit it and use its own current origin.
 */
export function resolveAuthRedirectUrl(
  configuredRedirectUrl: string | undefined,
  currentOrigin: string,
): string {
  const candidate = configuredRedirectUrl?.trim() || currentOrigin.trim();
  let redirect: URL;
  try {
    redirect = new URL(candidate);
  } catch {
    throw new Error('VITE_AUTH_REDIRECT_URL ausente ou inválida para o retorno da autenticação.');
  }

  const isLocalDevelopment = redirect.protocol === 'http:' && redirect.hostname === 'localhost';
  if (
    (redirect.protocol !== 'https:' && !isLocalDevelopment) ||
    redirect.username ||
    redirect.password
  ) {
    throw new Error('VITE_AUTH_REDIRECT_URL deve usar HTTPS e não pode conter credenciais.');
  }

  // Auth always returns to the public entry route. A successful callback is
  // recognized from its code/token parameters; it does not need ?app=1.
  redirect.pathname = '/';
  redirect.search = '';
  redirect.hash = '';
  return redirect.toString();
}

