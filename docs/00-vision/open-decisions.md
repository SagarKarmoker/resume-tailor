# Open decisions

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

These items are **not decided**. No agent may resolve them in code; each needs an explicit
answer from the human owner. Answers become ADRs in [`03-process/adr/`](../03-process/adr/README.md)
and the row is closed with a link.

| ID | Question | Blocks | Owner | Status |
| --- | --- | --- | --- | --- |
| O-1 | DOCX generation strategy: in-place edit vs template re-render | `R-52`, sprint 2–3 | Human owner | ✅ Decided — in-place, [ADR-0003](../03-process/adr/0003-docx-fidelity-strategy.md) |
| O-2 | PDF input → PDF output fidelity strategy | `R-53`, `R-56` | Human owner | ✅ Decided — re-render + disclosure, [ADR-0004](../03-process/adr/0004-pdf-fidelity-strategy.md) |
| O-3 | LaTeX → PDF compilation in scope? TeX Live sidecar or DOM/HTML path | `R-54`, `R-57` | Human owner | ✅ Decided — source only, [ADR-0009](../03-process/adr/0009-latex-compilation.md) |
| O-4 | Email delivery for verification/reset (provider or SMTP relay) | `R-03`, `R-04` | Human owner | ❓ Open |
| O-5 | Model provider and monthly cost ceiling | `R-41`, `NFR-14` | Human owner | ✅ Decided — OpenAI-compatible gateway, model `DeepSeek-V4.1-Flash`, [ADR-0011](../03-process/adr/0011-llm-gateway.md) |
| O-6 | File storage: local volume vs MinIO/S3-compatible | `R-15`, `NFR-08` | Human owner | ❓ Open |
| O-7 | Sprint 1 start date and sprint count | Roadmap | Human owner | ❓ Open |
| O-8 | Is JD file upload (DOCX/PDF/TXT) in MVP, or paste-only? | `R-20`, `R-21` | Human owner | ❓ Open |
| O-9 | Retention period for uploads, versions and chat after deletion | `NFR-09` | Human owner | ❓ Open |
| O-10 | Can chat edits be applied to a resume version directly? | `R-74`, sprint 5 | Human owner | ❓ Open |
| O-11 | Rate-limit granularity confirmation: 10 req/min per user across all AI endpoints? | `R-80` | Human owner | ❓ Open |
| O-12 | MongoDB + Prisma data strategy | `R-01`–`R-85` (data layer), US-01, US-15, US-20 | Human owner | ✅ Decided — option A, [ADR-0010](../03-process/adr/0010-prisma8-mongodb.md) |

## 📋 Decision details

### O-1 — DOCX generation strategy

| Option | How it works | Fidelity | Risk |
| --- | --- | --- | --- |
| **A. In-place edit** | Parse OOXML, replace text runs in place, keep styles | Highest | Complex run-splitting; table/numbering edge cases |
| **B. Structure-preserving re-render** | Rebuild paragraphs from parsed tree into the original document part set | High | Style inheritance can drift |
| **C. Template re-render** | Render into a house template | Low | Fails the core promise "same format" |

*Proposed (needs sign-off):* **A as primary, B as fallback**, with the round-trip check
(`R-56`) rejecting output that fails structure comparison. Blocks the DOCX renderer story.

### O-2 — PDF input → PDF output

A PDF carries no editable structure; "same format" cannot be guaranteed byte-for-byte.

| Option | User experience | Fidelity | Cost |
| --- | --- | --- | --- |
| **A. Text extraction + re-render** | Output looks similar, not identical | Medium | Low |
| **B. PDF→DOCX conversion, edit, export** | Layout mostly preserved, may shift | Medium-high | Medium (converter) |
| **C. PDF input is view-only; tailored output offered as DOCX** | Honest, less surprising | N/A | Low |

*Proposed (needs sign-off):* **B with explicit limits disclosed in the UI**, falling back to
**C** when the converter cannot produce a usable structure. The SRS must not promise
byte-identical PDF output.

### O-3 — LaTeX output

| Option | Output | Requirement on the platform |
| --- | --- | --- |
| **A. `.tex` only** | Edited source, user compiles | None |
| **B. `.tex` + compiled PDF** | Both, compiled server-side | TeX Live sidecar (~1–2 GB image) |
| **C. `.tex` + PDF via HTML fallback** | PDF approximates the layout | Chromium in the image |

*Proposed (needs sign-off):* **A for MVP**, **B as a separate sidecar service** if PDF is
required, because TeX Live cannot live in the web image without bloating deploys.

### O-4 — Email delivery

Email/password with verification and reset needs a sender. Options: an SMTP relay
(e.g. a transactional provider) or an API-based sender. MVP could also ship without
verification, but that weakens `R-03`. Needs: provider choice, sending domain, DKIM/SPF
records. Until decided, verification is **implemented but disabled behind a flag**.

### O-5 — Model provider and budget

LangGraph is provider-agnostic (`@langchain/openai` and `@langchain/anthropic` are both
available in the baseline). The open questions are: which provider, which model per node
(analysis vs rewriting), and the monthly ceiling that triggers the usage guard (`NFR-14`).
No provider is encoded anywhere except configuration.

### O-6 — File storage

