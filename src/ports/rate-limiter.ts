/**
 * Rate limiting port (docs/03-process/adr/0006-redis-rate-limiting.md).
 *
 * Implementations: Redis token bucket (production) and in-memory (tests, local dev).
 */
export interface RateLimitOptions {
  /** Bucket capacity. Defaults to RATE_LIMIT_PER_MIN. */
  limit?: number;
  /** Refill window in seconds. Defaults to 60. */
  windowSeconds?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  /** Whole requests left in the bucket after this call. */
  remaining: number;
  /** Seconds until the bucket is full again. */
  resetSeconds: number;
  /** Seconds to wait before the next request is allowed (0 when allowed). */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(key: string, options?: RateLimitOptions): Promise<RateLimitResult>;
  reset(key: string): Promise<void>;
  /** Readiness probe for /api/health. Never throws. */
  health(): Promise<{ ok: boolean }>;
}
