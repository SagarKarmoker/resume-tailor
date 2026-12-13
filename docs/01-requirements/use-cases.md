# Use cases

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Business Analyst (agent)_

---

Actors: **Job seeker** (authenticated user), **Visitor** (unauthenticated), **System** (web app
+ pipeline), **Model provider** (external inference), **SRE** (operations).

## 👤 Actor and use-case map

```mermaid
flowchart LR
    accTitle: Actor to Use Case Map
    accDescr: Visitors authenticate; job seekers upload and tailor resumes, chat, and manage data; the SRE monitors and operates the platform.

    visitor["👤 Visitor"] --> uc_auth(["🔐 Sign up / sign in"])
    seeker["👤 Job seeker"] --> uc_upload(["📥 Upload resume"])
    seeker --> uc_jd(["📋 Add job description"])
    seeker --> uc_run(["🧠 Run tailoring"])
    seeker --> uc_review(["🔍 Review and download"])
    seeker --> uc_chat(["💬 Chat about resume"])
    seeker --> uc_data(["🗂️ Manage versions / delete data"])
    sre["🔧 SRE"] --> uc_ops(["⚙️ Monitor / release"])

    uc_upload --> sys["🖥️ Application"]
    uc_jd --> sys
    uc_run --> sys
    uc_chat --> sys
    sys --> model["🧠 Model provider"]
```

## 📋 Use case index

| ID | Name | Primary actor | Requirements |
| --- | --- | --- | --- |
| UC-01 | Register and verify | Visitor | R-01, R-03 |
| UC-02 | Sign in and stay signed in | Visitor | R-02, R-05, R-06 |
| UC-03 | Upload and parse a resume | Job seeker | R-10–R-19 |
| UC-04 | Add a job description | Job seeker | R-20–R-24 |
| UC-05 | Run tailoring | Job seeker | R-30–R-46, R-80–R-84 |
| UC-06 | Review, compare and download | Job seeker | R-50–R-64 |
| UC-07 | Discuss the resume in chat | Job seeker | R-70–R-76, R-80 |
| UC-08 | Regenerate with instructions | Job seeker | R-62 |
| UC-09 | Recover a password | Visitor | R-04 |
| UC-10 | Delete account and data | Job seeker | R-08, NFR-09 |
| UC-11 | Operate and release | SRE | R-85, NFR-03, NFR-10 |

## 🔐 UC-01 — Register and verify

| Field | Detail |
| --- | --- |
| **Precondition** | Visitor has no session; email delivery configured (O-4) |
| **Trigger** | Visitor submits the sign-up form |
| **Postcondition** | Account exists; session cookie set; verification email queued |

**Main flow**

1. Visitor opens `/sign-up`, enters email and password.
2. System validates format, password policy, and uniqueness.
3. System creates the user, hashes the password, and establishes a session.
4. System sends a verification email (when enabled) and redirects to onboarding.
5. System shows the upload screen with the resume-format options.

**Alternate and exception flows**

| Step | Condition | Behaviour |
| --- | --- | --- |
| 2 | Email already registered | Generic message pointing to sign-in and reset; no account enumeration |
| 2 | Password below policy | Inline requirement list; form is not submitted |
| 3 | Database unavailable | `503` with retry guidance; no partial user row |
| 4 | Email provider down | Account still usable; verification marked pending; retry job scheduled |

## 📥 UC-03 — Upload and parse a resume

| Field | Detail |
| --- | --- |
| **Precondition** | Signed in; format is DOCX, PDF, or `.tex`; size ≤ 10 MB |
| **Postcondition** | Resume record `PARSED` with parsed document and completeness report |

**Main flow**

1. User selects a file or drops it on the upload zone.
2. System verifies magic bytes, size, and rejects macro-enabled or encrypted files.
3. System stores the original bytes, computes the checksum, and creates the record as `PENDING`.
4. Parser extracts the parsed document (`sections[] → blocks[]`) with style anchors.
5. System computes a completeness report (missing contact fields, unparsed elements).
6. System marks the resume `PARSED` and shows the structure summary with a fidelity class.

**Exception flows**

| Condition | Behaviour |
| --- | --- |
| Unsupported or spoofed extension | Rejected with the detected type and accepted list |
| Parse timeout (> 30 s) | Status `FAILED` with "try a smaller file or DOCX"; original retained |
| Partial parse (e.g. text boxes lost) | Status `PARSED` with warnings listed; user may continue but is warned about omitted content |
| Duplicate file (same checksum) | Offer to reuse the existing resume instead of duplicating |

