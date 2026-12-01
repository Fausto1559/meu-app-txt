export type AsaasCustomerIdentity = {
  id?: string;
  cpfCnpj?: string;
  email?: string;
  externalReference?: string;
};
export type AsaasCustomerRecovery =
  | { status: 'matched'; customerId: string }
  | { status: 'not_found' }
  | { status: 'conflict' };
const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
const normalizedEmail = (value: unknown) => String(value ?? '').trim().toLowerCase();

/** Never link on email alone: require exact document AND exact account email. */
export function resolveAsaasCustomerRecovery(
  candidates: AsaasCustomerIdentity[],
  expectedCpfCnpj: string,
  expectedEmail: string,
  expectedExternalReference: string,
): AsaasCustomerRecovery {
  const expectedDocument = digits(expectedCpfCnpj);
  const expectedAccountEmail = normalizedEmail(expectedEmail);
  if (!expectedDocument || !expectedAccountEmail || !expectedExternalReference) {
    return { status: 'conflict' };
  }

  const unique = new Map<string, AsaasCustomerIdentity>();
  for (const candidate of candidates) if (candidate.id) unique.set(candidate.id, candidate);
  const all = [...unique.values()];
  const matches = all.filter(candidate => digits(candidate.cpfCnpj) === expectedDocument);

  if (all.some(candidate =>
    candidate.externalReference === expectedExternalReference &&
    digits(candidate.cpfCnpj) !== expectedDocument
  )) return { status: 'conflict' };

  if (matches.length === 0) return { status: 'not_found' };

  if (matches.some(candidate =>
    normalizedEmail(candidate.email) !== expectedAccountEmail ||
    (candidate.externalReference && candidate.externalReference !== expectedExternalReference)
  )) return { status: 'conflict' };

  if (matches.length !== 1 || !matches[0].id) return { status: 'conflict' };
  return { status: 'matched', customerId: matches[0].id };
}
