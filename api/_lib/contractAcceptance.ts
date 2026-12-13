import { PRIVACY_VERSION, TERMS_VERSION } from '../../src/legal/contract.js';
export { PRIVACY_VERSION, TERMS_VERSION };

export function isCurrentContractAcceptance(input: Record<string, unknown>): boolean {
  return input.acceptedContract === true
    && input.termsVersion === TERMS_VERSION
    && input.privacyVersion === PRIVACY_VERSION;
}
