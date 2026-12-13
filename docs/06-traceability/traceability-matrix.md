# Traceability matrix

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Business Analyst (agent)_

---

Every requirement must trace to a design element, at least one test, and a sprint. A row with
`—` in design or test is a gap and is a review defect.

## 📊 Coverage summary

| Requirement group | Count | Designed | Tested | Planned |
| --- | ---: | ---: | ---: | ---: |
| Auth `R-01`–`R-09` | 9 | 9 | 9 | 9 |
| Ingest `R-10`–`R-19` | 10 | 10 | 10 | 10 |
| Job description `R-20`–`R-25` | 6 | 5 | 4 | 4 (O-8 excludes R-25) |
| Analysis `R-30`–`R-34` | 5 | 5 | 4 | 5 |
| Generation `R-40`–`R-46` | 7 | 7 | 6 | 7 |
| Output `R-50`–`R-58` | 9 | 9 | 8 | 9 |
| Review/versions `R-60`–`R-64` | 5 | 5 | 4 | 5 |
| Chat `R-70`–`R-76` | 7 | 7 | 5 | 5 (R-74 pending O-10) |
| Limits `R-80`–`R-85` | 6 | 6 | 6 | 6 |
| Non-functional `NFR-01`–`NFR-18` | 18 | 18 | 12 | 18 |

Status vocabulary: **✅ Designed** means design and tests are agreed; **✅ Implemented** means the
code and its tests are merged; **🟡** states the remaining dependency explicitly; **⚠️** marks an open
decision or a known gap. Gaps are listed at the bottom and tracked as backlog items.

## 📋 Functional traceability

