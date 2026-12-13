# Architecture decision records

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Solution Architect (agent)_

---

ADRs record **why** a structural decision was made, the options considered, and what it costs
to change later. A decision is implemented only after its status is `Accepted`. Proposals stay
`Proposed` until the human owner signs off (see [open decisions](../../00-vision/open-decisions.md)).

## 📋 Index

| ADR | Title | Status | Open decision |
| --- | --- | --- | --- |
| [0001](0001-agile-sdlc-delivery.md) | Agile SDLC with two-week sprints | Accepted | — |
| [0002](0002-nextjs-monolith.md) | Single Next.js application on one VPS | Accepted | — |
| [0003](0003-docx-fidelity-strategy.md) | DOCX in-place editing with structural fallback | Accepted | O-1 |
| [0004](0004-pdf-fidelity-strategy.md) | PDF round-trip via DOCX conversion with disclosed limits | Accepted | O-2 |
| [0005](0005-langgraph-streaming.md) | LangGraph orchestration with SSE streaming | Accepted | — |
| [0006](0006-redis-rate-limiting.md) | Redis-backed rate limiting at 10 requests/minute | Accepted | O-11 |
| [0007](0007-better-auth-email-password.md) | better-auth with email/password only | Accepted | O-4 |
| [0008](0008-artifact-storage.md) | Artifacts behind a `BlobStore` port on a local volume | Proposed | O-6 |
| [0009](0009-latex-compilation.md) | LaTeX source output first, optional TeX sidecar | Accepted | O-3 |
| [0010](0010-prisma8-mongodb.md) | MongoDB persistence on Prisma 8 (release candidate) | Accepted | O-12 |
| [0011](0011-llm-gateway.md) | OpenAI-compatible LLM gateway with deterministic fake | Accepted | O-5 |

## ✍️ Writing a new ADR

1. Copy the structure: context → options (≥ 2) → decision → consequences → follow-ups.
2. Number sequentially; never renumber.
3. Set status `Proposed` and link the open-decision row if one exists.
4. On approval, set `Accepted` with the date and update the index.
5. Superseding an ADR creates a new one with `Supersedes: NNNN`; the old one becomes `Superseded`.

Status vocabulary: `Proposed`, `Accepted`, `Superseded`, `Deprecated`, `Rejected`.
