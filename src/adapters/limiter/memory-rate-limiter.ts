import { consume, toResult, type BucketState } from "@/adapters/limiter/bucket";
import type { RateLimitOptions, RateLimitResult, RateLimiter } from "@/ports/rate-limiter";

/**
 * In-process token bucket.
 *
 * Intended for unit tests and single-process local development. It is NOT safe across
 * replicas and loses state on restart, which is why production uses the Redis adapter
 * (ADR-0006). Keys are prefixed so a shared store cannot collide with Redis keys.
 */
export class MemoryRateLimiter implements RateLimiter {
  readonly #buckets = new Map<string, BucketState>();
  readonly #now: () => number;

  constructor(options?: { now?: () => number }) {
    this.#now = options?.now ?? (() => Date.now());
  }

  consume(key: string, options?: RateLimitOptions): Promise<RateLimitResult> {
    const limit = options?.limit ?? 10;
    const windowSeconds = options?.windowSeconds ?? 60;
    const nowMs = this.#now();
    const { state, allowed } = consume(this.#buckets.get(key), limit, windowSeconds, nowMs);
    this.#buckets.set(key, state);
    return Promise.resolve(toResult(state, allowed, limit, windowSeconds));
  }

  reset(key: string): Promise<void> {
    this.#buckets.delete(key);
    return Promise.resolve();
  }

  health(): Promise<{ ok: boolean }> {
    return Promise.resolve({ ok: true });
  }
}
