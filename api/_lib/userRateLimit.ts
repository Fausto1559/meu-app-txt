export class UserRateLimitExceededError extends Error {
  readonly status = 429;

  constructor(readonly retryAfterSeconds: number) {
    super('Limite de 100 requisições por minuto atingido para esta conta. Aguarde e tente novamente.');
    this.name = 'UserRateLimitExceededError';
  }
}

export class UserRateLimitUnavailableError extends Error {
  readonly status = 503;

  constructor() {
    super('Controle de requisições temporariamente indisponível.');
    this.name = 'UserRateLimitUnavailableError';
  }
}

type RateLimitClient = {
  rpc: (
    functionName: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown | null }>;
};

/**
 * Uses a database upsert keyed by authenticated UUID. The SQL function
 * serializes concurrent requests and enforces a fixed 60-second window.
 * Fail closed when the limiter cannot be reached.
 */
export async function enforceUserApiRateLimit(
  supabase: RateLimitClient,
  userId: string,
  now = Date.now(),
): Promise<void> {
  if (!userId) throw new UserRateLimitUnavailableError();

  try {
    const { data, error } = await supabase.rpc(
      'consume_user_api_rate_limit',
      { p_user_id: userId },
    );

    if (error) throw new UserRateLimitUnavailableError();
    if (data !== true) {
      const remainder = 60_000 - (now % 60_000);
      throw new UserRateLimitExceededError(Math.max(1, Math.ceil(remainder / 1000)));
    }
  } catch (error) {
    if (
      error instanceof UserRateLimitExceededError ||
      error instanceof UserRateLimitUnavailableError
    ) {
      throw error;
    }
    throw new UserRateLimitUnavailableError();
  }
}
