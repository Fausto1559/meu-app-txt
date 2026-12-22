// Public gateway: every business route is authenticated by its own handler.
// The health route returns configuration-presence flags only; it never returns secrets or user data.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import handler0 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/admin/asaas-readonly-audit.ts";
import handler1 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/admin/asaas-webhooks.ts";
import handler2 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/admin/audit-logs.ts";
import handler3 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/admin/billing-health.ts";
import handler4 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/admin/billing-reconciliation.ts";
import handler5 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/admin/me.ts";
import handler6 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/admin/saas-reports.ts";
import handler7 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/admin/webhook-events.ts";
import handler8 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/billing/checkout.ts";
import handler9 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/billing/status.ts";
import handler10 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/webhook.ts";
import handler11 from "https://raw.githubusercontent.com/Fausto1559/meu-app-txt/e4234be848ec7d6282d9f565db89c1af7297c456/api/webhooks.ts";
const ROUTES: Record<string, any> = {
  "/api/admin/asaas-readonly-audit": handler0,
  "/api/admin/asaas-webhooks": handler1,
  "/api/admin/audit-logs": handler2,
  "/api/admin/billing-health": handler3,
  "/api/admin/billing-reconciliation": handler4,
  "/api/admin/me": handler5,
  "/api/admin/saas-reports": handler6,
  "/api/admin/webhook-events": handler7,
  "/api/billing/checkout": handler8,
  "/api/billing/status": handler9,
  "/api/webhook": handler10,
  "/api/webhooks": handler11,
};

const secretKeys = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); }
  catch { return {}; }
})();
const processEnv = {
  SUPABASE_URL: Deno.env.get("SUPABASE_URL") || "",
  SUPABASE_SECRET_KEY: secretKeys.default || Deno.env.get("SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  SUPABASE_SERVICE_ROLE_KEY: secretKeys.service_role || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  // The homologation gateway is hard-pinned to Asaas Sandbox. Any other value fails closed.
  ASAAS_ENVIRONMENT: Deno.env.get("ASAAS_ENVIRONMENT") === "sandbox" ? "sandbox" : "",
  ASAAS_API_KEY: Deno.env.get("ASAAS_API_KEY") || "",
  ASAAS_WEBHOOK_TOKEN: Deno.env.get("ASAAS_WEBHOOK_TOKEN") || "",
  VERCEL_ENV: "preview",
  VERCEL_URL: ""
};
(globalThis as any).process = { env: processEnv };
const nodeBuffer = await import("node:buffer");
(globalThis as any).Buffer = nodeBuffer.Buffer;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-region, asaas-access-token",
  "Access-Control-Expose-Headers": "x-sb-edge-region, x-copiloto-api-runtime",
  "Vary": "Origin"
};

function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(CORS_HEADERS);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Copiloto-API-Runtime", "supabase-edge-sa-east-1");
  new Headers(extraHeaders).forEach((v, k) => headers.set(k, v));
  return new Response(JSON.stringify(data), { status, headers });
}

function toQueryRecord(searchParams: URLSearchParams): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of searchParams.entries()) {
    const prev = query[key];
    if (prev === undefined) query[key] = value;
    else if (Array.isArray(prev)) prev.push(value);
    else query[key] = [prev, value];
  }
  return query;
}

async function readBody(request: Request): Promise<unknown> {
  if (request.method === "GET" || request.method === "HEAD") return undefined;
  const raw = await request.text();
  if (!raw) return undefined;
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) return raw;
  try { return JSON.parse(raw); }
  catch { throw new Error("INVALID_JSON_BODY"); }
}

function makeVercelResponse() {
  let statusCode = 200;
  let body: string | null = null;
  const headers = new Headers();
  const response = {
    status(code: number) {
      statusCode = Number.isInteger(code) && code >= 200 && code <= 599 ? code : 500;
      return response;
    },
    setHeader(name: string, value: string | number | string[]) {
      headers.set(name, Array.isArray(value) ? value.join(", ") : String(value));
      return response;
    },
    json(payload: unknown) {
      body = JSON.stringify(payload);
      if (!headers.has("content-type")) headers.set("Content-Type", "application/json; charset=utf-8");
      return response;
    },
    end(payload?: string) {
      body = payload ?? null;
      return response;
    },
    toResponse() {
      const resultHeaders = new Headers(CORS_HEADERS);
      headers.forEach((v, k) => resultHeaders.set(k, v));
      resultHeaders.set("X-Copiloto-API-Runtime", "supabase-edge-sa-east-1");
      if (statusCode !== 204 && statusCode !== 304 && body === null) body = "";
      return new Response(statusCode === 204 || statusCode === 304 ? null : body, {
        status: statusCode,
        headers: resultHeaders
      });
    }
  };
  return response;
}

Deno.serve(async (request: Request) => {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

  if (url.pathname.endsWith("/__health")) {
    return json({
      ok: true,
      service: "copiloto-api",
      region: Deno.env.get("SB_REGION") || "unknown",
      supabaseAdminConfigured: Boolean(processEnv.SUPABASE_URL && processEnv.SUPABASE_SECRET_KEY),
      asaasConfigured: Boolean(processEnv.ASAAS_ENVIRONMENT === "sandbox" && processEnv.ASAAS_API_KEY),
      asaasWebhookConfigured: Boolean(processEnv.ASAAS_WEBHOOK_TOKEN && processEnv.ASAAS_WEBHOOK_TOKEN.length >= 32)
    });
  }

  // Supabase's edge gateway/runtime can expose the incoming pathname with
  // or without the public /functions/v1/<slug> prefix. Resolve by exact route
  // suffix so both forms reach the same authenticated API handler.
  const routePath = Object.keys(ROUTES).find((candidate) =>
    url.pathname === candidate || url.pathname.endsWith(candidate)
  );
  const handler = routePath ? ROUTES[routePath] : undefined;
  if (!handler) return json({ ok: false, error: "Not Found" }, 404);

  let body: unknown;
  try { body = await readBody(request); }
  catch { return json({ ok: false, error: "JSON inválido." }, 400); }

  const query = toQueryRecord(url.searchParams);
  delete query.forceFunctionRegion;
  const requestHeaders = Object.fromEntries(request.headers.entries());
  const apiRequest = {
    method: request.method,
    url: request.url,
    headers: requestHeaders,
    body,
    query,
    socket: { remoteAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined }
  };

  const output = makeVercelResponse();
  try {
    await handler(apiRequest, output);
    return output.toResponse();
  } catch (error) {
    console.error("Falha no gateway de APIs do Copiloto:", error instanceof Error ? error.message : "erro desconhecido");
    return json({ ok: false, error: "Serviço temporariamente indisponível." }, 500);
  }
});
