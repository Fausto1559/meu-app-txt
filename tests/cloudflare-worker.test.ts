import { describe, expect, it, vi } from 'vitest';
import { createApiWorker, type ApiHandler, type WorkerEnvironment } from '../worker/index';

function createEnvironment(fetch = vi.fn(async () => new Response('spa-index', { status: 200 }))) {
  return {
    env: { ASSETS: { fetch } } as unknown as WorkerEnvironment,
    fetch,
  };
}

describe('Cloudflare Worker Vercel API compatibility adapter', () => {
  it('sends non-API paths to the Vite static asset binding', async () => {
    const { env, fetch } = createEnvironment();
    const worker = createApiWorker({});

    const response = await worker.fetch(new Request('https://preview.example.com/dashboard'), env);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('spa-index');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('returns JSON 404 for unknown API routes without SPA fallback', async () => {
    const { env, fetch } = createEnvironment();
    const worker = createApiWorker({});

    const response = await worker.fetch(new Request('https://preview.example.com/api/not-found'), env);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, error: 'Not Found' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('bridges JSON body, headers, duplicate query values, client IP and Vercel response methods', async () => {
    let received: any;
    const handler: ApiHandler = async (request, response) => {
      received = request;
      response
        .setHeader('X-Preview-Adapter', 'cloudflare')
        .status(202)
        .json({ ok: true, action: (request.body as any).action });
    };
    const { env } = createEnvironment();
    const worker = createApiWorker({ '/api/test': handler });

    const response = await worker.fetch(new Request(
      'https://preview.example.com/api/test?tag=one&tag=two&single=value',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer preview-token',
          'cf-connecting-ip': '192.0.2.10',
        },
        body: JSON.stringify({ action: 'privacy_probe' }),
      },
    ), env);

    expect(response.status).toBe(202);
    expect(response.headers.get('x-preview-adapter')).toBe('cloudflare');
    expect(await response.json()).toEqual({ ok: true, action: 'privacy_probe' });
    expect(received.headers.authorization).toBe('Bearer preview-token');
    expect(received.query).toEqual({ tag: ['one', 'two'], single: 'value' });
    expect(received.socket.remoteAddress).toBe('192.0.2.10');
  });

  it('rejects malformed JSON before calling an API handler', async () => {
    const handler = vi.fn();
    const { env } = createEnvironment();
    const worker = createApiWorker({ '/api/test': handler });

    const response = await worker.fetch(new Request('https://preview.example.com/api/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid',
    }), env);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: 'JSON inválido.' });
    expect(handler).not.toHaveBeenCalled();
  });
});
