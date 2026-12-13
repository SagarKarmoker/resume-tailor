# Roadmap and sprint plan

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

**Forecast, not a promise.** Six two-week sprints, starting the first Monday after approval.
The start date and sprint count are placeholders until **O-7** is answered.

## 🎯 Milestones

| Milestone | Meaning | Target |
| --- | --- | --- |
| M0 — Skeleton | Repo, CI, Compose, auth, deploy to VPS | End of sprint 1 |
| M1 — Walk the path | Upload → paste JD → untailored download in original format | End of sprint 2 |
| M2 — Tailored DOCX | End-to-end tailoring with fidelity check on DOCX | End of sprint 3 |
| M3 — All formats | LaTeX and PDF paths with disclosed fidelity | End of sprint 4 |
| M4 — Conversation | Streaming chat grounded in resume + JD | End of sprint 5 |
| M5 — MVP release | Limits, security, observability, load and a11y gates passed | End of sprint 6 |

```mermaid
gantt
    accTitle: MVP Roadmap
    accDescr: Six two-week sprints from foundations through format support and chat to release hardening, with a milestone at the end of each sprint.

    title 🗺️ Resume Modifier MVP — proposed plan
    dateFormat YYYY-MM-DD
    axisFormat %b %d

    section 🏁 Foundations
        Sprint 1 — skeleton and CI/CD      :s1, 2027-01-04, 14d
        🏁 M0 deployed skeleton                :milestone, m0, after s1, 0d

    section 📥 Ingest
        Sprint 2 — DOCX ingest and deploy      :s2, after s1, 14d
        🏁 M1 walk the path                    :milestone, m1, after s2, 0d

    section 🧠 Tailoring
        Sprint 3 — analysis + DOCX tailoring   :s3, after s2, 14d
        🏁 M2 tailored DOCX                    :milestone, m2, after s3, 0d
        Sprint 4 — LaTeX and PDF support       :s4, after s3, 14d
        🏁 M3 all formats                      :milestone, m3, after s4, 0d

    section 💬 Chat
        Sprint 5 — streaming chat and usage    :s5, after s4, 14d
        🏁 M4 conversation                     :milestone, m4, after s5, 0d

    section 🚀 Release
        Sprint 6 — hardening and release       :crit, s6, after s5, 14d
        🏁 M5 MVP release                      :milestone, m5, after s6, 0d
```

## 📅 Sprint contents