| Requirement | Design element | Test(s) | Story | Sprint | Status |
| --- | --- | --- | --- | --- | --- |
| R-01 sign-up | `lib/auth.ts`, `/api/auth/[...all]` | TC-AUTH-01, TC-AUTH-02 | US-01 | 1 | ✅ Implemented |
| R-02 session | better-auth session config | TC-AUTH-01 | US-02 | 1 | ✅ Implemented |
| R-03 verification | `Mailer` port, log + SMTP (nodemailer) adapters wired in `lib/auth.ts`, `SMTP_URL` env | TC-AUTH-01 (flag variant), mailer + smtp-mailer tests | US-01 | 2 | 🟡 Implemented; production sender config pending O-4 ops |
| R-04 reset | `emailAndPassword.sendResetPassword` via mailer port (log/SMTP) | TC-AUTH-03, mailer tests | US-03 | 1 | 🟡 Implemented; production sender config pending O-4 ops |
| R-05 hashing | better-auth core | TC-AUTH-01 | US-01 | 1 | ✅ Implemented |
| R-06 auth limits | better-auth built-in limits; Redis per IP+email planned | TC-LIM-01 (auth variant) | US-02 | 1 | 🟡 Per-IP implemented; per-email pending |
| R-07 isolation | `requireUser`, repository filters | TC-AUTH-05, TC-INT-02 | US-01–US-21 | 1–3 | ✅ Implemented |
| R-08 deletion | `delete-account` use case, `DELETE /api/me`, `RETENTION_DAYS` (default immediate) | TC-AUTH-06, delete-account tests | US-05 | 6 | ✅ Implemented (retention configurable; O-9 default chosen: immediate) |
| R-09 session revocation | better-auth sign-out, session collection | TC-AUTH-04 | US-04 | 5 | ✅ Implemented |
| R-10 upload | `POST /api/resumes`, `uploadResume` use case | TC-UP-01, TC-UP-02, TC-INT-06 | US-20 | 2 | ✅ Implemented |
| R-11 original bytes | `BlobStore`, checksums, `POST /api/resumes` | TC-PARSE-05, TC-VER-03 | US-24 | 2 | ✅ Implemented |
| R-12 DOCX parse | `adapters/parse/docx` | TC-PARSE-01, TC-PARSE-02 | US-21 | 2 | ✅ Implemented |
| R-13 PDF parse | `adapters/parse/pdf` | TC-PARSE-03 | US-22 | 3 | ✅ Implemented |
| R-14 LaTeX parse | `adapters/parse/latex` | TC-PARSE-04 | US-23 | 3 | ✅ Implemented |
| R-15 resume record | `Resume` model, status machine | TC-PARSE-05, TC-INT-01 | US-21 | 2 | ✅ Implemented |
| R-16 hostile files | upload rules, content-length guard, parser guards | TC-UP-01, TC-UP-04 | US-20 | 2 | ✅ Implemented |
| R-17 resume library | `GET /api/resumes`, resume list UI | TC-UP-03, TC-INT-03 | US-26 | 3 | ✅ Implemented |
| R-18 parse sandbox | `withParseTimeout` (`PARSE_TIMEOUT_MS`), upload size rules | TC-PARSE-05, parse-timeout tests | US-21 | 2 | ✅ Implemented |
| R-19 quotas | `UsageService.assertUploadAllowed`, `UsageDaily` counters | TC-UP-02 (variant), usage-service tests | US-26 | 3 | ✅ Implemented |
| R-20 JD paste | tailor form + `POST /api/job-descriptions` | TC-JD-01, job-descriptions tests | US-30 | 2 | ✅ Implemented |
| R-21 JD records | `JobDescription` contract model + repository + library UI | TC-JD-02, job-descriptions tests | US-30 | 2 | ✅ Implemented |
| R-22 JD structure | analysis node (`parseRequirements`) | TC-JD-02, graph tests | US-31 | 3 | ✅ Implemented |
| R-23 JD as data | JD framed as data in prompts, `screenChatInput` | TC-CHAT-04, chat-screening tests | US-31, US-63 | 3, 5 | ✅ Implemented |
| R-24 JD validation | Zod schemas (runs + JD API) | TC-JD-01, job-descriptions tests | US-30 | 2 | ✅ Implemented |
| R-25 JD upload | multipart `POST /api/job-descriptions` (DOCX/PDF/TEX parsed, TXT/MD decoded) | job-descriptions tests | US-30 | 2 | ✅ Implemented (owner approved O-8) |
| R-30 requirement extraction | analysis node | TC-JD-02, graph tests | US-31 | 3 | ✅ Implemented |
| R-31 coverage mapping | `domain/tailoring/coverage.analyzeCoverage` | TC-AN-01, coverage tests | US-40 | 3 | ✅ Implemented |
| R-32 gap ranking | uncovered must-haves listed first in `gaps` | TC-AN-01, coverage tests | US-41 | 3 | ✅ Implemented |
| R-33 persisted analysis | `analysis` JSON on the run record + coverage UI in result card | TC-AN-02, run-guards tests | US-40 | 3 | ✅ Implemented |
| R-34 block citations | change plan contract | TC-AN-02, change-plan-citations tests | US-40 | 3 | ✅ Implemented |
| R-40 run binding | `TailoringRun`, model + prompt version recorded | TC-GEN-06, TC-INT-07 | US-42 | 3 | ✅ Implemented |
| R-41 provider adapter | `LlmGateway`, OpenAI-compatible adapter, fake | TC-LLM-01 | US-42 | 3 | ✅ Implemented |
| R-42 no fabrication | `validateRewrites` inside the graph + repair loop | TC-GEN-01, TC-GEN-02, TC-GEN-04 | US-44 | 3 | ✅ Implemented |
| R-43 rationale | `ChangePlan` entries (schema requires rationale) | TC-AN-02 | US-43 | 3 | ✅ Implemented |
| R-44 identity locked | `locked` blocks rule | TC-GEN-03 | US-44 | 3 | ✅ Implemented |
| R-45 token budget | per-call caps, usage counters, per-run hard cap (`LLM_MAX_TOKENS_PER_RUN`) | TC-GEN-05, run-guards tests | US-43 | 3 | ✅ Implemented |
| R-46 idempotent runs | `run_locks` + `Idempotency-Key` replay from stored `resultJson` (non-unique index; same-key/different-resume race accepted) | TC-GEN-06, TC-LIM-03, TC-INT-04, run-guards tests | US-42 | 3 | ✅ Implemented |
| R-50 output format | `DocumentRenderer` port + registry; DOCX, LaTeX and PDF adapters | TC-DOCX-01, TC-PDF-01, TC-TEX-01, render tests | US-45–US-47 | 4 | ✅ Implemented |
| R-51 original retained | immutable source artifact + checksum-verified original download | TC-VER-02 | US-24 | 2 | ✅ Implemented |
| R-52 DOCX fidelity | `DocxRenderer` in-place XML edits | TC-DOCX-01, TC-DOCX-02, TC-INT-10 | US-45 | 4 | ✅ Implemented |
| R-53 PDF fidelity | `PdfRenderer` (pdf-lib text re-render, disclosed MEDIUM) + PDF-gated round trip (`comparePdfFidelity`) + UI disclosure | TC-PDF-01, render-pdf tests | US-47 | 4 | ✅ Implemented (Option A shipped; LibreOffice Option B deferred) |
| R-54 LaTeX preamble | `LatexRenderer`, line-addressed edits | TC-TEX-01 | US-46 | 4 | ✅ Implemented |
| R-55 page growth | informational `page-count` check in PDF fidelity report | TC-DOCX-01, pdf-page-count tests | US-48 | 4 | ✅ Implemented (informational, reflow-tolerant) |
| R-56 round trip | `renderValidated` (strict DOCX/LaTeX, PDF comparator) in the run path | TC-DOCX-01, TC-DOCX-03, TC-PDF-01, TC-VER-01, TC-INT-07 | US-48 | 4 | ✅ Implemented (all formats; integration-proven) |
| R-57 render failure | error mapping `RENDER_FAILED`, run marked failed, lock released | TC-DOCX-03, integration test | US-48 | 4 | ✅ Implemented |
| R-58 preview | compare page + `?inline=1` iframe (PDF) / text preview (DOCX/LaTeX) + download | TC-VER-01, TC-VER-04, TC-INT-08 | US-49, US-51 | 4 | ✅ Implemented |
| R-60 diff view | `domain/document/diff`, `buildVersionComparison`, `/resumes/:id/versions/:vid` | TC-VER-04 | US-49 | 4 | ✅ Implemented |
| R-61 version history | `ResumeVersion` list on resume detail page | TC-VER-02 | US-50 | 5 | ✅ Implemented |
| R-62 regenerate | `/api/runs` `instructions` (framed preferences, validator still decides), tailor-form field | TC-GEN-06 (variant), regenerate-instructions tests | US-52 | 5 | ✅ Implemented |
| R-63 restore original | immutable original artifact retained, `GET /api/resumes/[id]/original` (checksum-verified) + detail-page link | TC-VER-02, TC-INT-06 | US-50 | 5 | ✅ Implemented |
| R-64 version metadata | version fields + UI label/meta line | TC-VER-02 | US-50 | 5 | ✅ Implemented |
| R-70 thread scope | `Thread` contract model, `MongoChatRepository`, `/api/resumes/[id]/chat` | TC-CHAT-01, chat-use-case tests | US-60 | 5 | ✅ Implemented |
| R-71 context | `askChat` + `buildChatSystemPrompt` (resume text + latest completed run's JD) | TC-CHAT-03, chat-use-case tests | US-62 | 5 | ✅ Implemented |
| R-72 streaming | `lib/sse.ts`, run route stream, chat route with gateway token streaming (`stream()` port method) | TC-CHAT-01, TC-CHAT-02, TC-RUN-01, run-stream + llm-stream + chat-streaming tests | US-61 | 5 | ✅ Implemented |
| R-73 persistence | `ChatMessage` contract model, chat repository + APIs | TC-CHAT-01, chat-use-case tests | US-60 | 5 | ✅ Implemented |
| R-74 apply to version | `POST /api/resumes/[id]/chat/apply` + `apply-chat` use case reusing the tailoring job | chat-apply tests | US-64 | 6 | ✅ Implemented (enabled by default per owner decision O-10) |
| R-75 scope honesty | system prompt scope guard + refusal copy (`CHAT_SCOPE_REFUSAL`), advise-only UI copy | TC-CHAT-05, chat-screening tests | US-63 | 5 | ✅ Implemented |
| R-76 injection defence | `screenChatInput` pre-model screening, resume/JD framed as data | TC-CHAT-04, chat-screening tests | US-63 | 5 | ✅ Implemented |
| R-80 rate limit | Redis limiter, headers | TC-LIM-01, TC-LIM-04 | US-70 | 1 | ⚠️ Scope O-11 |
| R-81 daily cap | `UsageService.assertRunAllowed/assertUploadAllowed`, `UsageDaily` | TC-LIM-02, usage-service tests | US-71 | 5 | ✅ Implemented |
| R-82 usage panel | `GET /api/me/usage`, `UsagePanel` component | TC-LIM-02, usage-service tests | US-71 | 5 | ✅ Implemented |
| R-83 cost guard | `budgetState` (80% warning → 100% paused), `x-budget-state` header, warn log | usage-budget + usage-service tests (80%/100%) | US-72 | 6 | ✅ Implemented |
| R-84 single active run | `run_locks._id` primary key | TC-LIM-03, TC-INT-09 | US-42 | 3 | ✅ Implemented |
| R-85 health | `/api/health` (cache/database/storage checks) | TC-HEALTH-01, smoke e2e | US-73 | 6 | ✅ Implemented |

## ⚙️ Non-functional traceability

| Requirement | Design response | Test / evidence | Sprint | Status |
| --- | --- | --- | --- | --- |
| NFR-01 latency | caching, streaming early, caps | TC-LOAD-01, traces | 6 | ✅ |
| NFR-02 scalability | stateless web, shared Redis/limits | TC-LOAD-01 | 6 | ✅ |
| NFR-03 availability | single VPS, health, rollback | deploy smoke, uptime check | 1 | ✅ |
| NFR-04 security | headers, scans, authz matrix | ZAP baseline, TC-AUTH-05 | 6 | ✅ |
| NFR-05 privacy | redaction, encrypted volume, no content in logs | TC-OBS-01 | 6 | ⚠️ Retention O-9 |
| NFR-06 accessibility | shadcn primitives, focus states | TC-A11Y-01 | 6 | ✅ |
| NFR-07 compatibility | responsive layout, browser matrix | Playwright full matrix | 6 | ✅ |
| NFR-08 storage | checksums, backups, quota | restore drill | 6 | ⚠️ Storage O-6 |
| NFR-09 retention | `RETENTION_DAYS` env (default 0 = immediate purge), `purgeExpiredDeletions` | TC-AUTH-06, delete-account tests | 6 | ✅ Implemented (configurable; backups retention via `scripts/backup.sh` RETENTION_DAYS) |
| NFR-10 observability | logs, metrics, traces, alerts | TC-OBS-01 | 6 | ✅ |
| NFR-11 maintainability | boundary lint, coverage gates | CI | 1 | ✅ |
| NFR-12 portability | Compose-only stack | Compose smoke test | 1 | ✅ |
| NFR-13 cost | token ceilings, ledger | cost dashboard | 6 | ✅ |
| NFR-14 budget guard | guard service, alert | TC-LIM-02 (variant), usage-budget tests | 6 | ✅ Implemented |
| NFR-15 localisation | English copy, UTC storage | review | 6 | ✅ |
| NFR-16 integrity | Mongo replica set, transactions | integration tests | 1 | ✅ |
| NFR-17 AI reliability | retries, timeouts, error mapping | TC-GEN-04 | 3 | ✅ |
| NFR-18 transparency | notices, AI disclosure copy | content review | 6 | ✅ |

## 🧩 Requirement-to-component map

_A compact view of the claims the design makes. Edges are verification claims, not proof; the
tests above are the evidence._

```mermaid
requirementDiagram
    accTitle: Requirement to Component Claims
    accDescr: Major requirements linked to the components that claim to satisfy them; each claim is verified by the tests listed in the matrix.

    requirement no_fabrication {
        id: "R-42"
        text: "No invented employers, dates, degrees, metrics, or skills"
        risk: high
        verifymethod: test
    }

    requirement format_fidelity {
        id: "R-56"
        text: "Generated file passes structural round-trip check"
        risk: high
        verifymethod: test
    }

    requirement rate_limit {
        id: "R-80"
        text: "Ten AI requests per minute per user"
        risk: medium
        verifymethod: test
    }

    requirement isolation {
        id: "R-07"
        text: "All data scoped to the session user"
        risk: high
        verifymethod: test
    }

    element claim_validator {
        type: component
        docref: "ai-pipeline#guardrails"
    }

    element fidelity_checker {
        type: component
        docref: "ai-pipeline#node-specifications"
    }

    element redis_limiter {
        type: component
        docref: "adr/0006-redis-rate-limiting"
    }

    element auth_guard {
        type: component
        docref: "lld#auth-module"
    }

    claim_validator - satisfies -> no_fabrication
    fidelity_checker - satisfies -> format_fidelity
    redis_limiter - satisfies -> rate_limit
    auth_guard - satisfies -> isolation
```

## ⚠️ Gaps and actions

| Gap | Action | Owner | Target |
| --- | --- | --- | --- |
| R-19 quota test missing | ✅ Closed — daily upload cap + usage-service tests landed (storage-bytes cap still pending) | QA | Sprint 6 |
| R-34 citation assertion missing | ✅ Closed — change-plan-citations tests assert every change references an existing block | QA | Sprint 6 |
| R-83 cost guard untested | ✅ Closed — fake-clock budget tests assert 80% warning and 100% pause | QA | Sprint 6 |
| NFR-14 test missing | ✅ Closed — same tests as R-83 assert pause state (alert is the warn log, not a metrics series yet) | QA | Sprint 6 |
| R-03/R-08/R-09/NFR-05/NFR-09 depend on open decisions | Close O-4 and O-9, then update rows | PO | Before sprint 2 |
| O-12 closed (Prisma 8 RC) | Follow ADR-0010: re-verify the RC each sprint, add contract-hash to health | Backend | Rolling |
| R-50/R-52/R-53/R-54 blocked by ADR-0003/0004/0009 | Sign off O-1, O-2, O-3 | Human owner | Before sprint 3 |
| R-42 repair loop and R-56 renderer round trip need the AI/render layer | Wire `validateRewrites` + `compareFidelity` into the run pipeline once O-12 and O-1 are closed | Backend engineer | Sprint 3 |

## 📍 Maintenance

- A PR that adds or changes a requirement updates this table in the same PR.
- A test removed without a replacement is a review blocker.
- The summary counts are regenerated at each sprint review; the row-level table is the source of truth.
