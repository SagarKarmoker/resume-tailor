import { MemoryRateLimiter } from "@/adapters/limiter/memory-rate-limiter";
import { createRedisClient, RedisRateLimiter } from "@/adapters/limiter/redis-rate-limiter";
import { serverEnv } from "@/lib/env";
import type { RateLimiter } from "@/ports/rate-limiter";

let limiter: RateLimiter | undefined;

/**
 * Resolve the limiter once per process.
 *
 * `RATE_LIMIT_DRIVER=memory` exists for local development and tests only; production uses
 * Redis so limits survive restarts and are shared by every process.
 */
export function getRateLimiter(): RateLimiter {
  if (limiter) return limiter;

  const env = serverEnv();
  limiter =
    env.RATE_LIMIT_DRIVER === "memory"
      ? new MemoryRateLimiter()
      : new RedisRateLimiter(createRedisClient(env.REDIS_URL));

  return limiter;
}

/** Test helper: drop the memoised instance. */
export function resetRateLimiter(): void {
  limiter = undefined;
}
