const EDGE_REGION = 'sa-east-1';
const EDGE_BACKEND = 'supabase-edge';

export type ApiTransportSettings = {
  backend?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
};

function runtimeSettings(): ApiTransportSettings {
  const env = (import.meta as any).env ?? {};
  return {
    backend: typeof env.VITE_API_BACKEND === 'string' ? env.VITE_API_BACKEND : 'vercel',
    supabaseUrl: typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL : '',
    supabaseAnonKey: typeof env.VITE_SUPABASE_ANON_KEY === 'string' ? env.VITE_SUPABASE_ANON_KEY : '',
  };
}

function normalizeSupabaseUrl(value: string | undefined): string {
  const raw = (value ?? '').trim();
  let parsed: URL;
  try { parsed = new URL(raw); }
  catch { throw new Error('VITE_SUPABASE_URL ausente ou inválida para o backend Supabase Edge.'); }
  if (parsed.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/i.test(parsed.hostname) || parsed.username || parsed.password) {
    throw new Error('VITE_SUPABASE_URL deve apontar para um projeto Supabase HTTPS válido.');
  }
  return parsed.origin;
}

/**
 * Maps only application API paths. Static assets, auth URLs and other
 * destinations are left untouched. Vercel remains the default until the
 * explicit VITE_API_BACKEND=supabase-edge release flag is supplied.
 */
export function resolveApiUrl(input: string | URL, settings: ApiTransportSettings): string {
  const raw = input instanceof URL ? input.toString() : input;
  if (!raw.startsWith('/api/')) return raw;
  if ((settings.backend ?? 'vercel').trim().toLowerCase() !== EDGE_BACKEND) return raw;
  const origin = normalizeSupabaseUrl(settings.supabaseUrl);
  return new URL(`/functions/v1/copiloto-api${raw}`, origin).toString();
}

/**
 * External Asaas callbacks cannot set x-region themselves. Pin the callback
 * through Supabase's supported forceFunctionRegion query parameter.
 */
export function getWebhookEndpoint(applicationOrigin: string, settings: ApiTransportSettings = runtimeSettings()): string {
  if ((settings.backend ?? 'vercel').trim().toLowerCase() !== EDGE_BACKEND) {
    return new URL('/api/webhook', applicationOrigin).toString();
  }
  const endpoint = new URL(resolveApiUrl('/api/webhook', settings));
  endpoint.searchParams.set('forceFunctionRegion', EDGE_REGION);
  return endpoint.toString();
}

export function buildApiHeaders(
  inputHeaders: HeadersInit | undefined,
  settings: ApiTransportSettings,
): Headers {
  const headers = new Headers(inputHeaders);
  if ((settings.backend ?? 'vercel').trim().toLowerCase() !== EDGE_BACKEND) return headers;

  const publicKey = (settings.supabaseAnonKey ?? '').trim();
  if (publicKey.length < 20 || /placeholder|sensitive/i.test(publicKey)) {
    throw new Error('VITE_SUPABASE_ANON_KEY ausente ou inválida para o backend Supabase Edge.');
  }

  // Browser-safe publishable/anon key, never a service-role secret.
  // Keep the signed-in user's JWT separately in Authorization.
  headers.set('apikey', publicKey);
  headers.set('x-region', EDGE_REGION);
  return headers;
}

export async function apiFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const settings = runtimeSettings();
  const destination = resolveApiUrl(input, settings);
  const original = input instanceof URL ? input.toString() : input;
  const usesEdge = destination !== original;
  const headers = buildApiHeaders(init?.headers, settings);
  return fetch(destination, { ...init, ...(usesEdge ? { headers } : {}) });
}
