# High-level design

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Solution Architect (agent)_

---

## 🎯 Architectural drivers

| Driver | Requirement | Response |
| --- | --- | --- |
| Format fidelity is the product | R-50–R-56 | Rendering is separated from generation; validation is a first-class pipeline stage |
| Streaming interaction | R-72 | SSE from Next.js route handlers, no WebSocket infrastructure |
| Hard rate limit | R-80 | Shared counter in Redis, enforced before any model call |
| Small operating surface | NFR-12, single VPS | One Compose stack, no Kubernetes, no managed queue in MVP |
| Unresolved format decisions | O-1, O-2, O-3 | Renderers sit behind interfaces; strategy is configuration, not architecture |
| SOLID and testability | NFR-11 | Domain logic in pure modules; framework code only at the edges |

## 🌐 System context

```mermaid
C4Context
    accTitle: Resume Modifier System Context
    accDescr: A job seeker uses the platform to tailor a resume against a job description; the platform depends on a model provider and an email sender, and the operator runs it on a VPS.

    Person(seeker, "Job seeker", "Uploads resume and JD, downloads tailored file, chats")
    System(app, "Resume Modifier", "Tailors resumes while preserving format")
    System_Ext(model, "Model provider", "Inference and streaming completions")
    System_Ext(mail, "Email sender", "Verification and reset emails")
    System_Ext(ghcr, "Container registry", "Versioned images")

    Rel(seeker, app, "Uses", "HTTPS")
    Rel(app, model, "Calls", "HTTPS streaming")
    Rel(app, mail, "Sends", "SMTP or API")
    Rel(ghcr, app, "Delivers releases", "OCI pull")
```

Only the reverse proxy is reachable from the internet. MongoDB and Redis are bound to the
Compose network, never published.

## 📦 Container view

```mermaid
C4Container
    accTitle: Resume Modifier Container View
    accDescr: A single Next.js container serves UI, API, and streaming; MongoDB stores records, Redis holds limits and job locks, the filesystem volume stores artifacts, and a TeX sidecar compiles LaTeX when enabled.

    Person(seeker, "Job seeker", "Web browser")

    Container_Boundary(host, "Single VPS") {
        Container(proxy, "Caddy", "Reverse proxy", "TLS termination, routing, compression")
        Container(web, "Web app", "Next.js 16, TypeScript", "UI, route handlers, SSE, pipeline orchestration")
        Container(mongo, "MongoDB", "Replica set", "Users, resumes, runs, versions, threads")
        Container(redis, "Redis", "Cache", "Rate limits, run locks, short-lived cache")
        Container(vol, "Artifact volume", "Filesystem", "Original and generated files")
        Container(tex, "TeX sidecar", "TeX Live", "Optional LaTeX compilation")
    }

    System_Ext(model, "Model provider", "Streaming inference")

    Rel(seeker, proxy, "Uses", "HTTPS")
    Rel(proxy, web, "Proxies", "HTTP")
    Rel(web, mongo, "Reads/writes", "Prisma")
    Rel(web, redis, "Counts and locks", "RESP")
    Rel(web, vol, "Writes artifacts", "POSIX")
    Rel(web, model, "Streams completions", "HTTPS")
    Rel(web, tex, "Compiles", "HTTP")
```

The TeX sidecar exists only if O-3 chooses server-side compilation. Without it, LaTeX users
download `.tex` and compile locally (R-54).

## ⚙️ Technology baseline

Versions verified against the npm registry on 2026-12-13. Pin in `package.json` with a lockfile;
re-verify before each major upgrade.

