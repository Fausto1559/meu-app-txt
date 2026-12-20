import { PRIVACY_VERSION, TERMS_VERSION } from '../../src/legal/contract.js';

export interface InitialLegalAcceptance {
  acceptedAt: string;
  termsVersion: string;
  privacyVersion: string;
}

export class InitialLegalAcceptanceStoreError extends Error {
  constructor() {
    super('Não foi possível verificar o aceite dos documentos legais.');
    this.name = 'InitialLegalAcceptanceStoreError';
  }
}

/** Returns only the acceptance for the exact document versions currently in force. */
export async function getCurrentInitialLegalAcceptance(
  supabase: any,
  userId: string,
): Promise<InitialLegalAcceptance | null> {
  const { data, error } = await supabase
    .from('initial_legal_acceptances')
    .select('accepted_at, terms_version, privacy_version')
    .eq('user_id', userId)
    .eq('terms_version', TERMS_VERSION)
    .eq('privacy_version', PRIVACY_VERSION)
    .maybeSingle();

  if (error) {
    console.error('Falha ao consultar aceite legal inicial:', error.message);
    throw new InitialLegalAcceptanceStoreError();
  }

  if (
    !data ||
    typeof data.accepted_at !== 'string' ||
    data.terms_version !== TERMS_VERSION ||
    data.privacy_version !== PRIVACY_VERSION
  ) return null;

  return {
    acceptedAt: data.accepted_at,
    termsVersion: data.terms_version,
    privacyVersion: data.privacy_version,
  };
}

export { TERMS_VERSION, PRIVACY_VERSION };
