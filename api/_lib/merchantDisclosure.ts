export const CURRENT_CONTRACT_VERSION = '2026-12-10-v1';

export interface PublicMerchantDisclosure {
  legalName: string;
  taxId: string;
  address: string;
  contactEmail: string;
  supportContact: string;
}

export interface MerchantDisclosureResult {
  ready: boolean;
  merchant: PublicMerchantDisclosure | null;
  missingFields: string[];
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Public legal identity shown before an online subscription is created.
 * Values come from verified environment configuration; never invent supplier
 * details or treat a partial identity as ready for consumer contracting.
 */
export function getMerchantDisclosure(
  env: Record<string, string | undefined> = process.env,
): MerchantDisclosureResult {
  const legalName = clean(env.COPILOT_LEGAL_ENTITY_NAME);
  const taxId = clean(env.COPILOT_LEGAL_ENTITY_TAX_ID);
  const address = clean(env.COPILOT_LEGAL_ENTITY_ADDRESS);
  const contactEmail = clean(env.COPILOT_LEGAL_CONTACT_EMAIL);
  const supportContact = clean(env.COPILOT_LEGAL_SUPPORT_CONTACT);

  const taxDigits = taxId.replace(/\D/g, '');
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail);
  const missingFields = [
    ...(legalName.length >= 3 ? [] : ['razão social ou nome civil do fornecedor']),
    ...([11, 14].includes(taxDigits.length) ? [] : ['CPF ou CNPJ válido do fornecedor']),
    ...(address.length >= 10 ? [] : ['endereço completo do fornecedor']),
    ...(validEmail ? [] : ['e-mail oficial de contato']),
    ...(supportContact.length >= 5 ? [] : ['canal oficial de atendimento']),
  ];

  const ready = missingFields.length === 0;
  return {
    ready,
    merchant: ready
      ? { legalName, taxId, address, contactEmail, supportContact }
      : null,
    missingFields,
  };
}