| Layer | Choice | Version | Notes |
| --- | --- | --- | --- |
| Runtime | Node.js | 24.18.0 LTS | Single runtime for app and scripts |
| Package manager | pnpm | 12.29.0 | Pinned via `packageManager` field |
| Framework | Next.js (App Router) | 16.5.1 | Route handlers for API, SSE for streaming |
| UI runtime | React | 19.3.1 | Server components by default |
| Language | TypeScript | 6.0.3 | `strict: true`, no `any` in domain. **Pinned to 6.x**: `typescript-eslint` 8.x refuses TS 7.0, so latest-stable TS breaks the lint gate |
| Styling | Tailwind CSS | 4.3.5 | Via `@tailwindcss/postcss` |
| Components | shadcn CLI + components | 4.24.1 | Components vendored into the repo |
| Auth | better-auth | 1.7.30 | Email/password + Prisma adapter |
| ORM | Prisma Client | **undecided — O-12** | Prisma 7 requires a driver adapter and has no MongoDB adapter; Prisma 8 (RC) carries MongoDB support |
| Database | MongoDB | 8.x | Replica set enabled for transactions |
| Cache/limits | Redis | 8.x | Rate limiter and run locks only |
| AI orchestration | LangGraph.js | 1.8.0 | Graph execution, checkpoints, interrupts |
| Model SDKs | `@langchain/core` | 1.5.4 | Provider adapters installed separately |
| Validation | Zod | 4.6.7 | Request, env, and model output schemas |
| DOCX | `docx` / `mammoth` | 9.16.2 / 1.13.1 | Read (mammoth), write (docx), OOXML fallback |
| PDF | `unpdf` / `pdf-lib` | 3.1.0 / 1.17.1 | Text extraction and PDF assembly |
| Logging | pino | 10.4.0 | Structured JSON, request IDs |
| Jobs | BullMQ + ioredis | 6.7.14 / 6.1.1 | Optional worker for long tasks (R-18) |
| Unit tests | Vitest | 5.1.2 | Fast domain and integration tests |
| E2E | Playwright | 1.66.0 | Browser matrix, trace on failure |
| Lint/format | ESLint + Prettier | 10.17.0 / 3.10.2 | Shared config, CI gate |

> 📌 Two version pinning exceptions are deliberate. Prisma is blocked pending **O-12** (see
> [`open-decisions.md`](../00-vision/open-decisions.md)); TypeScript is pinned to **6.0.3** because
> `typescript-eslint` 8.x rejects TypeScript 7.0, which would remove the lint and boundary gates.
> Re-check both at sprint 1 close and at each dependency review.

## 🧱 Application layers

```mermaid
flowchart TB
    accTitle: Application Layers and Dependency Direction
    accDescr: Framework and route layer depends on application services, which depend on domain modules and ports; adapters implement ports and point inward.

    subgraph edge ["🌐 Edge"]
        ui["🎨 App Router pages + shadcn"]
        api["🔌 Route handlers (REST + SSE)"]
    end

    subgraph app ["⚙️ Application"]
        svc_resume["📥 Resume service"]
        svc_run["🧠 Tailoring service"]
        svc_chat["💬 Chat service"]
        svc_auth["🔐 Auth service"]
    end

    subgraph domain ["🎯 Domain (pure)"]
        doc["📄 Parsed document model"]
        rules["🛡️ Fidelity and no-fabrication rules"]
        matrix["📊 Coverage and gap logic"]
    end

    subgraph ports ["🔗 Ports"]
        p_store["📦 Blob store"]
        p_repo["💾 Repositories"]
        p_llm["🧠 Model gateway"]
        p_limit["🛡️ Limiter"]
    end

    subgraph adapters ["🔧 Adapters"]
        a_fs["📁 Filesystem store"]
        a_mongo["💾 Prisma Mongo"]
        a_lang["🧠 LangGraph provider"]
        a_redis["🛡️ Redis limiter"]
    end

    edge --> app
    app --> domain
    app --> ports
    ports -.->|implements| adapters

    classDef pure fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
    classDef port fill:#ede9fe,stroke:#7c3aed,stroke-width:2px,color:#3b0764
    class doc,rules,matrix pure
    class p_store,p_repo,p_llm,p_limit port
```

The dependency rule is **inward only**: domain code imports no framework, database, or model
SDK. This is what makes `R-42` and `R-56` unit-testable without a model or a database.

## 🚀 Deployment architecture

