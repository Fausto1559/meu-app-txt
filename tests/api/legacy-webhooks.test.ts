import { describe, expect, it } from 'vitest';
import handler from '../../api/webhooks';

function createResponse() {
  return {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: null as unknown,
    setHeader(name: string, value: string) { this.headers[name] = value; },
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}

describe('legacy /api/webhooks route', () => {
  it.each(['GET', 'POST', 'PUT', 'DELETE'])('rejects %s with HTTP 410', async (method) => {
    const response = createResponse();
    await handler({ method, headers: {}, body: {} } as any, response);
    expect(response.statusCode).toBe(410);
    expect(response.headers['Cache-Control']).toContain('no-store');
    expect(response.body).toMatchObject({ ok: false });
  });
});
