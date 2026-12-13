# ADR-0006 — Redis-backed rate limiting at 10 requests per minute

**Status:** Accepted · **Date:** 2026-12-13 · **Deciders:** Architect, DevOps, Security · **Open item:** O-11 (scope)

---

## 🎯 Context

The product limit is **10 requests per minute** for AI endpoints (`R-80`). Enforcement must be
server-side (client checks are advisory), shared across restarts, observable, and cheap. The
Compose stack already includes Redis if it is needed for locks; the decision is whether limits
live there, in MongoDB, in memory, or at the proxy.

## 🔍 Options

| Option | Durability | Accuracy under concurrency | Complexity |
| --- | --- | --- | --- |
| **A. In-memory counter** | Lost on restart; wrong with >1 replica | Per-process only | Lowest |
| **B. MongoDB counter** | Durable | Needs atomic upsert with `$inc`; slower | Medium |
| **C. Redis token bucket (Lua)** | Shared, survives app restarts | Atomic, sub-millisecond | Medium |
| **D. Proxy plugin (Caddy rate limit)** | Shared per proxy | Per-IP only; no user identity | Low |

## ✅ Decision

Option **C**, implemented as a small Lua script for atomicity:

- Key: `rl:ai:{userId}` with a 60 s window; bucket capacity 10, refill `10/60` per second.
- Applied **before** any model call, in the request pipeline (see
  [`lld.md`](../../02-architecture/lld.md)), returning `429` with `RateLimit-*` and
  `Retry-After` headers.
- A separate durable **daily** cap (`R-81`, default 30 runs) is stored on the user's
  `UsageDaily` record in MongoDB, because a Redis flush must not reset a day's allowance.
- Health probe failures: AI endpoints **fail closed** (`503 LIMIT_UNAVAILABLE` with a generic
  message) rather than allowing unbounded spend; read-only endpoints continue.
- Caddy keeps a coarse per-IP limit on auth routes to blunt credential stuffing (5/min).

## ⚠️ Consequences

- One extra dependency for a hard requirement; Redis is already part of Compose and is used for
  run locks too.
- Accuracy is per-user and atomic; the same limit applies to chat and run creation unless O-11
  narrows it.
- Redis downtime degrades AI features but not browsing, downloads, or auth.
- Rejected options: in-memory (wrong under replicas, resets on deploy) and per-IP proxy limits
  (cannot express a per-user product limit).

## 📍 Follow-ups

- Test the limiter with a fake clock: 10 allowed, 11th rejected, refill after window.
- Emit a metric `rate_limit_rejections_total{route}` and alert if rejections exceed 5% of
  legitimate traffic for 15 minutes.
- Revisit the day cap once usage data from the free MVP exists.
