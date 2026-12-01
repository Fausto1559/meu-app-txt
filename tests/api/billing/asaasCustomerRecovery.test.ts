import { describe, expect, it } from 'vitest';
import { resolveAsaasCustomerRecovery } from '../../../api/_lib/asaasCustomerRecovery.js';

const cpf = '52998224725';
const email = 'conta@example.com';
const reference = 'user-123';

describe('resolveAsaasCustomerRecovery', () => {
  it('recovers only an exact document and email match when externalReference is absent', () => {
    expect(resolveAsaasCustomerRecovery([{ id: 'cus-1', cpfCnpj: '529.982.247-25', email }], cpf, email, reference))
      .toEqual({ status: 'matched', customerId: 'cus-1' });
  });
  it('does not match email alone', () => {
    expect(resolveAsaasCustomerRecovery([{ id: 'cus-1', cpfCnpj: '11122233344', email }], cpf, email, reference))
      .toEqual({ status: 'not_found' });
  });
  it('rejects a missing or different email for a matching document', () => {
    expect(resolveAsaasCustomerRecovery([{ id: 'cus-1', cpfCnpj: cpf }], cpf, email, reference))
      .toEqual({ status: 'conflict' });
    expect(resolveAsaasCustomerRecovery([{ id: 'cus-1', cpfCnpj: cpf, email: 'other@example.com' }], cpf, email, reference))
      .toEqual({ status: 'conflict' });
  });
  it('rejects a matching document already referenced by another account', () => {
    expect(resolveAsaasCustomerRecovery([{ id: 'cus-1', cpfCnpj: cpf, email, externalReference: 'other-user' }], cpf, email, reference))
      .toEqual({ status: 'conflict' });
  });
  it('rejects multiple exact identity candidates', () => {
    expect(resolveAsaasCustomerRecovery([
      { id: 'cus-1', cpfCnpj: cpf, email },
      { id: 'cus-2', cpfCnpj: cpf, email },
    ], cpf, email, reference)).toEqual({ status: 'conflict' });
  });
  it('rejects a matching external reference with a different document', () => {
    expect(resolveAsaasCustomerRecovery([{ id: 'cus-1', cpfCnpj: '11122233344', email, externalReference: reference }], cpf, email, reference))
      .toEqual({ status: 'conflict' });
  });
});
