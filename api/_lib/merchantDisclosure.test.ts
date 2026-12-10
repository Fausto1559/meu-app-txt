import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_CONTRACT_VERSION, getMerchantDisclosure } from './merchantDisclosure';

describe('public merchant disclosure', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('does not invent or expose a partial supplier identity', () => {
    const result = getMerchantDisclosure({});
    expect(result.ready).toBe(false);
    expect(result.merchant).toBeNull();
    expect(result.missingFields).toHaveLength(5);
  });

  it('accepts a complete supplier identity and publishes a fixed contract version', () => {
    const result = getMerchantDisclosure({
      COPILOT_LEGAL_ENTITY_NAME: 'Empresa Exemplo Ltda.',
      COPILOT_LEGAL_ENTITY_TAX_ID: '12.345.678/0001-90',
      COPILOT_LEGAL_ENTITY_ADDRESS: 'Rua Exemplo, 100, Centro, São Paulo/SP, CEP 01000-000',
      COPILOT_LEGAL_CONTACT_EMAIL: 'juridico@example.com',
      COPILOT_LEGAL_SUPPORT_CONTACT: 'WhatsApp (11) 99999-9999',
    });

    expect(result.ready).toBe(true);
    expect(result.missingFields).toEqual([]);
    expect(result.merchant?.legalName).toBe('Empresa Exemplo Ltda.');
    expect(result.merchant?.taxId).toBe('12.345.678/0001-90');
    expect(CURRENT_CONTRACT_VERSION).toBe('2026-12-10-v1');
  });

  it('rejects an invalid registration number and contact email', () => {
    const result = getMerchantDisclosure({
      COPILOT_LEGAL_ENTITY_NAME: 'Empresa Exemplo Ltda.',
      COPILOT_LEGAL_ENTITY_TAX_ID: '123',
      COPILOT_LEGAL_ENTITY_ADDRESS: 'Rua Exemplo, 100, Centro, São Paulo/SP, CEP 01000-000',
      COPILOT_LEGAL_CONTACT_EMAIL: 'email-invalido',
      COPILOT_LEGAL_SUPPORT_CONTACT: 'Telefone 12345',
    });

    expect(result.ready).toBe(false);
    expect(result.merchant).toBeNull();
    expect(result.missingFields).toContain('CPF ou CNPJ válido do fornecedor');
    expect(result.missingFields).toContain('e-mail oficial de contato');
  });
});
