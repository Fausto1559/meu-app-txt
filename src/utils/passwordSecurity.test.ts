import { afterEach, describe, expect, it, vi } from 'vitest';
import { enforcePasswordPolicy } from './passwordSecurity';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('enforcePasswordPolicy', () => {
  it('envia a senha para a rota same-origin e aceita validação aprovada', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, compromised: false }),
    }) as Response);
    vi.stubGlobal('fetch', fetchMock);

    await expect(enforcePasswordPolicy('SenhaForte123!')).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith('/api/auth/password-policy', expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
    }));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      password: 'SenhaForte123!',
    });
  });

  it('rejeita uma senha comprometida com a mensagem segura do backend', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: false,
      status: 409,
      json: async () => ({
        ok: false,
        code: 'PASSWORD_COMPROMISED',
        message: 'Esta senha apareceu em vazamentos conhecidos. Escolha uma senha diferente.',
      }),
    }) as Response));

    await expect(enforcePasswordPolicy('SenhaForte123!')).rejects.toThrow(
      /apareceu em vazamentos conhecidos/i,
    );
  });

  it('falha fechada quando a rota de verificação não pode ser alcançada', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      throw new TypeError('network unavailable');
    }));

    await expect(enforcePasswordPolicy('SenhaForte123!')).rejects.toThrow(
      /Não foi possível verificar a senha com segurança/i,
    );
  });
});
