import { describe, expect, it } from 'vitest';
import { resolveAuthRedirectUrl } from '../authEntry';

describe('resolveAuthRedirectUrl', () => {
  it('uses the configured stable Preview origin and always returns to the public root', () => {
    expect(resolveAuthRedirectUrl(
      'https://meu-app-txt-git-homologacao-p129-992b8d-app-copiloto-financeiro.vercel.app/some-old-path?app=1#video',
      'https://temporary-preview.vercel.app',
    )).toBe('https://meu-app-txt-git-homologacao-p129-992b8d-app-copiloto-financeiro.vercel.app/');
  });

  it('uses the current origin when no explicit Preview origin is configured', () => {
    expect(resolveAuthRedirectUrl(undefined, 'https://copilotofinanc.app.br/path?login=1'))
      .toBe('https://copilotofinanc.app.br/');
  });

  it('rejects insecure non-local HTTP callback origins', () => {
    expect(() => resolveAuthRedirectUrl('http://preview.example.com', 'https://fallback.example.com'))
      .toThrow(/HTTPS/);
  });

  it('rejects malformed callback origins', () => {
    expect(() => resolveAuthRedirectUrl('not a URL', 'https://fallback.example.com'))
      .toThrow(/ausente ou inválida/);
  });

  it('rejects embedded credentials', () => {
    expect(() => resolveAuthRedirectUrl('https://user:pass@example.com', 'https://fallback.example.com'))
      .toThrow(/credenciais/);
  });
});
