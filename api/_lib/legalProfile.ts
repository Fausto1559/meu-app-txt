import { isValidCpfCnpj } from './asaas.js';
import type { LegalSupplierProfile } from '../../src/legal/contract.js';

function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !/[\r\n]/.test(value);
}

export function getLegalSupplierProfile(env: Record<string, string | undefined> = process.env): {
  ready: boolean; profile: LegalSupplierProfile | null; missing: string[];
} {
  const name = env.LEGAL_SUPPLIER_NAME?.trim() || '';
  const document = env.LEGAL_SUPPLIER_DOCUMENT?.trim() || '';
  const address = env.LEGAL_SUPPLIER_ADDRESS?.trim() || '';
  const contactEmail = env.LEGAL_CONTACT_EMAIL?.trim() || '';
  const supportEmail = env.LEGAL_SUPPORT_EMAIL?.trim() || '';
  const missing: string[] = [];
  if (name.length < 3) missing.push('LEGAL_SUPPLIER_NAME');
  if (!isValidCpfCnpj(document)) missing.push('LEGAL_SUPPLIER_DOCUMENT');
  if (address.length < 12) missing.push('LEGAL_SUPPLIER_ADDRESS');
  if (!validEmail(contactEmail)) missing.push('LEGAL_CONTACT_EMAIL');
  if (!validEmail(supportEmail)) missing.push('LEGAL_SUPPORT_EMAIL');
  const ready = missing.length === 0;
  return { ready, missing, profile: ready ? { name, document, address, contactEmail, supportEmail } : null };
}
