# Data model

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Solution Architect (agent)_

---

## 💾 Storage choice and MongoDB specifics

Prisma 8 with MongoDB, decided in [ADR-0010](../03-process/adr/0010-prisma8-mongodb.md). Four
properties of that combination shape this model:

- **Contract, not schema.** `prisma/schema.prisma` is compiled to `schema.json` + `schema.d.ts`
  by `prisma contract emit`; those artifacts are committed. There is no generated client and no
  SQL migration folder.
- **Schema application is a contract diff.** `prisma db update` creates collections, indexes and
  validators and signs the database with the contract hash, which is how drift is detected. It is
  an explicit deploy step, never something the app does at boot.
- **Validators are strict.** Every modelled collection gets a JSON Schema validator with
  `additionalProperties: false` and `validationAction: "error"`, so a contract change that adds a
  required field invalidates existing documents until they are backfilled, and unmodelled fields
  are rejected outright.
- **better-auth collections are not modelled.** `user`, `session`, `account` and `verification`
  are written by the auth library through the native driver; modelling them would put a validator
  in the library's way. The auth story owns their indexes, created alongside the better-auth setup.
- **Transactions require a replica set and the driver.** Compose starts MongoDB with
  `--replSet rs0` and initiates it; the Prisma 8 Mongo facade exposes no `db.transaction`, so
  multi-document work uses `withTransaction` on the client the adapter owns (NFR-16).

## 📊 Identity collections (better-auth)

```mermaid
erDiagram
    accTitle: Identity Data Model
    accDescr: better-auth collections linking users to sessions, credential accounts, and verification tokens.

    USER ||--o{ SESSION : "opens"
    USER ||--o{ ACCOUNT : "authenticates with"
    USER ||--o{ VERIFICATION : "requests"

    USER {
        string id PK "🔑 ObjectId"
        string email UK "📧 unique, lowercase"
        boolean emailVerified "✅ verified flag"
        string name "👤 display name"
        datetime createdAt "⏰ created"
    }

    SESSION {
        string id PK "🔑 session id"
        string token UK "🎫 opaque token"
        string userId FK "🔗 owner"
        datetime expiresAt "⏰ rolling expiry"
        string ipAddress "🌐 client ip"
        string userAgent "🖥️ client ua"
    }

    ACCOUNT {
        string id PK "🔑 account id"
        string userId FK "🔗 owner"
        string providerId "🔐 email"
        string password "🔒 hashed credential"
    }

    VERIFICATION {
        string id PK "🔑 token id"
        string identifier "📧 email"
        string value "🎫 token value"
        datetime expiresAt "⏰ 30 minutes"
    }
```

Collection names are lower-cased singular as better-auth expects; `@@map` keeps them stable.

## 📊 Application collections

