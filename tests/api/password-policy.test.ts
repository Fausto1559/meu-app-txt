import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/webhooks';

function createResponse() {
  const response: any = {
    statusCode: 0,
    payload: null,
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.payload = payload;
      return this;
    },
  };
  return response;
}

function createRequest(password: string) {
  return { method: 'POST', body: { password } } as any;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('POST /api/auth/password-policy', () => {
  it('permite senha forte não encontrada no HIBP e usa somente o prefixo SHA-1', async () => {
    const password = 'SenhaForte123!';
    const digest = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      text: async () => '00000000000000000000000000000000000:0\r\n',
    }) as Response);
    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();
    await handler(createRequest(password), response);

    expect(response.statusCode).toBe(200);
    expect(response.payload).toEqual({ ok: true, compromised: false });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.pwnedpasswords.com/range/' + digest.slice(0, 5),
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          'Add-Padding': 'true',
          'User-Agent': expect.stringContaining('CopilotoFinanceiro'),
        }),
        cache: 'no-store',
      }),
    );
    const outgoingUrl = String(fetchMock.mock.calls[0][0]);
    expect(outgoingUrl).not.toContain(password);
    expect(outgoingUrl).not.toContain(digest);
    expect(response.headers['Cache-Control']).toContain('no-store');
    expect(response.headers['Referrer-Policy']).toBe('no-referrer');
  });

  it('bloqueia senha encontrada na resposta HIBP', async () => {
    const password = 'OutraSenhaForte456!';
    const digest = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      text: async () => digest.slice(5) + ':17\r\n',
    }) as Response);
    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();
    await handler(createRequest(password), response);

    expect(response.statusCode).toBe(409);
    expect(response.payload).toMatchObject({
      ok: false,
      code: 'PASSWORD_COMPROMISED',
    });
  });

  it('rejeita senha fraca antes de consultar o HIBP', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      throw new Error('must not be called');
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = createResponse();
    await handler(createRequest('senha fraca 123'), response);

    expect(response.statusCode).toBe(400);
    expect(response.payload).toMatchObject({ ok: false, code: 'WEAK_PASSWORD' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falha fechada com HTTP 503 quando o HIBP está indisponível', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      throw new Error('upstream unavailable');
    }));

    const response = createResponse();
    await handler(createRequest('SenhaForte123!'), response);

    expect(response.statusCode).toBe(503);
    expect(response.payload).toMatchObject({
      ok: false,
      code: 'PASSWORD_CHECK_UNAVAILABLE',
    });
  });

  it('rejeita métodos diferentes de POST', async () => {
    const response = createResponse();
    await handler({ method: 'GET' } as any, response);

    expect(response.statusCode).toBe(405);
    expect(response.headers.Allow).toBe('POST');
  });

  it('rejeita requisições sem senha', async () => {
    const response = createResponse();
    await handler({ method: 'POST', body: {} } as any, response);

    expect(response.statusCode).toBe(400);
    expect(response.payload).toMatchObject({ ok: false, code: 'PASSWORD_REQUIRED' });
  });

  it('preserva o status HTTP 410 do endpoint legado para métodos sem política de senha', async () => {
    const response = createResponse();
    await handler({ method: 'GET' } as any, response);

    expect(response.statusCode).toBe(410);
    expect(response.payload).toMatchObject({
      ok: false,
      error: 'Endpoint legado desativado. Utilize /api/webhook.',
    });
  });

  it('preserva o contrato legado para POST sem campo de senha', async () => {
    const response = createResponse();
    await handler({ method: 'POST', body: { event: 'legacy' } } as any, response);

    expect(response.statusCode).toBe(410);
    expect(response.payload).toMatchObject({ ok: false });
  });

});
