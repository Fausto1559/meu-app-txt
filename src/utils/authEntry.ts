/**
 * Entry-point rules for the public landing page and Supabase auth callbacks.
 * A normal visit to "/" is always public; only explicit app intent or an
 * auth callback may bypass the public entry screen.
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

export function shouldForcePublicEntry(
  pathname = "/",
  search = "",
  hash = "",
): boolean {
  if (isAuthCallbackUrl(search, hash)) return false;

  const params = new URLSearchParams(search);
  if (params.get("app") === "1" || params.has("tab") || params.get("lgpd") === "1") {
    return false;
  }

  return params.get("login") === "1" || pathname === "/";
}
