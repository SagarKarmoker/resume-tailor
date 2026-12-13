# Test strategy and plan

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: QA Engineer (agent)_

---

## 🎯 Strategy

Risk-based testing with a strong deterministic core. The riskiest properties — format fidelity
and no fabricated content — are **not** tested by asking a model whether it did well; they are
enforced by deterministic validators and verified with fixtures, then supplemented by offline
evaluation.

```mermaid
flowchart TB
    accTitle: Test Levels and Scope
    accDescr: Many fast unit tests cover domain rules, fewer integration tests cover routes and persistence, E2E covers critical journeys, and offline evaluation measures model quality outside CI.

    e2e["🌐 E2E — Playwright<br/>8 critical journeys"]
    integ["🔌 Integration — routes, Prisma, Redis, SSE<br/>~40 scenarios"]
    unit["🧪 Unit — domain rules, parsers, renderers<br/>~300 cases"]
    eval["📊 Offline evaluation — golden corpus<br/>not in CI, per release"]

    unit --> integ --> e2e
    unit -.-> eval
    integ -.-> eval

    classDef fast fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
    classDef slow fill:#fef9c3,stroke:#ca8a04,stroke-width:2px,color:#713f12
    class unit fast
    class integ,e2e,eval slow
```

| Level | Tool | Scope | Runs in CI |
| --- | --- | --- | --- |
| Unit | Vitest | Domain rules, parsers, renderers, validators, rate-limit logic with fake clock | Every PR |
| Component | Vitest + Testing Library | Diff view, upload states, usage panel | Every PR |
| Integration | Vitest + Prisma against a test MongoDB replica + Redis | Route handlers, auth scoping, SSE event sequence, transactions | Every PR |
| Contract | Vitest with recorded fixtures | `LlmGateway` adapters; no live model | Every PR |
| E2E | Playwright (Chromium on PRs, full matrix on `main`) | Critical journeys | PR smoke, `main` full |
| Accessibility | axe via Playwright | Auth, upload, result, chat | `main` |
| Load | k6 | NFR-01/NFR-02 | Pre-release |
| Security | Dependency audit, secret scan, container scan, manual review | Release gate | Every PR + release |
| Evaluation | Offline harness | Model quality, fabrication, fidelity rates | Per release, human review |

## 🧪 Coverage targets

| Area | Target | Rationale |
| --- | --- | --- |
| `domain/` | ≥ 90% statements, ≥ 85% branches | Rules that protect the product promise |
| `application/` | ≥ 80% | Orchestration and error mapping |
| `adapters/` | ≥ 60% | Heavy SDK code; contract tests cover the important paths |
| `app/` route handlers | ≥ 70% | Thin by design; integration tests cover behaviour |
| Overall statements | ≥ 60% | Prevents regression pressure without gaming numbers |

Coverage is a floor, not a goal: a module can have 100% coverage and no meaningful assertions.
Reviewers check assertion quality.

## 📋 Test case catalogue