```mermaid
architecture-beta
    accTitle: Single VPS Deployment Topology
    accDescr: Internet traffic reaches Caddy over TLS, which proxies to the Next.js app; the app uses internal MongoDB, Redis, an artifact volume, and an optional TeX sidecar. CI delivers images through the registry.

    group internet(cloud)[Internet]
    service users(internet)[Users] in internet
    service registry(internet)[GHCR] in internet

    group vps(cloud)[Ubuntu VPS]
        service caddy(server)[Caddy TLS] in vps
        service web(server)[Next.js app] in vps
        service mongo(database)[MongoDB RS] in vps
        service redis(database)[Redis] in vps
        service tex(server)[TeX sidecar] in vps
        service volume(disk)[Artifact volume] in vps
    end

    users:R --> L:caddy
    caddy:B --> T:web
    web:B --> T:mongo
    web:R --> L:redis
    web:B --> T:volume
    web:R --> L:tex
    registry:B --> T:web
```

| Concern | Decision |
| --- | --- |
| Hosting | One Ubuntu LTS VPS, Docker Engine + Compose v2 |
| TLS | Caddy automatic certificates for the app domain |
| Exposure | Only 80/443 published; Mongo, Redis, app bound to the internal network |
| Process model | `next start` on the standalone output; one app container in MVP |
| Static assets | Served by Next.js; Caddy caches immutable assets |
| Artifacts | Named volume mounted at `/data/artifacts`, daily backup |
| Secrets | Compose `env_file` with mode `600` on the host; no secrets in the repo |
| Resource guards | Compose memory limits per service; Mongo wiredTiger cache capped |
| Upgrade path | Add replicas behind Caddy, move artifacts to S3, add managed Mongo (O-6) |

## 🎯 Quality attribute strategies

| Attribute | Strategy | Measures |
| --- | --- | --- |
| Performance | Stream as early as possible; cache parsed documents; cap input size; run parsing in a timeout-bounded path | NFR-01, M-2 |
| Reliability | Transactional run records, idempotent start, resumable graph checkpoints, retries with backoff | NFR-16, NFR-17 |
| Security | Server-side authorisation on every route, signed artifact access, no direct file URLs, strict headers, prompt-injection framing | NFR-04, R-76 |
| Privacy | PII out of logs, artifact volume encryption, deletion job, retention per O-9 | NFR-05, NFR-09 |
| Maintainability | Ports and adapters, pure domain rules, no `any`, contract tests for adapters | NFR-11 |
| Operability | `/api/health`, structured logs, metrics per endpoint and node, alerts | NFR-10 |
| Cost | Token ceilings per node, per-user caps, monthly guard, cached analysis reuse | NFR-13, NFR-14 |

## 🚫 Rejected alternatives

| Alternative | Why rejected |
| --- | --- |
| Separate backend service (NestJS/Fastify) | Doubles deploy and auth surface for one team and one VPS; revisit at 10× traffic |
| WebSockets for chat | SSE covers server-to-client streaming with far less infrastructure |
| PostgreSQL + Prisma instead of MongoDB | Contradicts the stated stack; Mongo is workable with a replica set |
| Serverless hosting | Cold starts and file/disk constraints conflict with parsing and artifact storage |
| Microservices per format (DOCX/PDF/TeX) | Three deployables for code that shares the parsed model; use module boundaries instead |
| Storing artifacts in MongoDB GridFS | Larger blast radius for backups and streaming; filesystem behind a `BlobStore` port is simpler |

## 🔗 Decisions

[ADR-0002](../03-process/adr/0002-nextjs-monolith.md) records the monolith choice,
[ADR-0005](../03-process/adr/0005-langgraph-streaming.md) the orchestration and streaming
model, [ADR-0006](../03-process/adr/0006-redis-rate-limiting.md) the limiter, and
[ADR-0007](../03-process/adr/0007-better-auth-email-password.md) the auth boundary.
Format strategy ADRs remain `Proposed` until O-1, O-2, O-3 are answered.
