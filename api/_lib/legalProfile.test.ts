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
      LEGAL_SUPPLIER_NAME: 'Operador de Teste',
      LEGAL_SUPPLIER_DOCUMENT: '529.982.247-25',
      LEGAL_SUPPLIER_ADDRESS: 'Rua de Teste, 100, Centro, Valparaíso-SP, CEP 16880-000',
      LEGAL_CONTACT_EMAIL: 'legal@example.com',
      LEGAL_SUPPORT_EMAIL: 'suporte@example.com',
    });
    expect(result.ready).toBe(true);
    expect(result.profile?.name).toBe('Operador de Teste');
  });
});
