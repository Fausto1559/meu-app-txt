// Static fallback for Vercel previews. Cloud Run serves this path dynamically.
globalThis.__COPILOTO_RUNTIME_CONFIG__ = Object.freeze({
  supabaseUrl: '',
  supabaseAnonKey: '',
});
