import { describe, expect, it } from 'vitest';
import { buildApiHeaders, getWebhookEndpoint, resolveApiUrl } from './apiTransport';

const edgeSettings = { backend: 'supabase-edge', supabaseUrl: 'https://eerqeimqzkgdpvutjfhm.supabase.co', supabaseAnonKey: 'sb_publishable_test_key_long_enough_123456' };

describe('API transport routing', () => {
  it('preserves same-origin Vercel API paths by default', () => {
    expect(resolveApiUrl('/api/billing/status?resource=finance-radar', { backend: 'vercel', supabaseUrl: edgeSettings.supabaseUrl })).toBe('/api/billing/status?resource=finance-radar');
  });
  it('maps API paths to the Supabase Edge gateway and preserves query parameters', () => {
    expect(resolveApiUrl('/api/billing/status?resource=finance-radar', edgeSettings)).toBe('https://eerqeimqzkgdpvutjfhm.supabase.co/functions/v1/copiloto-api/api/billing/status?resource=finance-radar');
  });
  it('does not rewrite static assets or non-API destinations', () => {
    expect(resolveApiUrl('/assets/index.js', edgeSettings)).toBe('/assets/index.js');
    expect(resolveApiUrl('https://accounts.google.com/oauth', edgeSettings)).toBe('https://accounts.google.com/oauth');
  });
  it('fails closed when Edge mode is enabled without a valid Supabase URL', () => {
    expect(() => resolveApiUrl('/api/admin/me', { backend: 'supabase-edge', supabaseUrl: '' })).toThrow(/VITE_SUPABASE_URL/);
    expect(() => resolveApiUrl('/api/admin/me', { backend: 'supabase-edge', supabaseUrl: 'http://eerqeimqzkgdpvutjfhm.supabase.co' })).toThrow(/HTTPS/);
  });
  it('keeps the existing Vercel webhook URL unless Edge mode is explicit', () => {
    expect(getWebhookEndpoint('https://sandbox-hook.example.com', { backend: 'vercel', supabaseUrl: edgeSettings.supabaseUrl })).toBe('https://sandbox-hook.example.com/api/webhook');
  });
  it('pins external Asaas callbacks to the São Paulo Edge region', () => {
    expect(getWebhookEndpoint('https://app.example.com', edgeSettings)).toBe('https://eerqeimqzkgdpvutjfhm.supabase.co/functions/v1/copiloto-api/api/webhook?forceFunctionRegion=sa-east-1');
  });
  it('adds the public apikey and São Paulo region while preserving the user JWT', () => {
    const headers = buildApiHeaders(
      { Authorization: 'Bearer user-access-token', 'Content-Type': 'application/json' },
      edgeSettings,
    );
    expect(headers.get('apikey')).toBe(edgeSettings.supabaseAnonKey);
    expect(headers.get('x-region')).toBe('sa-east-1');
    expect(headers.get('Authorization')).toBe('Bearer user-access-token');
    expect(headers.get('Content-Type')).toBe('application/json');
  });
  it('fails closed in Edge mode without the public Supabase key', () => {
    expect(() => buildApiHeaders(undefined, {
      backend: 'supabase-edge',
      supabaseUrl: edgeSettings.supabaseUrl,
    })).toThrow(/VITE_SUPABASE_ANON_KEY/);
  });

});
