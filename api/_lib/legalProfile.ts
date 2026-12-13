import { isValidCpfCnpj } from './asaas.js';
import type { LegalSupplierProfile } from '../../src/legal/contract.js';

function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !/[\r\n]/.test(value);
}

export function getLegalSupplierProfile(env: Record<string, string | undefined> = process.env): {
  ready: boolean; profile: LegalSupplierProfile | null; missing: string[];
} {
  const name = env.COPILOT_LEGAL_ENTITY_NAME?.trim() || '';
  const document = env.COPILOT_LEGAL_ENTITY_TAX_ID?.trim() || '';
  const address = env.COPILOT_LEGAL_ENTITY_ADDRESS?.trim() || '';
  const contactEmail = env.COPILOT_LEGAL_CONTACT_EMAIL?.trim() || '';
  const supportEmail = env.COPILOT_LEGAL_SUPPORT_CONTACT?.trim() || '';
  const missing: string[] = [];
  if (name.length < 3) missing.push('COPILOT_LEGAL_ENTITY_NAME');
  if (!isValidCpfCnpj(document)) missing.push('COPILOT_LEGAL_ENTITY_TAX_ID');
  if (address.length < 12) missing.push('COPILOT_LEGAL_ENTITY_ADDRESS');
  if (!validEmail(contactEmail)) missing.push('COPILOT_LEGAL_CONTACT_EMAIL');
  if (!validEmail(supportEmail)) missing.push('COPILOT_LEGAL_SUPPORT_CONTACT');
  const ready = missing.length === 0;
  return { ready, missing, profile: ready ? { name, document, address, contactEmail, supportEmail } : null };
}
