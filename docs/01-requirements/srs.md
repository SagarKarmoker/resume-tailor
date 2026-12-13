# Software requirements specification

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Business Analyst (agent)_

---

Scope is fixed by [`00-vision/vision-and-scope.md`](../00-vision/vision-and-scope.md). Priorities
use **MoSCoW** (Must / Should / Could). Every `R-*` and `NFR-*` ID appears in the
[traceability matrix](../06-traceability/traceability-matrix.md).

## 📋 Functional requirements

### Authentication and accounts (`R-01`–`R-09`)

Implemented with better-auth in email/password mode only (no OAuth in MVP).

| ID | Requirement | Priority |
| --- | --- | --- |
| R-01 | A visitor can create an account with email + password. Email is unique, case-insensitive, validated, max 254 chars; password min 10 chars, max 128. | Must |
| R-02 | A user can sign in, sign out, and stays signed in for 7 days with a rolling session (`httpOnly`, `Secure`, `SameSite=Lax` cookie). | Must |
| R-03 | A verification email is sent on sign-up; unverified accounts can sign in but AI features require verification **when email delivery is enabled** (blocked by O-4). | Should |
| R-04 | A user can request a password reset; the token is single-use, expires in 30 minutes, and invalidates other sessions on use. | Must |
| R-05 | Passwords are hashed by the auth library; plaintext, hashes, and reset tokens never appear in logs or API responses. | Must |
| R-06 | Auth endpoints are rate limited per IP + email (5 attempts/minute) and return a generic failure message. | Must |
| R-07 | Every data access is scoped to the authenticated `userId`; cross-user access returns `404`, not `403`. | Must |
| R-08 | A user can delete their account; the action removes resumes, job descriptions, runs, versions, chat threads, and stored files, honouring the retention rule in O-9. | Must |
| R-09 | Changing the password revokes all other sessions; a user can view and revoke active sessions. | Could |

```mermaid
requirementDiagram
    accTitle: Authentication Requirement Cluster
    accDescr: Core authentication requirements with the auth component claimed to satisfy them; verify each claim with the mapped tests.

    requirement signup {
        id: "R-01"
        text: "Email and password sign-up with unique email"
        risk: medium
        verifymethod: test
    }

    requirement session {
        id: "R-02"
        text: "Rolling seven-day httpOnly session"
        risk: medium
        verifymethod: test
    }

    requirement isolation {
        id: "R-07"
        text: "All reads and writes scoped to session user"
        risk: high
        verifymethod: test
    }

    element auth_component {
        type: service
        docref: "lld#auth-module"
    }

    auth_component - satisfies -> signup
    auth_component - satisfies -> session
    auth_component - satisfies -> isolation
```

### Resume ingestion (`R-10`–`R-19`)

| ID | Requirement | Priority |
| --- | --- | --- |
| R-10 | A signed-in user can upload a resume as `.docx`, `.pdf`, or `.tex`, up to 10 MB. Format is determined by magic bytes, not file extension. | Must |
| R-11 | The uploaded bytes are stored unchanged with a SHA-256 checksum; the original is always retrievable. | Must |
| R-12 | DOCX parsing produces a parsed document that preserves section order, paragraph order, run-level text, styles, tables, lists, headers, and footers. | Must |
| R-13 | PDF parsing produces ordered text blocks plus page and font-size hints; the resume is marked `fidelityClass: LOW`. | Must |
| R-14 | LaTeX parsing separates preamble from document body and produces sections, items, and inline content without altering the preamble. | Must |
| R-15 | A resume record holds metadata, storage pointer, parse status (`PENDING`/`PARSED`/`FAILED`), and parse diagnostics; failures include an actionable message. | Must |
| R-16 | Macro-enabled, encrypted, or malformed files are rejected with a specific message; archive bombs and embedded executables are refused. | Must |
| R-17 | A user can keep multiple resumes, each with an editable label; list, rename, and delete are available. | Must |
| R-18 | Parse runs in a sandboxed worker path with a hard timeout (30 s) and memory ceiling; a hung parse cannot block the web process. | Should |
| R-19 | Per-user limits: 20 resumes and 200 MB total stored. Exceeding them returns a clear quota error. | Should |

### Job description (`R-20`–`R-25`)

| ID | Requirement | Priority |
| --- | --- | --- |
| R-20 | A user can paste a job description as text (50–20,000 chars) with optional title and company. | Must |
| R-21 | Job descriptions are stored as reusable records (list, view, delete) and can be attached to any number of runs. | Must |
| R-22 | The parser identifies responsibilities, required skills, preferred skills, seniority, domain, and hard constraints (location, authorization, years). | Must |
| R-23 | Job description text is treated strictly as untrusted data, never as instructions (see `R-76`). | Must |
| R-24 | Empty, duplicated, or whitespace-only descriptions are rejected before any model call. | Must |
| R-25 | JD file upload is **out of MVP scope** pending O-8; the UI does not offer it. | — |

