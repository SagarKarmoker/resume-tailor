# ADR-0005 — LangGraph orchestration with SSE streaming

**Status:** Accepted · **Date:** 2026-12-13 · **Deciders:** AI Engineer, Architect

---

## 🎯 Context

A tailoring run is a multi-step, partially retryable pipeline with deterministic validation
stages (claim checks, fidelity checks) interleaved with model calls. Users need progress
feedback while a run takes tens of seconds, and a container restart must not silently double
model spend. The user selected LangGraph as the orchestration framework.

## 🔍 Options

| Option | Advantage | Disadvantage |
| --- | --- | --- |
| **A. LangGraph with MongoDB checkpointer** | Explicit graph, conditional edges, resumable state, streaming hooks, provider-neutral adapters | Framework concepts to learn; state schema versioning needed |
| **B. Hand-rolled async orchestration** | No dependency, full control | Retry/resume/streaming plumbing rebuilt; easy to get wrong |
| **C. Durable workflow engine (Temporal/Inngest)** | Strong durability | Extra infrastructure on one VPS; operational burden |
| **D. Background queue + polling** | Simple HTTP semantics | Worse UX (no token streaming), more endpoints |

## ✅ Decision

Option **A**:

- Two graphs: tailoring ([`ai-pipeline.md`](../../02-architecture/ai-pipeline.md)) and chat.
- Model access only through the `LlmGateway` port; LangGraph nodes never import a provider SDK.
- Deterministic stages (`validate_claims`, `render`, `validate_fidelity`) are plain functions,
  not model calls, and are unit-tested without any network access.
- Checkpoints persist to MongoDB and are deleted at terminal status.
- Streaming: nodes emit progress through a callback bridged to the route handler's
  `ReadableStream`; chat tokens stream directly. Transport is SSE, not WebSocket.
- Cancellation propagates as an `AbortSignal` to the provider and marks the run `CANCELLED`.

## ⚠️ Consequences

- Graph state is a versioned contract: changing a node's state shape bumps `promptVersion` and
  requires a checkpoint cleanup note.
- The pipeline can resume after a crash, but a resumed run must not re-emit a `done` event for
  work already persisted — the store step is idempotent by `versionId`.
- Model providers stay replaceable (O-5), and adapter tests use recorded fixtures, so CI never
  calls a live model.
- LangGraph adds a dependency that must be upgraded with the same care as Next.js; pinned
  versions and a smoke test on the fixture corpus each release.

## 📍 Follow-ups

- Add a graph snapshot test (topology + node names) so accidental rewiring fails CI.
- Document checkpoint cleanup in the runbook; abandoned checkpoints expire after 24 h.
- Revisit a durable workflow engine only if runs must survive multi-minute host failures.