## 🧠 UC-05 — Run tailoring

| Field | Detail |
| --- | --- |
| **Precondition** | Resume `PARSED`, job description saved, under rate and daily limits, no active run |
| **Postcondition** | New version in input format, fidelity report stored, diff available |

The pipeline is specified in [`02-architecture/ai-pipeline.md`](../02-architecture/ai-pipeline.md).
The user sees progress per node; the run streams, but the version only appears when the
round-trip check finishes.

```mermaid
sequenceDiagram
    accTitle: Tailoring Run with Streaming Progress
    accDescr: User starts a tailoring run; the app checks limits, streams analysis progress, generates changes, validates format fidelity, and exposes a downloadable version.

    participant U as 👤 Job seeker
    participant W as 🌐 Next.js app
    participant R as 🛡️ Rate limiter
    participant G as 🧠 LangGraph pipeline
    participant M as 🧠 Model provider
    participant D as 💾 MongoDB
    participant F as 📦 Blob store

    U->>W: POST /api/runs (resumeId, jdId)
    W->>R: Check 10 req/min + daily cap
    alt Limit exceeded
        R-->>W: ❌ Denied
        W-->>U: 429 + Retry-After
    else Allowed
        R-->>W: ✅ Token granted
        W->>D: Create run (RUNNING)
        W->>F: Load original bytes
        W-->>U: SSE stream opened
        W->>G: Execute graph (resume, jd, config)
        G->>M: Extract requirements
        M-->>G: ✅ Requirement list
        G->>M: Rewrite blocks
        M-->>G: ✅ Proposed changes
        W-->>U: ⚙️ Progress events
        G->>F: Write rendered file
        G->>G: 🔍 Round-trip validation
        G-->>W: ✅ Fidelity report
        W->>D: Persist version + diff
        W-->>U: 🏁 done event + version id
    end
```

**Alternate flows**

| Condition | Behaviour |
| --- | --- |
| Model timeout or 5xx | Retry up to 2 times with backoff; then run `FAILED`, no version, user may retry |
| Budget exhausted mid-run | Run `ABORTED`, message names the limit, tokens already spent are recorded |
| User cancels | Run `CANCELLED`; partial model output discarded; slot released |
| Round-trip check fails | Version stored `INVALID`, download blocked behind an explicit warning, user offered regenerate |
| Same resume+JD+prompt version already succeeded | System offers the existing version before spending tokens |

## 🔍 UC-06 — Review, compare and download

1. User opens the run result; system shows the diff per section and the requirement rationale.
2. User inspects the fidelity report and any warnings (missing elements, page growth).
3. User downloads the generated file; the original stays one click away.
4. User may mark the version as kept or delete it.

**Exception flows:** download of an `INVALID` version requires confirming the warning;
expired storage pointer returns `410` with "regenerate" instead of a dead link.

## 💬 UC-07 — Discuss the resume in chat

```mermaid
sequenceDiagram
    accTitle: Chat Turn with Resume Context
    accDescr: A chat message is rate limited, context is assembled from the parsed resume and job requirements, the model streams a reply, and the turn is persisted.

    participant U as 👤 Job seeker
    participant W as 🌐 Next.js app
    participant R as 🛡️ Rate limiter
    participant C as 🧠 Chat graph
    participant M as 🧠 Model provider
    participant D as 💾 MongoDB

    U->>W: POST /api/threads/:id/messages
    W->>R: Check limit
    R-->>W: ✅ Allowed
    W->>D: Load thread, resume sections, JD requirements
    W->>C: Build context (data-only framing)
    C->>M: Stream completion
    loop Tokens
        M-->>C: Token
        C-->>W: Token
        W-->>U: SSE token event
    end
    W->>D: Persist user + assistant messages
    W-->>U: 🏁 done event with usage
```

| Condition | Behaviour |
| --- | --- |
| Rate limited | Input preserved client-side; banner shows the wait time |
| Stream aborted by user | Partial answer saved as `incomplete`, clearly labelled |
| Attempted prompt injection in pasted text | Assistant declines, logs the attempt type, continues normal help |
| Provider unavailable | Friendly retry message; the turn is not charged twice |

## 🗂️ UC-10 — Delete account and data