> 📌 **Live status (2026-12-13):** sprint 1 is partially delivered and sprint 2–4 parser work has
> been pulled forward, because it is ORM-free and removes the two highest risks (RK-01 DOCX
> fidelity, RK-04 model fabrication) before the data layer exists.
>
> Done: app scaffold and boundary lint (US-10), Compose stack (US-11), CI gates (US-12), UI shell
> (US-14), rate limiter (US-70), structured logging, error envelope, health endpoint, document
> model, DOCX/PDF/LaTeX parsers (US-21–US-23), fidelity comparator (US-48), no-fabrication
> validator (US-44), artifact store (US-24).
>
> Persistence: **O-12 closed** — Prisma 8 RC + MongoDB ([ADR-0010](../03-process/adr/0010-prisma8-mongodb.md)).
> The contract, repositories, run lock and integration suite are in place (US-15, US-24, US-46 lock).
>
> Accounts and ingest: email + password auth with a session guard (US-01, US-02, US-04, US-05),
> and the upload path with parse-on-upload, artifact storage and the resume library (US-20, US-26).
>
> AI layer: **O-5 closed** — OpenAI-compatible gateway serving `DeepSeek-V4.1-Flash`
> ([ADR-0011](../03-process/adr/0011-llm-gateway.md)). The LangGraph tailoring graph runs
> analyze → propose → validate with a two-pass repair loop (US-42–US-44); a live smoke run
> produced a valid plan in ~4 s. The LaTeX renderer (ADR-0009) now applies accepted rewrites
> line-addressed, keeps the preamble byte-identical and passes the round-trip gate; DOCX in-place
> and PDF re-render, run persistence and streaming are next. Runs are now persisted end to end:
> `POST /api/runs` takes the lock, records the run before the model call, renders, re-parses,
> stores the version and points the resume at it; the UI reviews each accepted change and offers a
> checksum-verified download. DOCX renders in place at the XML level: a live run changed one
> bullet and left the other 16 package parts byte-identical. US-49 is delivered:
> `/resumes/:id/versions/:vid` re-parses the original and the stored version, verifies the version
> checksum, and renders a block-paired, word-level comparison that flags a changed identity block.
> SSE progress is live on the run route: one event per stage, a heartbeat, and a single
> terminal event, with the synchronous JSON path kept for callers that do not stream.
>
> PDF output is now shipped (ADR-0004 Option A): a pdf-lib text re-render of the parsed blocks
> behind a PDF-specific round-trip comparator (`comparePdfFidelity`), with the fidelity limits
> disclosed in the UI. Sprint 5 chat MVP is also in: threads/messages persisted via the existing
> contract models, context grounded in the resume + latest completed run's job description,
> pre-model injection screening, rate-limited JSON + SSE (`delta` → `done`), and a chat panel on
> the resume page — advise-only (apply-to-version still blocked by O-10). All three formats now
> round-trip; remaining work is Sprint 6 hardening (usage caps/cost guard, account deletion,
> observability, load/security gates) plus the other open decisions (O-4, O-6, O-8, O-9, O-11).
>
> Usage accounting and observability are now in: `UsageDaily` counters recorded on runs, chat
> and uploads with daily run/upload caps, a monthly budget guard (prices via
> `LLM_INPUT_USD_PER_1K`/`LLM_OUTPUT_USD_PER_1K`; ≥80% warns, 100% pauses AI routes) surfaced in
> a usage panel and `GET /api/me/usage`; a sessions page (list/revoke); Prometheus metrics at
> `/api/metrics` (token-gated), CSP + production HSTS, compose healthchecks and a documented
> backup script. Failed runs still record nothing (their upstream token spend is not counted).
> Still open: account deletion/purge (O-9), email transport (O-4), storage (O-6), JD upload
> (O-8), rate-limit scope confirmation (O-11), load/accessibility gates and the restore drill.
>
> Final hardening batch: chat replies now stream token-by-token (gateway `stream()` port,
> OpenAI-compatible SSE parsing, retry only before first delta); regenerate-with-instructions is
> wired end to end (framed as preferences — the claims validator still decides); chat
> apply-to-version exists behind `FEATURE_CHAT_APPLY` (default off pending O-10 sign-off);
> account deletion ships (`DELETE /api/me`, `RETENTION_DAYS` defaults to immediate purge) and
> verification/reset mail is wired through a log transport (production provider remains O-4);
> Playwright journeys cover auth, tailoring and chat offline via the scripted fake provider;
> a load-smoke script and restore script are in `scripts/` (drill execution against Compose
> services still TODO). The fake provider now scripts the tailoring graph per-role so
> `LLM_PROVIDER=fake` runs the full pipeline offline.
>
> Completeness batch: JD library with file upload (O-8 approved in), coverage/gap analysis
> persisted on runs and shown in the UI, run guards (idempotency replay, per-run token cap,
> parser timeout), SMTP mailer adapter (`SMTP_URL` env; sender provisioning remains O-4 ops),
> inline version preview, and chat-apply enabled by default (O-10 approved). The workspace UI
> was redesigned around an editor's-desk design system (tokens, sidebar shell, serif document
> titles) and screenshot-verified at desktop and mobile widths. Remaining: owner decisions
> O-4 (sender domain), O-6 (storage move), O-11 (limit scope) and deployment (VPS/CD secrets,
> first Compose backup drill, `db:update --advance-ref` consent for the dev database).
>
> Still blocked by open decisions: renderers (O-1/O-2/O-3), email verification and reset (O-4),
> retention purge (O-9), chat-applied versions (O-10).

### Sprint 1 — Skeleton and identity

**Goal:** a deployed, authenticated application with a green pipeline.

| Work | Stories |
| --- | --- |
| Scaffold, lint, typecheck, unit test, boundary rules | US-10 |
| Compose stack: web, Mongo replica set, Redis, Caddy | US-11 |
| CI pipeline with required checks | US-12 |
| App shell, navigation, empty states, design tokens | US-14 |
| Prisma schema, indexes, seed, `db push` flow | US-15 |
| Sign-up, sign-in/out, reset, auth tests | US-01, US-02, US-03 |
| Rate limiter foundation (Redis + Lua, headers) | US-70 |

**Exit:** sign-up and sign-in work on the VPS; `/api/health` green; deploy runs from `main`.
**Decisions needed:** O-4 (email transport), O-11 (limit scope).

### Sprint 2 — Ingest and deploy path

**Goal:** a user can upload a DOCX and download the original; JD can be saved.

| Work | Stories |
| --- | --- |
| Upload UI with drag/drop and format detection | US-20 |
| DOCX parser with style anchors + warnings | US-21, US-24, US-25 |
| JD paste, validation, persistence | US-30 |
| CD with health check, smoke, rollback | US-13 |
| DOCX fidelity spike (ADR-0003) | — |

**Exit:** M1 demo on production; parse success ≥ 98% on the DOCX fixture set.
**Decisions needed:** O-1 (DOCX strategy), O-6 (storage).

### Sprint 3 — Analysis and DOCX tailoring