| Option | Pros | Cons |
| --- | --- | --- |
| **Local volume** | Zero extra service, fast on one VPS | Not shareable between hosts; backup discipline required |
| **MinIO (Compose)** | S3 API, portable to any S3 | Another service to operate, more disk |
| **S3-compatible external** | Durable, off-box | Cost, egress, credential handling |

*Proposed (needs sign-off):* **local volume with checksum + daily backup to off-box storage**,
abstracted behind a `BlobStore` interface so a later move to S3 is a configuration change.

### O-7 — Timeline

Roadmap assumes 6 sprints × 2 weeks starting on the next Monday after approval. The date and
count are placeholders until confirmed.

### O-8 — JD file upload

Paste-only is simpler (`R-20`). File upload reuses the ingest parser but adds a second upload
path and more test surface. *Proposed:* paste-only for MVP, upload in the next increment.

### O-9 — Retention

Candidates: delete immediately on request, 30-day soft delete, or 90-day archive. This drives
`NFR-09`, backup retention, and the privacy statement. **Needs a number from the owner.**

### O-10 — Chat applying edits

Chat can (a) advise only, or (b) produce a new resume version on request. (b) is the more
useful product but needs a confirmation step, a diff, and the same fidelity check as a
tailoring run. *Proposed:* (b) behind an explicit "apply to new version" action in sprint 5.

### O-11 — Rate limit granularity

The stated limit is **10 requests per minute**. Interpretation used in the SRS: per
authenticated user, across all AI endpoints (tailoring start, chat completion, regeneration),
enforced server-side with `RateLimit-*` headers. Uploads and downloads are excluded.
Confirm or adjust the scope.

### O-12 — MongoDB with Prisma, discovered during sprint 1 implementation

**Verified on 2026-12-13** against the published packages:

| Fact | Evidence |
| --- | --- |
| Prisma 7.10.1 rejects `datasource.url`; configuration moves to `prisma.config.ts` | `prisma validate` error P1012 |
| Prisma 7.10.1 refuses to construct a client without a driver adapter | `PrismaClientInitializationError: A driver adapter is required` |
| No MongoDB driver adapter is published for Prisma 7 | `@prisma/adapter-mongodb` → 404; only pg, neon, mariadb, sqlite, d1, libsql adapters exist |
| MongoDB support exists only as Prisma **8 release candidate** | `@prisma/orm-mongo` / `@prisma/orm-target-mongo` at `8.0.0-rc.28`, peer `mongodb ^7` |
| Prisma 8 removes client generation in favour of `prisma contract emit`, and its config API differs | `prisma generate` → `CLI.V7_COMMAND`; `defineConfig` is not a function on the v8 CLI |

So the stated stack (MongoDB + Prisma, latest versions) has no stable combination today.

| Option | What it means | Cost | Risk |
| --- | --- | --- | --- |
| **A. Prisma 8 RC + `@prisma/orm-mongo`** | Keep MongoDB and Prisma, adopt the RC contract workflow | Rewrite schema/config per v8 docs; expect breaking changes | High: RC CLI/API churn, no stable upgrade path |
| **B. MongoDB native driver**, drop Prisma | Keep MongoDB; use `mongodb` 7 directly behind repository ports (better-auth has `@better-auth/mongo-adapter`) | Lose Prisma's typed query layer; hand-write projections and indexes | Medium: more code, but stable and fully typed via our own mappers |
| **C. Prisma 7 + PostgreSQL** | Keep Prisma on its stable line; replace MongoDB | Contradicts the stated database; needs migrations, but first-class Prisma support | Medium: changes an approved stack constraint |
| **D. Prisma 7 + SQLite for now** | Fastest local start | Not a production database for multi-user data | Low effort, low value |

**Decision (2026-12-13): option A, Prisma 8 RC.** The human owner chose to keep both the approved
ORM and the approved database rather than trade one away; the release-candidate risk is accepted
and contained by exact version pins, a committed contract, `db update` as a deploy step, and a
re-verification task at every sprint review. See [ADR-0010](../03-process/adr/0010-prisma8-mongodb.md)
for the boundaries (client ownership, transactions, validators, run locks).

_Original assessment, retained for the record:_

**Architect recommendation:** **B for the MVP**, because the repository ports
(`ResumeRepository`, `RunRepository`, `ThreadRepository`) already isolate persistence, MongoDB is
a fixed constraint, and a release candidate in the data layer would put the core promise at risk.
Option **A** is defensible only if the RC is acceptable for a production MVP and the team is willing
to re-do the data layer when v8 ships stable. Option **C** is the most conventional engineering
choice but changes an approved constraint.

**Impact once closed:** the persistence layer, `RunLock` guard and health probe are implemented
(`src/adapters/persistence/mongo`). Remaining follow-ups from ADR-0010 are tracked in that ADR;
US-01–US-03, US-15 and US-20 are unblocked.

## 📍 Closing an item

1. Human owner answers in the pull request that adds the ADR.
2. ADR status moves `Proposed → Accepted`, with the date.
3. The row above is marked ✅ Closed with a link to the ADR.
4. Requirements referencing the decision are updated in the SRS and the
   [traceability matrix](../06-traceability/traceability-matrix.md).