| ID | Level | Case | Requirements |
| --- | --- | --- | --- |
| TC-AUTH-01 | Integration | Sign-up creates user, session cookie, no password in response | R-01, R-05 |
| TC-AUTH-02 | Integration | Duplicate email returns generic error, no enumeration | R-01, R-06 |
| TC-AUTH-03 | Integration | Reset token is single-use and expires after 30 min | R-04 |
| TC-AUTH-04 | Integration | Password change revokes other sessions | R-09 |
| TC-AUTH-05 | Integration | User A cannot read user B's resume (`404`) | R-07 |
| TC-AUTH-06 | Integration | Delete account purges records and artifacts | R-08, NFR-09 |
| TC-UP-01 | Unit | Magic-byte detection rejects a renamed `.txt` | R-10, R-16 |
| TC-UP-02 | Integration | 10 MB limit enforced at the boundary | R-10 |
| TC-UP-03 | Unit | Duplicate checksum returns the existing resume | US-20 |
| TC-UP-04 | Unit | Macro-enabled DOCX rejected with a specific code | R-16 |
| TC-PARSE-01 | Unit | DOCX paragraph/run/style extraction is stable across parses | R-12 |
| TC-PARSE-02 | Unit | Table, list, header, and footer blocks are not dropped | R-12 |
| TC-PARSE-03 | Unit | PDF extraction preserves block order; warnings on low-confidence layout | R-13 |
| TC-PARSE-04 | Unit | LaTeX preamble hash unchanged; sections extracted | R-14 |
| TC-PARSE-05 | Unit | Parse timeout marks `FAILED`, original remains downloadable | R-15, R-18 |
| TC-JD-01 | Unit | JD under 50 or over 20,000 chars rejected before model call | R-24 |
| TC-JD-02 | Unit | Requirements parsed into must/nice with detection source | R-22 |
| TC-AN-01 | Unit | Coverage strengths follow the documented scoring rule | R-31, R-32 |
| TC-AN-02 | Unit | Every evidence item references an existing block | R-34 |
| TC-GEN-01 | Unit | Claim validator rejects a new employer, title, date, or degree | R-42 |
| TC-GEN-02 | Unit | Claim validator rejects an invented numeric metric | R-42 |
| TC-GEN-03 | Unit | Locked contact blocks are byte-identical in output | R-44 |
| TC-GEN-04 | Integration | Repair loop stops after two passes and fails the run | R-42, NFR-17 |
| TC-GEN-05 | Integration | Token budget exhaustion aborts with no version stored | R-45 |
| TC-GEN-06 | Integration | Duplicate run request returns the existing run | R-46 |
| TC-DOCX-01 | Golden | 12 DOCX fixtures round-trip with `VALID` fidelity | R-52, R-56 |
| TC-DOCX-02 | Golden | Numbering, headers, footers, and section properties preserved | R-52 |
| TC-DOCX-03 | Golden | Unsupported construct routes to fallback renderer with a warning | R-56, R-57 |
| TC-PDF-01 | Golden | 10 PDF fixtures meet the fidelity threshold or fall back to DOCX | R-53, R-56 |
| TC-TEX-01 | Golden | Preamble byte-identical; only body blocks change | R-54 |
| TC-VER-01 | Integration | `INVALID` version requires explicit confirmation to download | R-56, R-58 |
| TC-VER-02 | Integration | Version history ordered, deletable, original restorable | R-61, R-63, R-64 |
| TC-VER-03 | Integration | Missing artifact returns `410` with regeneration guidance | US-50 |
| TC-VER-04 | Unit | Side-by-side diff pairs blocks, marks word-level edits, and refuses a checksum-mismatched version | R-58, R-60 |
| TC-RUN-01 | Unit | Run stream frames are named JSON, heartbeats are comments, and progress never goes backwards | R-72, R-84 |
| TC-CHAT-01 | Integration | SSE emits ordered `progress`/`token` and exactly one terminal event | R-72 |
| TC-CHAT-02 | Integration | Client disconnect aborts upstream within 5 s | R-72 |
| TC-CHAT-03 | Unit | Context includes resume blocks and JD requirements, budgeted | R-71 |
| TC-CHAT-04 | Unit | Injected instruction in resume text is refused and logged without content | R-76 |
| TC-CHAT-05 | Unit | Out-of-scope question gets a bounded refusal, not a guess | R-75 |
| TC-LIM-01 | Unit | 10 requests pass, the 11th is `429` with headers (fake clock) | R-80 |
| TC-LIM-02 | Integration | Daily run cap returns reset time | R-81 |
| TC-LIM-03 | Integration | Concurrent start returns `RUN_CONFLICT` | R-84 |
| TC-LIM-04 | Unit | Redis unavailable ⇒ AI endpoints fail closed, reads continue | ADR-0006 |
| TC-OBS-01 | Integration | Every response carries a request ID; logs omit PII | NFR-10 |
| TC-HEALTH-01 | Integration | `/api/health` reports dependencies without leaking config | R-85 |
| TC-A11Y-01 | E2E | axe shows no serious violations on four core pages | NFR-06 |
| TC-E2E-01 | E2E | Sign up → upload DOCX → paste JD → run → download | M-1 |
| TC-E2E-02 | E2E | Chat streaming, cancel, and history persistence | R-70–R-73 |
| TC-E2E-03 | E2E | Rate limit banner appears and clears after the window | R-80 |
| TC-LOAD-01 | Load | 100 concurrent users, p95 within NFR-01 budgets | NFR-01, NFR-02 |