**Goal:** the first genuinely tailored output, in the original DOCX layout.

| Work | Stories |
| --- | --- |
| PDF and LaTeX parsers (format reach) | US-22, US-23 |
| Resume library and management | US-26 |
| JD requirement extraction | US-31 |
| Coverage matrix and gap ranking | US-40, US-41 |
| Tailoring graph with checkpoints | US-42 |
| Rewrite engine + no-fabrication validator | US-43, US-44 |
| DOCX renderer per ADR-0003 | US-45 |

**Exit:** 12/12 DOCX fixtures pass round-trip; zero fabrication in the evaluation sample.
**Risk:** the heaviest sprint (≈ 39 points) and it carries O-1 and O-8; if either slips, US-22/23
move to sprint 4 and PDF/LaTeX support shifts.

### Sprint 4 — Format breadth and review

**Goal:** all three formats produce validated versions; users can compare and keep them.

| Work | Stories |
| --- | --- |
| LaTeX renderer with preamble preservation | US-46 |
| PDF path per ADR-0004 | US-47 |
| Round-trip validator and fidelity report UI | US-48, US-49 |
| Version history, download, restore | US-50, US-51 |

**Exit:** M3; fidelity thresholds met per format on the golden corpus.
**Decisions needed:** O-2, O-3.

### Sprint 5 — Conversation

**Goal:** chat that knows the resume and the job description, streamed and limited.

| Work | Stories |
| --- | --- |
| Thread model, list, history UI | US-60 |
| SSE streaming endpoint with cancel | US-61 |
| Context assembly and retrieval | US-62 |
| Injection screening and scope guard | US-63 |
| Usage panel and daily caps | US-71 |
| Regenerate with instructions | US-52 |
| Session management page | US-04 |

**Exit:** M4; first token p95 ≤ 2 s; injected instructions refused in 100% of test cases.

### Sprint 6 — Hardening and release

**Goal:** the MVP meets its quality, security, and operational gates.

| Work | Stories |
| --- | --- |
| Observability: logs, metrics, traces, alerts | US-73 |
| Full E2E suite and accessibility pass | US-74, US-76 |
| Security review, headers, scans, authz matrix | US-75 |
| Load test and capacity notes | US-77 |
| Backups, restore drill, runbook | US-78 |
| Account deletion and purge job | US-05 |
| Cost guard | US-72 |
| Chat apply-to-version (if O-10 approves) | US-64 |

**Exit:** M5; all release criteria in the [test plan](../04-quality/test-strategy-and-plan.md) met.

## 🔗 Dependency chain

```mermaid
flowchart LR
    accTitle: Sprint Dependency Chain
    accDescr: Foundations enable ingest, ingest enables tailoring, tailoring enables format breadth, format breadth enables chat and release hardening.

    s1["🏁 S1 skeleton"] --> s2["📥 S2 ingest"]
    s2 --> s3["🧠 S3 tailoring"]
    s3 --> s4["📦 S4 formats"]
    s3 --> s5["💬 S5 chat"]
    s4 --> s6["🚀 S6 release"]
    s5 --> s6
    adr1["❓ O-1 DOCX"] -.-> s3
    adr2["❓ O-2 PDF"] -.-> s4
    adr3["❓ O-3 LaTeX"] -.-> s4
    adr6["❓ O-6 storage"] -.-> s2
    adr4["❓ O-4 email"] -.-> s1
```

Critical path: `S1 → S2 → S3 → S4 → S6`. A one-sprint slip in S3 moves the MVP by a sprint;
a slip in S5 does not block S6 unless chat is in the release scope.

## 📊 Capacity and buffers

| Sprint | Points | Buffer |
| --- | ---: | --- |
| 1 | 30 | 15% |
| 2 | 24 | 25% (spike included) |
| 3 | 39 | 10% — deliberately tight, flagged |
| 4 | 33 | 15% |
| 5 | 37 | 10% |
| 6 | 30 | 20% (release slack) |

Rules: a sprint never fills to 100% with new scope; the buffer absorbs the unknown. Sprint 3's
buffer is only defensible because the DOCX spike completed in sprint 2.

## 🚩 Release scope decision

Which stories ship at M5 is a PO decision at the sprint 5 review. Proposed minimum: E1–E6 plus
US-60–US-63, US-70–US-71, US-73–US-76. US-64 (chat apply) and US-72 (cost guard) can slip one
sprint without breaking the core promise.

## 📍 Cadence notes

- Sprint 1 includes a half-day architecture walkthrough of this documentation set.
- Every sprint demo runs against production, not a local environment.
- Open decisions are reviewed at the start of each sprint; an unresolved decision that blocks
  committed work triggers a re-plan in the same meeting, not a "we'll figure it out" moment.
