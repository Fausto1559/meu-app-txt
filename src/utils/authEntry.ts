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

export function shouldForcePublicEntry(pathname = "/", search = "", hash = ""): boolean {
  if (isAuthCallbackUrl(search, hash)) return false;
  const params = new URLSearchParams(search);
  if (params.get("app") === "1" || params.has("tab") || params.get("lgpd") === "1") return false;
  return params.get("login") === "1" || pathname === "/";
}
