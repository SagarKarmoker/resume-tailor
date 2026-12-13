import type { RateLimitResult } from "@/ports/rate-limiter";

/**
 * Token-bucket arithmetic shared by every limiter adapter, so a memory driver behaves
 * exactly like the Redis driver (only atomicity differs).
 *
 * Capacity is `limit`, and the bucket refills linearly so it becomes full again after
 * `windowSeconds`. That means a sustained client settles at `limit / windowSeconds`
 * requests per second, which is the product rule in R-80.
 */
export interface BucketState {
  /** Fractional tokens left in the bucket. */
  tokens: number;
  /** Epoch milliseconds of the last update. */
  updatedAtMs: number;
}

export function freshBucket(limit: number, nowMs: number): BucketState {
  return { tokens: limit, updatedAtMs: nowMs };
}

export function refillPerMs(limit: number, windowSeconds: number): number {
  return limit / (windowSeconds * 1000);
}

export function refill(
  state: BucketState,
  limit: number,
  windowSeconds: number,
  nowMs: number,
): BucketState {
  const elapsed = Math.max(0, nowMs - state.updatedAtMs);
  const tokens = Math.min(limit, state.tokens + elapsed * refillPerMs(limit, windowSeconds));
  return { tokens, updatedAtMs: nowMs };
}

export function toResult(
  state: BucketState,
  allowed: boolean,
  limit: number,
  windowSeconds: number,
): RateLimitResult {
  const deficit = Math.max(0, limit - state.tokens);
  return {
    allowed,
    limit,
    remaining: Math.floor(state.tokens),
    resetSeconds: Math.ceil((deficit / limit) * windowSeconds),
    retryAfterSeconds: allowed ? 0 : Math.ceil(((1 - state.tokens) / limit) * windowSeconds),
  };
}

/** Float noise guard: refilling 10 tokens over 60 s must not deny at exactly one token. */
export const TOKEN_EPSILON = 1e-6;

/** One request against the bucket. Returns the new state and whether it was allowed. */
export function consume(
  state: BucketState | undefined,
  limit: number,
  windowSeconds: number,
  nowMs: number,
): { state: BucketState; allowed: boolean } {
  const current =
    state === undefined ? freshBucket(limit, nowMs) : refill(state, limit, windowSeconds, nowMs);

  if (current.tokens >= 1 - TOKEN_EPSILON) {
    const next = {
      tokens: Math.max(0, current.tokens - 1),
      updatedAtMs: current.updatedAtMs,
    };
    return { state: next, allowed: true };
  }

  return { state: current, allowed: false };
}
