import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const runtimeConfig = (globalThis as any).__COPILOTO_RUNTIME_CONFIG__;
const configuredUrl = runtimeConfig?.supabaseUrl || (import.meta as any).env?.VITE_SUPABASE_URL;
const configuredAnonKey = runtimeConfig?.supabaseAnonKey || (import.meta as any).env?.VITE_SUPABASE_ANON_KEY;

const validUrl =
  typeof configuredUrl === 'string' &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(configuredUrl.trim());
const validKey =
  typeof configuredAnonKey === 'string' &&
  configuredAnonKey.trim().length >= 20 &&
  !/placeholder|sensitive/i.test(configuredAnonKey);

export const supabaseConfigurationReady = validUrl && validKey;

// Keep the shell renderable so the user can see a configuration error. Auth UI
// is disabled until both public project settings are valid; never present this
// placeholder client as a successful connection.
// Vercel continues to use VITE_* build-time values. Cloud Run may inject only
// the browser-safe Supabase URL and public anon/publishable key at runtime.
const supabaseUrl = validUrl ? configuredUrl.trim().replace(/\/$/, '') : 'https://placeholder.supabase.co';
const supabaseAnonKey = validKey ? configuredAnonKey.trim() : 'placeholder-key';

let client: SupabaseClient;
try {
  client = createClient(supabaseUrl, supabaseAnonKey);
} catch (error) {
  console.error('Supabase: falha ao criar o cliente com a configuração disponível.', error);
  client = createClient('https://placeholder.supabase.co', 'placeholder-key');
}

export const supabase = client;
