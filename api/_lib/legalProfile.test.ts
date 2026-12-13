import { describe, expect, it } from 'vitest';
import { getLegalSupplierProfile } from './legalProfile';

describe('legal supplier profile', () => {
  it('blocks checkout when supplier identity or contact channels are missing', () => {
    const result = getLegalSupplierProfile({});
    expect(result.ready).toBe(false);
    expect(result.profile).toBeNull();
    expect(result.missing).toHaveLength(5);
  });

  it('accepts only complete and valid supplier details', () => {
    const result = getLegalSupplierProfile({
      COPILOT_LEGAL_ENTITY_NAME: 'Operador de Teste',
      COPILOT_LEGAL_ENTITY_TAX_ID: '529.982.247-25',
      COPILOT_LEGAL_ENTITY_ADDRESS: 'Rua de Teste, 100, Centro, Valparaíso-SP, CEP 16880-000',
      COPILOT_LEGAL_CONTACT_EMAIL: 'legal@example.com',
      COPILOT_LEGAL_SUPPORT_CONTACT: 'suporte@example.com',
    });
    expect(result.ready).toBe(true);
    expect(result.profile?.name).toBe('Operador de Teste');
  });
});