```mermaid
erDiagram
    accTitle: Tailoring Data Model
    accDescr: Resumes belong to users; tailoring runs bind a resume to a job description and produce validated versions and chat threads.

    USER ||..o{ RESUME : "owns"
    USER ||..o{ JOBDESCRIPTION : "saves"
    USER ||..o{ TAILORINGRUN : "starts"
    RESUME ||..o{ TAILORINGRUN : "is tailored in"
    JOBDESCRIPTION ||..o{ TAILORINGRUN : "targets"
    TAILORINGRUN ||..o{ RESUMEVERSION : "produces"
    RESUME ||..o{ RESUMEVERSION : "has"
    USER ||..o{ CHATTHREAD : "opens"
    RESUME ||..o{ CHATTHREAD : "is discussed in"
    CHATTHREAD ||..o{ CHATMESSAGE : "contains"
    RESUME ||..o| RUNLOCK : "guards one active run"

    RESUME {
        string id PK "🔑 ObjectId"
        string userId FK "🔗 owner"
        string label "🏷️ user label"
        string sourceFormat "📄 docx pdf latex"
        string sha256 UK "🔍 content hash"
        string storageKey "📦 original bytes"
        string parseStatus "📊 PENDING PARSED FAILED"
        json parsed "📋 parsed document tree"
        string fidelityClass "🎯 HIGH MEDIUM LOW"
    }

    JOBDESCRIPTION {
        string id PK "🔑 ObjectId"
        string userId FK "🔗 owner"
        string title "🏷️ role title"
        string company "🏢 company"
        text rawText "📝 pasted text"
        json requirements "📋 must and nice lists"
        string requirementVersion "🏷️ prompt version"
    }

    TAILORINGRUN {
        string id PK "🔑 ObjectId"
        string userId FK "🔗 owner"
        string resumeId FK "🔗 source resume"
        string jdId FK "🔗 target job"
        string status "📊 RUNNING SUCCEEDED FAILED CANCELLED"
        string promptVersion "🏷️ pipeline version"
        json modelConfig "⚙️ provider and models"
        string errorCode "⚠️ failure code"
        int tokenIn "📊 input tokens"
        int tokenOut "📊 output tokens"
        decimal costUsd "💰 run cost"
    }

    RUNLOCK {
        string id PK "🔒 _id = <resumeId>:active"
        string runId FK "🔗 run holding the lock"
        datetime expiresAt "⏱️ stale-lock expiry"
    }

    RESUMEVERSION {
        string id PK "🔑 ObjectId"
        string runId FK "🔗 producing run"
        string resumeId FK "🔗 source resume"
        string userId FK "🔗 owner"
        string format "📄 output format"
        string storageKey "📦 generated bytes"
        string validationStatus "✅ VALID INVALID UNCHECKED"
        json fidelityReport "🎯 structure comparison"
        json diffSummary "🔍 section level diff"
    }

    CHATTHREAD {
        string id PK "🔑 ObjectId"
        string userId FK "🔗 owner"
        string resumeId FK "🔗 context resume"
        string title "🏷️ auto title"
        datetime lastMessageAt "⏰ sorting"
    }

    CHATMESSAGE {
        string id PK "🔑 ObjectId"
        string threadId FK "🔗 thread"
        string role "👤 user or assistant"
        text content "📝 message text"
        string status "📊 COMPLETE INCOMPLETE FAILED"
        int tokenIn "📊 input tokens"
        int tokenOut "📊 output tokens"
    }
```

## ⚙️ Data contract (implemented subset)

The contract currently models the collections the MVP writes. Identity collections are absent by
design (see above); later sprints add `job_descriptions`, `llm_calls` and `audit_events` to the
same file, which means one `prisma db update` per change.

```prisma
// prisma/schema.prisma — abridged
model Resume {
  id               ObjectId  @id @map("_id")
  userId           ObjectId
  label            String
  format           String    // docx | pdf | latex
  fidelity         String    // high | medium | low
  status           String    // uploaded | parsed | ready | parse_failed | archived
  sourceKey        String    // blob key of the immutable original
  sourceSha256     String
  sourceBytes      Int
  sourceFilename   String
  sourceMimeType   String
  sectionCount     Int
  blockCount       Int
  currentVersionId ObjectId?
  createdAt        DateTime
  updatedAt        DateTime
  deletedAt        DateTime?
  @@index([userId, updatedAt])
  @@index([status])
  @@map("resumes")
}

model ResumeVersion {
  id        ObjectId  @id @map("_id")
  resumeId  ObjectId
  userId    ObjectId
  runId     ObjectId?
  label     String
  format    String
  fidelity  String
  blobKey   String
  sha256    String
  bytes     Int
  createdAt DateTime
  @@index([resumeId, createdAt])
  @@map("resume_versions")
}

model RunLock {
  id        String   @id @map("_id")   // `${resumeId}:active`
  resumeId  ObjectId
  runId     ObjectId
  createdAt DateTime
  expiresAt DateTime
  @@index([expiresAt])
  @@map("run_locks")
}
```

Also modelled: `tailoring_runs`, `threads`, `chat_messages`, `usage_daily`
(`@@unique([userId, day])`).

> 📌 The contract is committed as `prisma/schema.json` and `prisma/schema.d.ts`; `predev` and
> `prebuild` re-emit them so they cannot drift from the source. Field names are the API the
> services see; repository methods translate `ObjectId` to hex strings at the boundary.

## 🔍 Indexes and access patterns