1. User requests deletion from settings and confirms with a typed phrase.
2. System soft-deletes the account, revokes sessions, and enqueues a purge job.
3. Purge removes files, resumes, versions, threads, and runs within the retention window (O-9).
4. Audit row remains without PII for legal traceability.
5. Confirmation email is sent when email delivery is configured.

> ⚠️ Until O-9 is answered, the implementation must not hard-code a retention duration.

## 🔑 UC-02 — Sign in and session

| Field | Detail |
| --- | --- |
| **Precondition** | Registered account, optionally verified |
| **Trigger** | User submits email + password |
| **Postcondition** | Session cookie set; user lands on the resume list |

1. System checks the auth rate limit (5/min per IP + email).
2. Credentials are verified by better-auth; failures return the same generic message.
3. A rolling 7-day session is issued; the session is refreshed at most daily.
4. The user signs out, or the session expires and the next request returns `401`.

| Condition | Behaviour |
| --- | --- |
| Wrong password | Generic failure, attempt counted; lockout is time-based, not account-locking |
| Unverified email | Sign-in allowed; AI actions warn when verification is enforced (O-4) |
| Expired session | Redirect to sign-in with a return path; no data in the query string |
| Rate limited | `429` with a retry time; the form is not resubmitted automatically |

## 📋 UC-04 — Add a job description

| Field | Detail |
| --- | --- |
| **Precondition** | Signed in |
| **Postcondition** | JD record saved with extracted requirements |

1. User pastes 50–20,000 characters, optionally with title and company.
2. Client strips control characters; server validates with Zod.
3. The parser extracts must/nice requirements, seniority, domain, and constraints.
4. Requirements are shown for review; the user may edit the title or delete the JD.

| Condition | Behaviour |
| --- | --- |
| Under 50 chars | Inline hint; no request sent |
| Over 20,000 chars | Rejected with the limit and the current length |
| Extraction fails | JD saved as plain text; the run is blocked with a clear reason |
| Duplicate text | Existing JD offered instead of a duplicate record |

## ✏️ UC-08 — Regenerate with instructions

| Field | Detail |
| --- | --- |
| **Precondition** | A completed run exists |
| **Postcondition** | New version created from the same inputs plus instructions |

1. User opens a version and enters optional instructions (≤ 300 chars).
2. System starts a new run with the same resume/JD and the instruction text.
3. Analysis is reused when the JD and resume are unchanged; only rewrite nodes re-execute.
4. The new version is compared with the previous one in the diff view.

| Condition | Behaviour |
| --- | --- |
| Instructions ask to invent content | Rejected by the claim validator; the run fails with a specific reason |
| Rate or daily cap reached | `429` with retry guidance; nothing is charged |
| Same instructions hash as an existing run | Existing version offered instead of a duplicate |

## 📧 UC-09 — Recover a password

| Field | Detail |
| --- | --- |
| **Precondition** | Account exists; email transport configured (O-4) |
| **Postcondition** | Password changed; other sessions revoked |

1. User requests a reset for their email.
2. System always responds with the same confirmation, whether or not the account exists.
3. A single-use token (30 min) is emailed.
4. User sets a new password; all other sessions are revoked.

| Condition | Behaviour |
| --- | --- |
| Transport disabled | UI shows a support message instead of a dead form (flag-driven) |
| Token reused or expired | Invalid-link page with a "request again" action |
| Weak password | Inline policy list; the token stays valid for the remaining window |

## ⚙️ UC-11 — Operate and release

| Field | Detail |
| --- | --- |
| **Actor** | SRE agent |
| **Precondition** | CI green on `main` |
| **Postcondition** | New version live and verified, or rolled back |

1. Pipeline builds and pushes the image, then deploys over SSH.
2. Health check and smoke suite run against the new version.
3. On failure, the previous tag is redeployed automatically and the owner is alerted.
4. Metrics are watched for 15 minutes after the switch.

See [release and ops runbook](../05-delivery/release-and-ops-runbook.md).

## 📊 Use-case-to-requirement coverage

| Requirement group | Covered by |
| --- | --- |
| R-01–R-09 | UC-01, UC-02, UC-09, UC-10 |
| R-10–R-19 | UC-03 |
| R-20–R-25 | UC-04 |
| R-30–R-46 | UC-05, UC-08 |
| R-50–R-64 | UC-06 |
| R-70–R-76 | UC-07 |
| R-80–R-85 | UC-05, UC-07, UC-11 |
