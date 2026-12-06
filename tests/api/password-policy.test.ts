import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../../api/password-policy';

function responseMock() {
  return {
    statusCode: 0, payload: null as any, headers: {} as Record<string, string>,
    setHeader(name: string, value: string) { this.headers[name] = value; return this; },
    status(code: number) { this.statusCode = code; return this; },
    json(payload: any) { this.payload = payload; return this; },
  };
}
function request(password: string, headers: Record<string, string> = {}) {
  return { method: 'POST', headers, body: { password } } as any;
}
afterEach(() => vi.unstubAllGlobals());

describe('POST /api/password-policy', () => {
  it('usa k-anonymity e permite senha não encontrada', async () => {
    const password = 'SenhaForte123!';
    const hash = createHash('sha1').update(password).digest('hex').toUpperCase();
    const fetchMock = vi.fn(async () => ({ ok: true, text: async () => '00000000000000000000000000000000000:0\r\n' }) as Response);
    vi.stubGlobal('fetch', fetchMock);
    const res = responseMock();
    await handler(request(password), res);
    expect(res.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.pwnedpasswords.com/range/' + hash.slice(0, 5),
      expect.objectContaining({ method: 'GET', cache: 'no-store', headers: expect.objectContaining({ 'Add-Padding': 'true' }) }),
    );
    expect(String(fetchMock.mock.calls[0][0])).not.toContain(hash);
  });

  it('bloqueia senha comprometida', async () => {
    const password = 'OutraSenhaForte456!';
    const suffix = createHash('sha1').update(password).digest('hex').slice(5).toUpperCase();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => suffix + ':42\r\n' }) as Response));
    const res = responseMock();
    await handler(request(password), res);
    expect(res.statusCode).toBe(409);
    expect(res.payload.code).toBe('PASSWORD_COMPROMISED');
  });

  it('rejeita senha fraca antes de consultar HIBP', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = responseMock();
    await handler(request('senha fraca'), res);
    expect(res.statusCode).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falha fechada se HIBP falhar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const res = responseMock();
    await handler(request('SenhaForte123!'), res);
    expect(res.statusCode).toBe(503);
  });

  it('aplica limite de requisições por IP na mesma instância', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, text: async () => '' }) as Response);
    vi.stubGlobal('fetch', fetchMock);
    let last = responseMock();
    for (let i = 0; i < 11; i++) {
      last = responseMock();
      await handler(request('SenhaForte123!', { 'x-forwarded-for': '192.0.2.10' }), last);
    }
    expect(last.statusCode).toBe(429);
  });

  it('rejeita corpo acima de 4 KiB', async () => {
    const res = responseMock();
    await handler({ method: 'POST', headers: { 'content-length': '5000' }, body: {} } as any, res);
    expect(res.statusCode).toBe(413);
  });

  it('rejeita método diferente de POST', async () => {
    const res = responseMock();
    await handler({ method: 'GET', headers: {} } as any, res);
    expect(res.statusCode).toBe(405);
  });
});
