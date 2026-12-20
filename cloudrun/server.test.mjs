import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCloudRunServer, buildRuntimeConfigScript } from './server.mjs';

describe('Cloud Run HTTP adapter', () => {
  let distDir;
  let server;
  let baseUrl;

  const worker = {
    async fetch(request, environment) {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) {
        let body = null;
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          const text = await request.text();
          body = text ? JSON.parse(text) : null;
        }
        return Response.json({
          ok: true,
          method: request.method,
          pathname: url.pathname,
          public: url.searchParams.get('public'),
          authorization: request.headers.get('authorization'),
          body,
          repeated: url.searchParams.getAll('tag'),
        }, { headers: { 'Cache-Control': 'no-store' } });
      }
      return environment.ASSETS.fetch(request);
    },
  };

  before(async () => {
    distDir = await mkdtemp(join(tmpdir(), 'copiloto-cloudrun-'));
    await mkdir(join(distDir, 'assets'), { recursive: true });
    await writeFile(join(distDir, 'index.html'), '<!doctype html><title>POC SPA</title>');
    await writeFile(join(distDir, 'assets', 'app-a1b2c3d4.js'), 'globalThis.poc = true;');
    await writeFile(join(distDir, 'video.mp4'), '0123456789');
    server = createCloudRunServer({
      distDir,
      env: {
        SUPABASE_URL: 'https://eerqeimqzkgdpvutjfhm.supabase.co',
        SUPABASE_ANON_KEY: 'sb_publishable_poc_public_test_key_1234567890',
        SUPABASE_SECRET_KEY: 'poc-server-secret-must-never-be-public',
        ASAAS_API_KEY: 'poc-asaas-secret-must-never-be-public',
        ASAAS_WEBHOOK_TOKEN: 'poc-webhook-secret-must-never-be-public',
      },
      worker,
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = 'http://127.0.0.1:' + server.address().port;
  });

  after(async () => {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    if (distDir) await rm(distDir, { recursive: true, force: true });
  });

  it('serves the SPA entry point for extensionless routes with no-store headers', async () => {
    const response = await fetch(baseUrl + '/painel/financeiro');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /POC SPA/);
    assert.match(response.headers.get('cache-control') || '', /no-store/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  });

  it('serves hashed assets with immutable caching', async () => {
    const response = await fetch(baseUrl + '/assets/app-a1b2c3d4.js');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') || '', /immutable/);
    assert.match(await response.text(), /poc = true/);
  });

  it('bridges API method, bearer header, JSON body, and repeated query values', async () => {
    const response = await fetch(baseUrl + '/api/test?tag=one&tag=two', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer poc-session-token',
      },
      body: JSON.stringify({ action: 'read_only_probe' }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ok: true,
      method: 'POST',
      pathname: '/api/test',
      public: null,
      authorization: 'Bearer poc-session-token',
      body: { action: 'read_only_probe' },
      repeated: ['one', 'two'],
    });
  });

  it('serves runtime configuration without exposing server-only secrets', async () => {
    const response = await fetch(baseUrl + '/runtime-config.js');
    const script = await response.text();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') || '', /no-store/);
    assert.match(script, /eerqeimqzkgdpvutjfhm\.supabase\.co/);
    assert.match(script, /sb_publishable_poc_public_test_key/);
    assert.doesNotMatch(script, /poc-server-secret|poc-asaas-secret|poc-webhook-secret|SUPABASE_SECRET_KEY|ASAAS_API_KEY/);
  });

  it('supports byte ranges for the landing-page video', async () => {
    const response = await fetch(baseUrl + '/video.mp4', { headers: { range: 'bytes=2-5' } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(await response.text(), '2345');
  });

  it('returns a health response independently from Supabase credentials', async () => {
    const response = await fetch(baseUrl + '/healthz');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ok: true,
      service: 'copiloto-financeiro',
      environment: 'cloud-run-poc',
    });
  });

  it('does not expose secrets when Supabase public configuration is invalid', () => {
    const script = buildRuntimeConfigScript({
      SUPABASE_URL: 'https://wrong.example.com',
      SUPABASE_ANON_KEY: 'server-role-secret',
      SUPABASE_SECRET_KEY: 'never-expose-this',
      ASAAS_API_KEY: 'never-expose-this-either',
    });
    assert.match(script, /"supabaseUrl":""/);
    assert.match(script, /"supabaseAnonKey":""/);
    assert.doesNotMatch(script, /never-expose-this|server-role-secret/);

  it('preserves the existing public legal-profile API rewrite', async () => {
    const response = await fetch(baseUrl + '/api/legal/profile');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ok: true,
      method: 'GET',
      pathname: '/api/billing/status',
      public: 'legal-profile',
      authorization: null,
      body: null,
      repeated: [],
    });
  });
  });
});