## 🗂️ Test data and fixtures

| Set | Contents | Rules |
| --- | --- | --- |
| `fixtures/docx/` | 12 synthetic resumes (columns, tables, headers, bullets, tracked changes) | Invented people and employers; no real PII |
| `fixtures/pdf/` | 10 synthetic PDFs including two-column and table layouts | Same rule |
| `fixtures/tex/` | 8 templates (moderncv, altacv, custom macros) | Public templates with synthetic content |
| `fixtures/jd/` | 15 job descriptions across roles and seniorities | Synthetic, labelled in the file header |
| `fixtures/llm/` | Recorded structured outputs and token streams per node | Versioned with `promptVersion` |
| `fixtures/corpus/` | Golden corpus for evaluation (resume+JD pairs) | Synthetic; never derived from real users |

> ⚠️ No production user data is ever copied into fixtures or test environments. A test that needs
> a real-world document shape must recreate the shape synthetically.

## 🚦 CI gates and release criteria

| Gate | Where | Blocks |
| --- | --- | --- |
| Typecheck, lint, format | Every PR | Merge |
| Unit + integration | Every PR | Merge |
| Coverage thresholds | Every PR | Merge |
| E2E smoke (3 journeys) | Every PR | Merge |
| E2E full + a11y | `main` | Deploy |
| Golden-file fidelity suite | Every PR touching renderers, `main` | Merge/deploy |
| Load test | Pre-release (sprint 6) | MVP release |
| Security scans | Every PR, release | Merge/release |
| Evaluation harness + human spot check | Per release | Release note sign-off |

### Entry criteria for a test cycle

- Build deployed to the production environment with a green pipeline.
- Migrations applied; seed data present.
- Test data fixtures available; rate limits raised for the test account (recorded in the runbook).

### Exit criteria

- All P1/P2 test cases pass; P3 documented with a decision.
- No open defect of severity 1 or 2.
- Fidelity thresholds met on the golden corpus (M-4).
- No new accessibility violations of serious or critical impact.
- Test evidence attached to the sprint review.

## 🐞 Defect severity

| Severity | Definition | Response |
| --- | --- | --- |
| S1 | Data loss, cross-user exposure, fabricated facts reaching a downloadable file | Stop the release; hotfix path |
| S2 | Core journey broken (upload, run, download, chat) or format corrupted without warning | Fix before release |
| S3 | Wrong copy, missing empty state, degraded but usable flow | Fix in sprint or document |
| S4 | Cosmetic or low-frequency edge case | Backlog |

Every S1/S2 defect gets a regression test at the lowest level that would have caught it.

## 📊 Non-functional test details

| Test | Method | Pass criteria |
| --- | --- | --- |
| Latency | k6 scenarios + server traces | NFR-01 p95 budgets |
| Sustained load | 100 virtual users, 10 min | No 5xx above 1%, memory stable |
| Recovery | Kill the web container mid-run | Run resumes from checkpoint; no duplicate version |
| Restore | Restore last night's backup into a scratch stack | Checksums match, app serves files |
| Accessibility | axe + keyboard-only walkthrough + screen-reader spot check | No serious/critical issues |
| Security | OWASP ZAP baseline + manual authz matrix | No high findings; authz matrix fully passes |
| Fidelity | Golden suite + 20 manual documents per release | M-4 thresholds |

## 🔗 Related

- [Security and privacy](security-and-privacy.md)
- [Observability](observability.md)
- [Traceability matrix](../06-traceability/traceability-matrix.md)
