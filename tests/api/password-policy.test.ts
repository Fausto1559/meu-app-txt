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

function createRequest(password: string, headers: Record<string, string> = {}) {
  return { method: 'POST', headers, body: { password } } as any;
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

  it('rejeita corpo acima de 4 KiB mesmo quando content-length não é informado', async () => {
    const oversizedPassword = 'A'.repeat(4097);
    const response = createResponse();
    await handler(createRequest(oversizedPassword), response);

    expect(response.statusCode).toBe(413);
    expect(response.payload).toMatchObject({ ok: false, code: 'PAYLOAD_TOO_LARGE' });
  });

  it('rejeita content-length acima de 4 KiB antes de processar a senha', async () => {
    const response = createResponse();
    await handler({
      method: 'POST',
      headers: { 'content-length': '5000' },
      body: { password: 'SenhaForte123!' },
    } as any, response);

    expect(response.statusCode).toBe(413);
    expect(response.payload).toMatchObject({ ok: false, code: 'PAYLOAD_TOO_LARGE' });
  });

  it('limita a 10 consultas por minuto por IP na mesma instância', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      text: async () => '',
    }) as Response);
    vi.stubGlobal('fetch', fetchMock);

    let response = createResponse();
    for (let attempt = 0; attempt < 11; attempt += 1) {
      response = createResponse();
      await handler(createRequest('SenhaForte123!', { 'x-forwarded-for': '192.0.2.77, 198.51.100.1' }), response);
    }

    expect(response.statusCode).toBe(429);
    expect(response.payload).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
    expect(response.headers['Retry-After']).toBe('60');
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('preserva HTTP 410 do endpoint legado em métodos diferentes de POST', async () => {
    const response = createResponse();
    await handler({ method: 'GET' } as any, response);

    expect(response.statusCode).toBe(410);
    expect(response.payload).toMatchObject({ ok: false });
  });

  it('preserva HTTP 410 em POST que não seja solicitação da política de senha', async () => {
    const response = createResponse();
    await handler({ method: 'POST', body: {} } as any, response);

    expect(response.statusCode).toBe(410);
    expect(response.payload).toMatchObject({ ok: false });
  });

});
