import Redis from "ioredis";

import type { RateLimitOptions, RateLimitResult, RateLimiter } from "@/ports/rate-limiter";

/**
 * Atomic token bucket in Redis (ADR-0006).
 *
 * The whole read-refill-consume-write cycle runs inside one Lua script so concurrent
 * requests cannot both spend the same token. Returns
 * { allowed, capacity, tokensFloor, resetSeconds, retryAfterSeconds }.
 */
const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local windowSeconds = tonumber(ARGV[2])
local nowMs = tonumber(ARGV[3])

local rate = limit / (windowSeconds * 1000)

local state = redis.call("HMGET", key, "tokens", "ts")
local tokens = tonumber(state[1])
local ts = tonumber(state[2])

if tokens == nil or ts == nil then
  tokens = limit
  ts = nowMs
end

local elapsed = nowMs - ts
if elapsed < 0 then elapsed = 0 end
tokens = math.min(limit, tokens + elapsed * rate)
ts = nowMs

local allowed = 0
-- Epsilon: refilling linearly must not deny at exactly one token due to float noise.
if tokens >= 1 - 0.000001 then
  tokens = tokens - 1
  allowed = 1
end

redis.call("HSET", key, "tokens", tokens, "ts", ts)
redis.call("PEXPIRE", key, math.ceil(windowSeconds * 1000 * 2))

local resetSeconds = math.ceil(((limit - tokens) / limit) * windowSeconds)
local retryAfterSeconds = 0
if allowed == 0 then
  retryAfterSeconds = math.ceil(((1 - tokens) / limit) * windowSeconds)
end

return { allowed, limit, math.floor(tokens), resetSeconds, retryAfterSeconds }
`;

type RawResult = [number, number, number, number, number];

export class RedisRateLimiter implements RateLimiter {
  readonly #redis: Redis;

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  async consume(key: string, options?: RateLimitOptions): Promise<RateLimitResult> {
    const limit = options?.limit ?? 10;
    const windowSeconds = options?.windowSeconds ?? 60;
    const raw = (await this.#redis.eval(
      TOKEN_BUCKET_LUA,
      1,
      `rl:${key}`,
      limit,
      windowSeconds,
      Date.now(),
    )) as RawResult;

    const [allowed, capacity, remaining, resetSeconds, retryAfterSeconds] = raw;
    return {
      allowed: allowed === 1,
      limit: capacity,
      remaining,
      resetSeconds,
      retryAfterSeconds,
    };
  }

  async reset(key: string): Promise<void> {
    await this.#redis.del(`rl:${key}`);
  }

  async health(): Promise<{ ok: boolean }> {
    try {
      const reply = await this.#redis.ping();
      return { ok: reply === "PONG" };
    } catch {
      return { ok: false };
    }
  }
}

/** Client options tuned for a limiter: fail fast, no offline queue, bounded retries. */
export function createRedisClient(url: string): Redis {
  return new Redis(url, {
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    connectTimeout: 2_000,
    lazyConnect: false,
  });
}
