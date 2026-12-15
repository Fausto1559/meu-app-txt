import { describe, expect, it } from "vitest";
import { isAuthCallbackUrl, shouldForcePublicEntry } from "./authEntry";

describe("public entry navigation", () => {
  it("shows the landing page on a normal visit to the root path", () => {
    expect(shouldForcePublicEntry("/", "", "")).toBe(true);
  });

  it("keeps the root path public even when the browser may have a saved session", () => {
    // Session state is intentionally not an input: root is the public entry point.
    expect(shouldForcePublicEntry("/", "?utm_source=direct", "")).toBe(true);
  });

  it("does not force the landing page on non-root paths", () => {
    expect(shouldForcePublicEntry("/refresh-homologacao.html", "", "")).toBe(false);
  });

  it("allows an explicit authenticated-app entry", () => {
    expect(shouldForcePublicEntry("/", "?app=1", "")).toBe(false);
  });

  it("preserves protected in-app destinations", () => {
    expect(shouldForcePublicEntry("/", "?tab=webhooks", "")).toBe(false);
    expect(shouldForcePublicEntry("/", "?lgpd=1", "")).toBe(false);
  });

  it("recognizes the PKCE code callback as an auth return, not a new public visit", () => {
    expect(isAuthCallbackUrl("?code=auth-code&login=1", "")).toBe(true);
    expect(shouldForcePublicEntry("/", "?code=auth-code&login=1", "")).toBe(false);
  });

  it("recognizes Supabase token-hash and implicit callbacks", () => {
    expect(isAuthCallbackUrl("?token_hash=one&type=magiclink", "")).toBe(true);
    expect(isAuthCallbackUrl("", "#access_token=token&token_type=bearer")).toBe(true);
  });

  it("keeps explicit login mode public until a real auth callback returns", () => {
    expect(shouldForcePublicEntry("/", "?login=1", "")).toBe(true);
  });
});
