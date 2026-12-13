import { describe, expect, it } from "vitest";

import { MemoryRateLimiter } from "@/adapters/limiter/memory-rate-limiter";

/**
 * TC-LIM-01 (unit): 10 requests pass, the 11th is denied, and the bucket refills after
 * the window. Time is injected so the suite never sleeps.
 */
function clock(startMs = 1_700_000_000_000) {
  let now = startMs;
  return {
    now: () => now,
    advanceSeconds(seconds: number) {
      now += seconds * 1_000;
    },
  };
}

describe("token bucket rate limiting (R-80)", () => {
  it("allows exactly the limit inside one window and denies the next request", async () => {
    const time = clock();
    const limiter = new MemoryRateLimiter({ now: time.now });

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const result = await limiter.consume("ai:user-1", { limit: 10, windowSeconds: 60 });
      expect(result.allowed, `attempt ${attempt} should be allowed`).toBe(true);
      expect(result.remaining).toBe(10 - attempt);
    }

    const denied = await limiter.consume("ai:user-1", { limit: 10, windowSeconds: 60 });
    expect(denied.allowed).toBe(false);
    expect(denied.remaining).toBe(0);
    expect(denied.retryAfterSeconds).toBeGreaterThan(0);
    expect(denied.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it("refills linearly so a sustained client settles at one request every six seconds", async () => {
    const time = clock();
    const limiter = new MemoryRateLimiter({ now: time.now });

    for (let i = 0; i < 10; i += 1) {
      await limiter.consume("ai:user-2", { limit: 10, windowSeconds: 60 });
    }
    expect((await limiter.consume("ai:user-2", { limit: 10, windowSeconds: 60 })).allowed).toBe(
      false,
    );

    // One token per six seconds at 10 per 60s.
    time.advanceSeconds(5);
    expect((await limiter.consume("ai:user-2", { limit: 10, windowSeconds: 60 })).allowed).toBe(
      false,
    );

    time.advanceSeconds(1);
    expect((await limiter.consume("ai:user-2", { limit: 10, windowSeconds: 60 })).allowed).toBe(
      true,
    );
  });

  it("is fully refilled after one window", async () => {
    const time = clock();
    const limiter = new MemoryRateLimiter({ now: time.now });

    for (let i = 0; i < 10; i += 1) {
      await limiter.consume("ai:user-3", { limit: 10, windowSeconds: 60 });
    }
    time.advanceSeconds(60);

    const result = await limiter.consume("ai:user-3", { limit: 10, windowSeconds: 60 });
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(9);
  });

  it("keeps separate buckets per user", async () => {
    const time = clock();
    const limiter = new MemoryRateLimiter({ now: time.now });

    for (let i = 0; i < 10; i += 1) {
      await limiter.consume("ai:user-a", { limit: 10, windowSeconds: 60 });
    }

    expect((await limiter.consume("ai:user-a", { limit: 10, windowSeconds: 60 })).allowed).toBe(
      false,
    );
    expect((await limiter.consume("ai:user-b", { limit: 10, windowSeconds: 60 })).allowed).toBe(
      true,
    );
  });

  it("clears state on reset", async () => {
    const time = clock();
    const limiter = new MemoryRateLimiter({ now: time.now });

    for (let i = 0; i < 10; i += 1) {
      await limiter.consume("ai:user-4", { limit: 10, windowSeconds: 60 });
    }
    await limiter.reset("ai:user-4");

    const result = await limiter.consume("ai:user-4", { limit: 10, windowSeconds: 60 });
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(9);
  });
});