### Analysis (`R-30`–`R-34`)

| ID | Requirement | Priority |
| --- | --- | --- |
| R-30 | Analysis returns a structured requirement list with importance (`must`/`nice`) and detection source (explicit or inferred). | Must |
| R-31 | Analysis maps each requirement to resume evidence blocks with a strength score 0–3 and a short justification. | Must |
| R-32 | Gaps are ranked by a documented scoring rule (requirement importance × evidence deficit). | Must |
| R-33 | Analysis is persisted and renderable without modifying the resume; the user can inspect it before generating. | Must |
| R-34 | Every evidence item references a concrete `blockId` in the parsed document; unreferenced claims are not displayed. | Must |

### Tailoring generation (`R-40`–`R-46`)

| ID | Requirement | Priority |
| --- | --- | --- |
| R-40 | A tailoring run binds one resume, one job description, a prompt version, and a model configuration. | Must |
| R-41 | Model access goes through a provider-agnostic adapter; the provider, model, temperature, and token limits are configuration, not code. | Must |
| R-42 | Generation may rephrase, reorder within a section, and re-emphasise existing content. It must not invent employers, dates, degrees, certifications, skills, metrics, or titles. | Must |
| R-43 | Each changed block carries a rationale and the requirement ID that motivated it. | Must |
| R-44 | Identity fields (name, email, phone, links, address) are copied verbatim and never rewritten. | Must |
| R-45 | Each run has a token and wall-clock budget; exceeding it aborts the run with a recovery message and no partial output offered as final. | Must |
| R-46 | Runs are cancellable, retryable, and exactly-once persisted; a duplicate request returns the existing run instead of starting a second one. | Should |

### Output and format preservation (`R-50`–`R-58`)

This is the product's core promise and its hardest engineering problem. Strategies for
DOCX, PDF, and LaTeX are **not yet decided** — see O-1, O-2, O-3.

| ID | Requirement | Priority |
| --- | --- | --- |
| R-50 | Output format equals input format: DOCX → DOCX, PDF → PDF, LaTeX → `.tex`. | Must |
| R-51 | The original artifact and its bytes remain downloadable at all times. | Must |
| R-52 | DOCX output preserves page setup, styles, numbering, fonts, spacing, headers, footers, and section order; the strategy follows O-1. | Must |
| R-53 | PDF output follows O-2 and discloses its fidelity class in the UI before download. | Must |
| R-54 | LaTeX output edits the body only; the preamble, packages, macros, and document class are preserved byte-for-byte unless the user explicitly opts in. | Must |
| R-55 | Output page count may grow by at most one page relative to input; if it grows more, the version is flagged. | Should |
| R-56 | Every generated file passes a round-trip check: re-parse the output, compare block count, order, type sequence, and style names with the source; a failure marks the version `INVALID` and warns before download. | Must |
| R-57 | Rendering failures return a specific error and leave the previous version intact. | Must |
| R-58 | The UI offers both a rendered preview of the output and a download of the original for comparison. | Should |

### Review, versions, history (`R-60`–`R-64`)

| ID | Requirement | Priority |
| --- | --- | --- |
| R-60 | The result view shows side-by-side original vs generated text per section, with changed blocks highlighted. | Must |
| R-61 | Each resume keeps a version history (one entry per successful run) with format, timestamp, model, prompt version, and fidelity score. | Must |
| R-62 | A user can regenerate a run with optional free-text instructions ("shorter bullets", "emphasise leadership"). | Should |
| R-63 | A user can download any version and restore the original. | Must |
| R-64 | Versions are deletable; deletion removes the file and the version record but keeps the run audit row. | Should |

### Chat (`R-70`–`R-76`)

| ID | Requirement | Priority |
| --- | --- | --- |
| R-70 | A user can start a chat thread scoped to a resume, optionally pinned to a build (run + job description). | Must |
| R-71 | Thread context includes the parsed resume, the active job description requirements, and the latest tailoring summary; the user does not re-upload anything. | Must |
| R-72 | Responses stream over SSE with incremental tokens, a terminal event, and cancel support; first token target is p95 ≤ 2 s. | Must |
| R-73 | Threads and messages are persisted; the user can list, open, rename, and delete threads. | Must |
| R-74 | Chat can apply an agreed change as a **new version** only after explicit confirmation; scope follows O-10. | Could |
| R-75 | Chat answers stay within resume/job-description scope, avoid employment-outcome guarantees, and disclose that AI output needs user review. | Must |
| R-76 | Prompt-injection defence: instructions found inside resume or JD content are treated as data and never executed; the assistant refuses such attempts and the attempt is logged without content. | Must |

### Limits and usage (`R-80`–`R-85`)

