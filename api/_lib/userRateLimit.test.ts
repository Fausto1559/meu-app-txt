import { describe, expect, it, vi } from 'vitest';
import {
  enforceUserApiRateLimit,
  UserRateLimitExceededError,
  UserRateLimitUnavailableError,
} from './userRateLimit';

describe('per-user API rate limiter', () => {
  it('calls the atomic database function with the verified user UUID', async () => {
    const rpc = vi.fn(async () => ({ data: true, error: null }));
    await expect(enforceUserApiRateLimit({ rpc }, 'user-uuid-1', 120_000)).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('consume_user_api_rate_limit', { p_user_id: 'user-uuid-1' });
  });

  it('rejects the 101st request and returns the remaining window duration', async () => {
    const rpc = vi.fn(async () => ({ data: false, error: null }));
    await expect(enforceUserApiRateLimit({ rpc }, 'user-uuid-2', 29_000))
      .rejects.toMatchObject({ status: 429, retryAfterSeconds: 31 });
  });

  it('fails closed when the database function returns an error', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: 'database unavailable' } }));
    await expect(enforceUserApiRateLimit({ rpc }, 'user-uuid-3'))
      .rejects.toBeInstanceOf(UserRateLimitUnavailableError);
  });

  it('does not accept an absent user UUID', async () => {
    const rpc = vi.fn();
    await expect(enforceUserApiRateLimit({ rpc }, '')).rejects.toBeInstanceOf(UserRateLimitUnavailableError);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('exposes a stable HTTP 429 error type', async () => {
    const rpc = vi.fn(async () => ({ data: false, error: null }));
    try {
      await enforceUserApiRateLimit({ rpc }, 'user-uuid-4', 0);
      throw new Error('expected the limiter to reject the request');
    } catch (error) {
      expect(error).toBeInstanceOf(UserRateLimitExceededError);
      expect(error).toMatchObject({ status: 429, retryAfterSeconds: 60 });
    }
  });
});
