# ADR-0002 — Single Next.js application on one VPS

**Status:** Accepted · **Date:** 2026-12-13 · **Deciders:** Architect, DevOps, Product Owner

---

## 🎯 Context

The stack is fixed to Next.js, TypeScript, MongoDB + Prisma, Docker Compose, and a single VPS
(no Kubernetes). Chat streams to the browser, uploads and artifact downloads flow through the
same origin, and the team is small. The architecture must stay SOLID without turning module
boundaries into network boundaries.

## 🔍 Options

| Option | Advantage | Disadvantage |
| --- | --- | --- |
| **A. Single Next.js app** (route handlers + services) | One deployable, one auth context, same-origin streaming | Coarse scaling; discipline required to keep domain pure |
| **B. Next.js frontend + separate API** | Independent scaling and testability | Two deploys, duplicated auth/session plumbing, more ops for one VPS |
| **C. BFF + microservices** | Bounded contexts per service | Overkill; network failure modes for a two-person-year product |
| **D. Serverless** | Elastic scaling | Cold starts, ephemeral disk, awkward DOCX/TeX workloads |

## ✅ Decision

Option **A**, with an internal **ports-and-adapters** structure: `domain/` is framework-free,
`application/` orchestrates use cases, `ports/` defines interfaces, `adapters/` implements them.
Route handlers are thin. This keeps the option of extracting services later without rewriting
domain logic.

## ⚠️ Consequences

- Only the reverse proxy is exposed; app, database, and cache stay on the private Compose network.
- The web container carries parsing, rendering, and streaming; CPU-heavy parsing is bounded by
  timeouts and can move to a worker (BullMQ) without changing the API.
- Horizontal scaling requires shared sessions (cookies are stateless), Redis limits (already
  shared), and shared artifact storage (see [ADR-0008](0008-artifact-storage.md)).
- Code review must enforce the import rules; otherwise the monolith erodes into a tangle.

## 📍 Follow-ups

- Add an ESLint boundary rule set in sprint 1 (part of US-10).
- Revisit extraction only when sustained CPU or memory on the VPS exceeds 70% at p95.
