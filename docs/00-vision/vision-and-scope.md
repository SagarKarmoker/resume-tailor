# Vision and scope

_Resume Modifier (working title) · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

## 🎯 Vision

A job seeker uploads the resume they already have, pastes the job description they want to
target, and receives the **same resume, tailored** — same layout, same fonts, same section
order, same file format — plus a chat surface to discuss and refine it.

The product is deliberately narrow: it does not build resumes from scratch, host job boards,
or manage applications. It optimises one document against one job description while keeping
the artifact the user already trusts.

> **One-line statement:** _A format-preserving resume tailoring assistant with a conversation
> layer._

## 💡 Problem and why it is worth solving

| Problem | Consequence for the user |
| --- | --- |
| Generic AI tools return plained-out Markdown or a rebuild in a new template | User must re-do layout and styling by hand |
| Keyword matching advice is detached from the actual document | Suggestions are not actionable inside the file |
| Iterating requires re-pasting the resume each time | Context is lost between sessions |
| Job descriptions are long and unstructured | Users cannot tell which requirement drove which edit |

Resume Modifier addresses the gap between *advice* and a *finished, usable file*: the
deliverable is a downloadable document in the user's original format, not a chat answer.

## 👤 Target users

| Persona | Need | Success looks like |
| --- | --- | --- |
| Active applicant (high volume) | Many tailored versions, fast turnaround | Five targeted variants in an evening, each with original styling |
| Career switcher | Re-framing existing experience for a new field | Chat explains why a bullet was rewritten |
| Designer / academic (custom formats) | LaTeX or heavily styled DOCX must survive | Output compiles or opens cleanly with layout intact |
| Returner / long-gap candidate | Confidence about phrasing and relevance | Sees concrete diffs before downloading |

Primary user: individual job seeker, single account, uploads their own resume
(no enterprise, no recruiter multi-candidate workflows in MVP).

## 📚 Product scope

### In scope for MVP

_The capability map below shows the four surfaces users touch — ingest, tailoring, output, and conversation — plus the account layer underneath._

```mermaid
mindmap
    root((🎯 Resume Modifier MVP))
        📥 Ingest
            DOCX upload
            PDF upload
            LaTeX .tex upload
            Job description paste
        🧠 Tailoring
            Job requirement extraction
            Gap analysis
            Section-level rewrite
            Keyword alignment
        📤 Output
            DOCX out
            PDF out
            LaTeX out
            Download and history
        💬 Chat
            Resume-aware threads
            Streaming answers
            Edit requests
        🔐 Account
            Email and password auth
            Per-user data isolation
            Usage limits
```

| Capability | Detail |
| --- | --- |
| Ingestion | Resume uploaded as DOCX, PDF or LaTeX (`R-10`–`R-19`) |
| Job description | Pasted as text; parser extracts requirements (`R-20`) |
| Analysis | Requirement extraction, coverage matrix, gap list (`R-30`–`R-34`) |
| Generation | Section-level rewrite constrained to the source structure (`R-40`–`R-46`) |
| Format preservation | Output in the **same format as input** — DOCX, PDF or LaTeX (`R-50`–`R-58`) |
| Review | Side-by-side diff of text and structure; user can discard or accept (`R-60`) |
| Chat | Threaded conversation grounded in resume + JD; streaming (`R-70`–`R-76`) |
| Limits | 10 requests per minute per user on AI endpoints (`R-80`) |
| Account | Email/password sign-up, sign-in, verification, reset, session (`R-01`–`R-09`) |

### Explicitly out of scope

| Excluded | Rationale | Revisit trigger |
| --- | --- | --- |
| Resume builder / template gallery | Not the problem being solved; large UX surface | Post-MVP if users ask for blank-start |
| Auto-apply, job discovery, scraping boards | Legal and product scope explosion | Not planned |
| Payments and plan enforcement | MVP is free; schema keeps a `plan` field | Post-MVP (A-1) |
| OAuth / SSO | User decision: email + password only for now | On user request |
| Team or recruiter accounts | Single-tenant user model | Not planned |
| Multi-language UI and prompts | English only for MVP (A-5) | Post-MVP |
| Mobile apps | Responsive web only | Post-MVP |
| Cover letters, LinkedIn profiles | Adjacent artifacts | Post-MVP if requested |

## 💡 Differentiators

1. **Format is a first-class requirement**, not a side effect — verified by a round-trip
   structure check before the file is offered for download (`R-56`).
2. **Evidence, not vibes** — every rewrite is linked to a job requirement and diffed against
   the original (`R-34`, `R-60`).
3. **Conversation with context** — chat threads are pinned to a resume and a job description,
   so follow-ups do not need re-explaining (`R-71`).
4. **Honest about hard edges** — PDF in/out fidelity limits are stated to users, not hidden
   ([open decision O-2](open-decisions.md)).

## ⚙️ Constraints

| Constraint | Source | Impact |
| --- | --- | --- |
| Next.js + TypeScript, shadcn/ui, better-auth, MongoDB + Prisma, Docker Compose | [`project-desc.md`](../../project-desc.md) | Fixes the technology baseline ([HLD](../02-architecture/hld.md)) |
| DOCX and LaTeX are the preferred formats | [`project-desc.md`](../../project-desc.md) | PDF handled as a secondary, lower-fidelity path |
| Rate limit 10 requests/minute | User decision (2026-12-13) | Must be server-enforced and user-visible (`R-80`) |
| Agile delivery, SOLID principles | [`project-desc.md`](../../project-desc.md) | Process and module boundaries are documented, not implicit |
| Single VPS deployment | User decision (2026-12-13) | No managed queue/storage assumptions; one Compose stack |
| AI agents as the delivery team | User decision (2026-12-13) | Process must be explicit enough for agents to follow unattended |

## 🗂️ Glossary

| Term | Meaning |
| --- | --- |
| **Resume artifact** | The uploaded file plus its parsed representation |
| **Parsed document** | Normalised JSON tree (`sections[] → blocks[]`) that preserves order and style anchors |
| **Tailoring run** | One AI pipeline execution that maps a resume to a job description |
| **Resume version** | A generated, downloadable artifact derived from a tailoring run |
| **Coverage matrix** | Requirement → resume evidence mapping with strengths and gaps |
| **Round-trip check** | Re-parsing the generated file and comparing structure against the source |
| **Format fidelity** | Degree to which layout, fonts, spacing and structure survive generation |
| **SSE** | Server-Sent Events, used for streaming tokens and pipeline progress |
