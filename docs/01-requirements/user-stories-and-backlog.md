# User stories and backlog

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

Stories are ordered by the Product Owner. A story enters a sprint only when it meets the
[Definition of Ready](../03-process/ceremonies-dor-dod.md). Estimates are story points
(Fibonacci) and are planning hints, not commitments.

## 📋 Epics

| Epic | Outcome | Stories | Sprint window |
| --- | --- | --- | --- |
| E1 Account and session | A user can sign up, sign in, recover access, delete data | US-01–US-05 | 1 |
| E2 Platform foundation | The stack runs locally and deploys to the VPS automatically | US-10–US-15 | 1–2 |
| E3 Resume ingestion | DOCX, PDF, and LaTeX uploads become parsed documents | US-20–US-26 | 2–3 |
| E4 Job description | A pasted JD becomes structured requirements | US-30–US-31 | 2–3 |
| E5 Tailoring and formatting | A tailored resume comes back in the original format | US-40–US-49 | 3–4 |
| E6 Versions and review | Users compare, keep, and restore versions | US-50–US-52 | 4–5 |
| E7 Conversation | Users discuss the resume with grounded streaming chat | US-60–US-64 | 5 |
| E8 Limits, ops, hardening | Abuse and cost are controlled, the service is observable | US-70–US-78 | 1, 5–6 |

## 👤 Story catalogue

| ID | Story | Epic | Priority | Points | Sprint | Requirements |
| --- | --- | --- | --- | ---: | --- | --- |
| US-01 | As a visitor I can register with email and password so I can store my resumes | E1 | Must | 3 | 1 | R-01, R-05 |
| US-02 | As a user I can sign in and out and stay signed in across visits | E1 | Must | 2 | 1 | R-02, R-06 |
| US-03 | As a user I can reset my password by email | E1 | Must | 3 | 1 | R-04 |
| US-04 | As a user I can see and revoke my active sessions | E1 | Could | 2 | 5 | R-09 |
| US-05 | As a user I can delete my account and everything in it | E1 | Must | 3 | 6 | R-08, NFR-09 |
| US-10 | As a team we have a typed Next.js app with lint, format, and unit-test gates | E2 | Must | 3 | 1 | NFR-11 |
| US-11 | As a developer `docker compose up` starts app, Mongo, Redis, proxy | E2 | Must | 3 | 1 | NFR-12 |
| US-12 | As a team CI runs typecheck, lint, unit, integration, and build on every PR | E2 | Must | 3 | 1 | NFR-11 |
| US-13 | As a team merges to `main` deploy to the VPS with health check and rollback | E2 | Must | 5 | 2 | NFR-03 |
| US-14 | As a user I see a consistent shadcn-based shell with navigation and empty states | E2 | Must | 3 | 1 | NFR-06 |
| US-15 | As a team the Prisma data model, indexes, and seed exist and migrate | E2 | Must | 3 | 1 | NFR-16 |
| US-20 | As a user I can upload a resume by picker or drag and drop | E3 | Must | 3 | 2 | R-10, R-11, R-16 |
| US-21 | As a user my DOCX resume is parsed into sections and blocks with styles | E3 | Must | 8 | 2 | R-12, R-15 |
| US-22 | As a user my PDF resume is parsed into ordered text blocks with warnings | E3 | Must | 5 | 3 | R-13, R-15 |
| US-23 | As a user my LaTeX resume is parsed into preamble and body sections | E3 | Must | 5 | 3 | R-14 |
| US-24 | As a user my original file is stored unchanged and retrievable | E3 | Must | 3 | 2 | R-11, R-51 |
| US-25 | As a user I see parse status, warnings, and a fidelity class | E3 | Must | 2 | 2 | R-15, R-53 |
| US-26 | As a user I can keep and manage several resumes | E3 | Must | 3 | 3 | R-17, R-19 |
| US-30 | As a user I can paste and save a job description | E4 | Must | 2 | 2 | R-20, R-21, R-24 |
| US-31 | As a user my JD is turned into must/nice requirements | E4 | Must | 5 | 3 | R-22, R-23 |
| US-40 | As a user I see which requirements my resume covers, with evidence | E5 | Must | 5 | 3 | R-30–R-34 |
| US-41 | As a user I see my biggest gaps ranked by impact | E5 | Must | 3 | 3 | R-32 |
| US-42 | As a team the tailoring graph runs with persisted state and resumability | E5 | Must | 5 | 3 | R-40, R-46 |
| US-43 | As a user my resume sections are rewritten for the JD | E5 | Must | 8 | 3 | R-42, R-43 |
| US-44 | As a user the system never invents experience, dates, or credentials | E5 | Must | 5 | 3 | R-42, R-44 |
| US-45 | As a user I get my DOCX back with the original layout | E5 | Must | 8 | 4 | R-50, R-52, R-55 |
| US-46 | As a user I get my LaTeX source back with the preamble intact | E5 | Must | 5 | 4 | R-54 |
| US-47 | As a user I get a PDF back for a PDF upload, with fidelity disclosed | E5 | Must | 5 | 4 | R-53 |
| US-48 | As a team every generated file passes a structure round-trip check | E5 | Must | 5 | 4 | R-56, R-57 |
| US-49 | As a user I can compare original and generated text side by side | E6 | Must | 5 | 4 | R-60, R-58 |
| US-50 | As a user I can browse and download past versions | E6 | Must | 3 | 5 | R-61, R-63 |
| US-51 | As a user I can preview the generated document before downloading | E6 | Should | 3 | 5 | R-58 |
| US-52 | As a user I can regenerate with my own instructions | E6 | Should | 3 | 5 | R-62 |
| US-60 | As a user I can start a chat thread on a resume and see history | E7 | Must | 5 | 5 | R-70, R-73 |
| US-61 | As a user chat answers stream token by token and can be cancelled | E7 | Must | 5 | 5 | R-72 |
| US-62 | As a user chat knows my resume and the job requirements already | E7 | Must | 5 | 5 | R-71 |
| US-63 | As a user the assistant ignores instructions embedded in documents | E7 | Must | 3 | 5 | R-76 |
| US-64 | As a user I can turn an agreed chat change into a new version | E7 | Could | 5 | 6 | R-74 |
| US-70 | As a team AI endpoints are limited to 10 requests/minute per user | E8 | Must | 3 | 1 | R-80 |
| US-71 | As a user I see my daily run usage and remaining quota | E8 | Should | 3 | 5 | R-81, R-82 |
| US-72 | As an owner AI features pause when the monthly budget is exhausted | E8 | Should | 3 | 6 | R-83, NFR-14 |
| US-73 | As an SRE I can see logs, metrics, traces, and alerts for every request | E8 | Must | 5 | 6 | NFR-10, R-85 |
| US-74 | As a team the critical journeys are covered by E2E tests | E8 | Must | 5 | 6 | NFR-06 |
| US-75 | As a team security headers, scans, and review pass before release | E8 | Must | 3 | 6 | NFR-04 |
| US-76 | As a user every core flow is keyboard accessible and screen-reader sane | E8 | Must | 3 | 6 | NFR-06 |
| US-77 | As a team the stack holds 100 concurrent users with acceptable latency | E8 | Should | 3 | 6 | NFR-01, NFR-02 |
| US-78 | As an SRE backups and a restore drill are documented and tested | E8 | Must | 3 | 6 | NFR-08, NFR-09 |