| Access pattern | Index | Notes |
| --- | --- | --- |
| Sign-in by email | `user.email` unique | Case-normalised before write |
| Resume list (newest first) | `resumes(userId, updatedAt desc)` | Primary list query, `deletedAt` filtered |
| Duplicate upload detection | `resumes(userId, sourceSha256)` — planned | Reuse flow (US-20); add when the flow lands |
| Resume detail | `resumes._id` | Always filtered by `userId` too |
| JD list | `jobdescription(userId, createdAt desc)` | — |
| Run list per resume | `tailoring_runs(resumeId, createdAt desc)` | — |
| Active run per resume | `run_locks._id = "<resumeId>:active"` | Primary-key uniqueness; TTL via `expiresAt` and `RunLockRepository.purgeExpired` |
| Version history | `resume_versions(resumeId, createdAt desc)` | Download picker |
| Thread list | `chatthread(userId, lastMessageAt desc)` | Sidebar ordering |
| Thread messages | `chatmessage(threadId, createdAt asc)` | Pagination by cursor |
| Cost reporting | `usage_daily(userId, day)` unique | M-8, NFR-14 |
| Audit trail | `auditevent(createdAt desc)` + `auditevent(userId)` | Ops and deletion evidence |

`sessions` are also indexed on `expiresAt` so an expiry sweep can run as a scheduled job.

## 📦 Artifact layout on disk

```text
/data/artifacts/
└── u/<userId>/
    ├── r/<resumeId>/source.<ext>                  # immutable original
    └── v/<versionId>/output.<ext>                 # generated version
        └── report.json                            # fidelity + diff summary
```

- Keys are opaque and contain no user-supplied names (path traversal prevention).
- Writes are `fsync`-then-rename so a crash cannot leave a half-written artifact.
- Every artifact is checksummed; the checksum is stored in the record and verified on read.
- Deletion removes the directory and the record's `storageKey`; missing files are reported,
  not thrown, during purge.

## 🔄 Run lifecycle

```mermaid
stateDiagram-v2
    accTitle: Tailoring Run Lifecycle
    accDescr: A run starts after limit and lock checks, then succeeds with a validated version, fails on model or render errors, or is cancelled by the user.

    [*] --> Queued: ⚡ POST /api/runs
    Queued --> Running: 🔓 Lock acquired
    Queued --> Rejected: ❌ Limit or conflict
    Running --> Validating: ✅ Changes rendered
    Validating --> Succeeded: ✅ Round trip valid
    Validating --> InvalidVersion: ⚠️ Structure mismatch
    Running --> Failed: ❌ Model or render error
    Running --> Cancelled: 🚫 User cancels
    InvalidVersion --> Succeeded: ✏️ User accepts warning
    Succeeded --> [*]: 🏁 Version available
    Failed --> [*]: 🏁 Error surfaced
    Cancelled --> [*]: 🏁 Tokens recorded
    Rejected --> [*]: 🏁 No record created
```

A run takes the lock by inserting a document whose `_id` is `<resumeId>:active`; the primary key
is the mutex, so a second concurrent request for the same resume fails with a duplicate-key error
that the adapter maps to `RUN_CONFLICT`. The lock carries `expiresAt` and is deleted in the same
step that writes the terminal status, so a crashed process leaves a lock that expires and is
purged by `RunLockRepository.purgeExpired` before the next acquisition.

This gives R-46 without a partial unique index (which the contract cannot express and MongoDB
would refuse for multiple null values), and Redis remains only the short-lived request limiter.

> 📌 This ERD is the target model. The contract implemented today covers `resumes`,
> `resume_versions`, `tailoring_runs`, `run_locks`, `threads`, `chat_messages` and `usage_daily`;
> `job_descriptions`, `llm_calls` and `audit_events` are added by the sprints that need them, each
> with a `prisma db update`.

## 🗂️ Retention and deletion

| Data | Retention | Mechanism |
| --- | --- | --- |
| Original and generated artifacts | Until deleted or O-9 limit | Purge job |
| Version records | Until deleted | Soft delete then purge |
| Runs and LLM calls | Kept for usage/cost accounting | Anonymised on account deletion |
| Chat threads and messages | Until deleted or O-9 | Cascade purge |
| Sessions | Until expiry | Expiry sweep |
| Audit events | 180 days (proposed) | TTL index on `createdAt` |
| Backups | 14 days | Off-box snapshot rotation |

> ⚠️ The retention windows for user content depend on **O-9**. Until answered, the purge job
> reads its window from configuration and defaults to "delete immediately on request".

## 🔗 References

[^1]: Prisma. "MongoDB database connector." https://www.prisma.io/docs/orm/overview/databases/mongodb
