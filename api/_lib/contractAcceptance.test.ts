import { describe, expect, it } from 'vitest';
import { isCurrentContractAcceptance, PRIVACY_VERSION, TERMS_VERSION } from './contractAcceptance';

describe('contract acceptance', () => {
  it('accepts the current versions only after explicit consent', () => {
    expect(isCurrentContractAcceptance({ acceptedContract:true, termsVersion:TERMS_VERSION, privacyVersion:PRIVACY_VERSION })).toBe(true);
  });
  it('rejects unchecked, missing and obsolete acceptance', () => {
    expect(isCurrentContractAcceptance({ acceptedContract:false, termsVersion:TERMS_VERSION, privacyVersion:PRIVACY_VERSION })).toBe(false);
    expect(isCurrentContractAcceptance({ acceptedContract:true, termsVersion:'old', privacyVersion:PRIVACY_VERSION })).toBe(false);
  });
});