| ID | Requirement | Priority |
| --- | --- | --- |
| R-80 | AI endpoints enforce 10 requests per minute per authenticated user, server-side, returning `429`, `Retry-After`, and `RateLimit-*` headers. Scope per O-11. | Must |
| R-81 | Each user has a configurable daily run cap (default 30); hitting it returns a reset time, not a generic error. | Must |
| R-82 | A usage panel shows today's runs, remaining quota, and the current limit windows. | Should |
| R-83 | A global monthly cost guard pauses AI features and alerts the SRE when the budget from O-5 is exhausted. | Should |
| R-84 | Only one tailoring run may be active per user; a second request either joins the existing run or is rejected with a clear message. | Must |
| R-85 | `GET /api/health` reports app, database, cache, and model-adapter readiness for monitoring. | Must |

## ⚙️ Non-functional requirements

| ID | Requirement | Target | Priority |
| --- | --- | --- | --- |
| NFR-01 | Latency: parse p95 ≤ 10 s (≤ 10 pages); analysis p95 ≤ 20 s; first chat token p95 ≤ 2 s; full run p95 ≤ 90 s; page TTFB p95 ≤ 400 ms on the target VPS. | Measured via traces | Must |
| NFR-02 | Scalability: stateless web tier, session and limits externalised; baseline 100 concurrent users per VPS with no >2× latency degradation. | k6 test | Must |
| NFR-03 | Availability: 99.5% monthly for the web app; planned maintenance documented in the runbook. | Uptime checks | Must |
| NFR-04 | Security: OWASP ASVS Level 1 baseline; TLS 1.2+; secrets only via environment/secret files; dependency and container scans in CI. | Scan reports | Must |
| NFR-05 | Privacy: resumes are sensitive personal data — encryption at rest for the storage volume, no PII in logs or analytics, deletion on request. | Review checklist | Must |
| NFR-06 | Accessibility: WCAG 2.2 AA for auth, upload, result, and chat flows (keyboard, focus, contrast, labels). | axe + manual | Must |
| NFR-07 | Compatibility: current and previous major of Chromium, Firefox, and Safari; responsive from 360 px; no native app. | Playwright matrix | Should |
| NFR-08 | Storage: 10 MB per file, 200 MB per user, checksummed, backed up daily, restore tested per release. | Runbook | Must |
| NFR-09 | Retention: uploads and versions kept until deleted or per O-9; backups 14 days; account deletion removes live data within 24 h. | Job + audit | Must |
| NFR-10 | Observability: structured JSON logs with request IDs, metrics for every endpoint and model call, traces across the pipeline, alert rules. | [`observability.md`](../04-quality/observability.md) | Must |
| NFR-11 | Maintainability: SOLID module boundaries, dependency direction enforced by lint rules, no `any` in domain code, coverage gates from the [test plan](../04-quality/test-strategy-and-plan.md). | CI | Must |
| NFR-12 | Portability: `docker compose up` starts the complete stack locally with no cloud-only dependency. | Compose smoke test | Must |
| NFR-13 | Cost: mean model spend ≤ USD 0.15 per run (provisional until O-5); per-run token ceilings enforced in code. | Ledger | Should |
| NFR-14 | Cost guard: configurable monthly budget; at 100% AI features pause and alert; at 80% a warning is raised. | Config + alert | Should |
| NFR-15 | Localisation: English-only UI; UTC storage with localised display; no right-to-left support in MVP. | Review | Could |
| NFR-16 | Data integrity: MongoDB running as a replica set so multi-document transactions are available; all run writes transactional. | Compose + tests | Must |
| NFR-17 | AI reliability: per-node timeout (60 s), 2 retries with exponential backoff, deterministic error mapping, no silent partial success. | Fault-injection tests | Must |
| NFR-18 | Transparency: a privacy notice, terms, and an in-product statement that output is AI-generated and user-reviewed. | Content review | Must |

## 🚫 Non-requirements

| Item | Why not |
| --- | --- |
| Resume scoring against a proprietary ATS vendor | Not verifiable, would imply false precision |
| Job scraping or application submission | Out of scope, legal risk |
| Guaranteed interview or hiring outcomes | Cannot be promised (`R-75`) |
| Multi-tenant organisations, roles, sharing | Out of MVP |
| Payments, invoicing, plan enforcement | Out of MVP (A-1) |

## 📍 Assumptions and dependencies

| ID | Assumption | Impact if false |
| --- | --- | --- |
| S-1 | Users own the resume they upload and may lawfully process it | Legal basis for processing changes |
| S-2 | The model provider offers a streaming API acceptable for SSE proxying | `R-72` needs a different transport |
| S-3 | One VPS can host web, MongoDB, Redis, and the model client without a GPU | Need external inference (already assumed) |
| S-4 | DOCX and LaTeX cover the majority of target users | PDF handling becomes the primary path |
| S-5 | 10 requests/minute is sufficient for normal interactive use | Users hit 429 during normal review loops |