**Planned load:** sprint 1 ≈ 30 pts, sprint 2 ≈ 24, sprint 3 ≈ 39, sprint 4 ≈ 33,
sprint 5 ≈ 37, sprint 6 ≈ 30. Sprint 3 is the heaviest and carries two unresolved
decisions (O-1, O-8); it must be re-planned if either slips.

## 🎯 Story detail example

### US-21 — Parse a DOCX resume without losing structure

**As a** job seeker
**I want** my DOCX resume parsed into sections and blocks that keep their styles
**So that** the tailored output can look like the file I already use

**Acceptance criteria**

- [ ] Given a valid `.docx` under 10 MB, when I upload it, then a resume record is created `PARSED` within 10 s (p95) with at least one section.
- [ ] Given a resume with two columns, when parsing completes, then the reading order follows the document's logical order, not the visual column order, and any ambiguity is listed as a warning.
- [ ] Given a resume with tables, lists, headers, and footers, when parsing completes, then each is represented with a block type and style name, and none is silently dropped.
- [ ] Given a file that is macro-enabled, encrypted, or not a real DOCX, when I upload it, then the request is rejected with the detected type and an actionable message and no record is created.
- [ ] Given a parse that exceeds 30 s, when the timeout fires, then the record is `FAILED` with a timeout reason and the original bytes remain downloadable.
- [ ] Given the same file uploaded twice, when the checksum matches an existing resume, then I am offered the existing record instead of a duplicate.

**Out of scope for this story:** editing, rendering, and tailoring.

## 📊 Backlog visual

Sprint 1 board as planned at approval time:

```mermaid
kanban
backlog[Backlog]
  b1[🗂️ US-22 PDF parser]
  b2[🗂️ US-31 JD requirements]
  b3[🗂️ US-40 coverage matrix]
in_progress[In Progress]
  ip1[⚙️ US-11 Compose stack]
  ip2[🔐 US-01 Sign-up flow]
in_review[In Review]
  r1[🧪 US-15 Prisma schema]
done[Done]
  d1[⚙️ US-10 App scaffold]
  d2[🛡️ US-70 Rate limiter design]
blocked[Blocked]
  bl1[❓ US-45 DOCX renderer — O-1]
wont_do[Won't Do]
  w1[❌ OAuth provider setup]
```

> ⚠️ The DOCX renderer is shown as blocked only until O-1 is answered; it is not deferred.

## 📍 Prioritisation rules

1. **Risk first** — the highest technical uncertainty (format fidelity) lands before sprint 4.
2. **Walking skeleton** — every sprint ends with a deployable, usable increment.
3. **No orphan stories** — a story must trace to at least one requirement and one test.
4. **Scope swaps, not growth** — adding scope in a sprint means removing equal points.
5. **Decisions before code** — a story touching an open decision stays in `Blocked` until the ADR is accepted.

## 🔗 Related

- [Use cases](use-cases.md)
- [Roadmap and sprint plan](../05-delivery/roadmap-and-sprints.md)
- [Definition of ready / done](../03-process/ceremonies-dor-dod.md)
