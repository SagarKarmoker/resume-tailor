# Low-level design

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Solution Architect (agent)_

---

## 🗂️ Repository layout

```text
job-hunter/
├── src/
│   ├── app/                        # Next.js App Router (edge layer)
│   │   ├── (auth)/                 # sign-in, sign-up, reset
│   │   ├── (app)/                  # resumes, runs, chat, settings
│   │   └── api/                    # route handlers: REST + SSE
│   ├── domain/                     # pure logic, no framework imports
│   │   ├── document/               # parsed model, invariants, fidelity rules
│   │   ├── tailoring/              # coverage, gaps, change plan, no-fabrication
│   │   └── chat/                   # context assembly, guardrails
│   ├── application/                # use-case services (orchestrates ports)
│   ├── ports/                      # interfaces only
│   ├── adapters/                   # implementations of ports
│   ├── pipelines/                  # LangGraph graphs and nodes
│   └── lib/                        # env, db, logger, errors, sse, auth
├── prisma/schema.prisma
├── tests/{unit,integration,e2e,fixtures}
├── docker/{Dockerfile,compose.yml,Caddyfile}
├── docs/                           # this documentation set
└── package.json
```

Import rules are enforced with ESLint `no-restricted-imports`:

| From | May import |
| --- | --- |
| `domain/**` | other `domain/**` files, `lib/errors`, nothing else |
| `application/**` | `domain`, `ports`, `lib` |
| `adapters/**` | `ports`, `domain` types, third-party SDKs |
| `app/**` | `application`, `lib`, `ports` (types only) |
| `pipelines/**` | `application`, `domain`, `ports` |

**As built (2026-12-13).** Implemented and tested: `domain/document` (model, lock rules, fidelity
comparator), `domain/tailoring/claims.ts` (deterministic no-fabrication rules),
`ports/document-parser.ts`, `ports/blob-store.ts`, `adapters/parse/{docx,pdf,latex}`,
`adapters/blob/filesystem-blob-store.ts`, `adapters/limiter/*`, `lib/{env,errors,http,logger}`,
`prisma/schema.prisma` with the emitted contract, and `adapters/persistence/mongo/*`
(repositories, run lock, client owner) — [ADR-0010](../03-process/adr/0010-prisma8-mongodb.md).
Not built yet: `application/**`, `pipelines/**`.

## 🧱 Domain model

```mermaid
classDiagram
    accTitle: Core Domain Types
    accDescr: Parsed resumes contain sections with typed blocks; tailoring runs bind a resume to job requirements and produce change plans and versions through a renderer.

    class ParsedDocument {
        +string format
        +FidelityClass fidelity
        +Section[] sections
        +DocumentMeta meta
    }
    class Section {
        +string id
        +string title
        +Block[] blocks
    }
    class Block {
        +string id
        +BlockType type
        +string text
        +StyleRef style
        +string[] requirements
    }
    class JobRequirements {
        +string id
        +Requirement[] must
        +Requirement[] nice
        +string seniority
    }
    class CoverageItem {
        +string requirementId
        +string[] blockIds
        +int strength
        +string justification
    }
    class ChangePlan {
        +BlockChange[] changes
        +string summary
    }
    class Renderer {
        <<interface>>
        +supports(format) bool
        +render(source, plan) RenderedFile
    }

    ParsedDocument "1" *-- "1..*" Section
    Section "1" *-- "0..*" Block
    JobRequirements "1" *-- "1..*" CoverageItem
    ChangePlan ..> Block : targets
    Renderer ..> ChangePlan : consumes
```

Core types (abridged):

```ts
// src/domain/document/types.ts
export type ResumeFormat = "docx" | "pdf" | "latex";
export type FidelityClass = "HIGH" | "MEDIUM" | "LOW";

export type BlockType =
  | "paragraph" | "heading" | "list-item" | "table-cell"
  | "contact-line" | "link" | "code" | "unknown";

export interface StyleRef {
  readonly name: string;          // style id in the source, e.g. "Heading1"
  readonly font?: string;
  readonly sizeHalfPoints?: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
}

export interface Block {
  readonly id: string;            // stable, deterministic (hash of path + text)
  readonly type: BlockType;
  readonly text: string;
  readonly style: StyleRef;
  readonly path: readonly number[];   // position in the source tree
  readonly locked?: boolean;          // contact/identity blocks: never rewritten
}

export interface Section {
  readonly id: string;
  readonly title: string;
  readonly blocks: readonly Block[];
}

export interface ParsedDocument {
  readonly format: ResumeFormat;
  readonly fidelity: FidelityClass;
  readonly sections: readonly Section[];
  readonly meta: {
    readonly pageCount?: number;
    readonly warnings: readonly string[];
    readonly parserVersion: string;
  };
}
```

Invariants enforced in `domain/document/invariants.ts` and unit-tested:

1. Block IDs are stable across parses of the same bytes.
2. Section and block order is preserved by every renderer.
3. `locked` blocks are byte-identical between source and output.
4. Every block in the output exists in the source (no invented container).

## 🔗 Ports

```ts
// src/ports/blob-store.ts
export interface BlobStore {
  put(key: string, data: Uint8Array, meta: { contentType: string }): Promise<{ key: string; sha256: string; size: number }>;
  get(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
  signedUrl?(key: string, ttlSeconds: number): Promise<string>;   // optional for S3 later
}

// src/ports/repositories.ts (one interface per aggregate)
export interface ResumeRepository {
  findById(userId: string, id: string): Promise<Resume | null>;
  list(userId: string): Promise<Resume[]>;
  create(input: NewResume): Promise<Resume>;
  updateParseResult(id: string, result: ParseResult): Promise<Resume>;
  softDelete(userId: string, id: string): Promise<void>;
  findByChecksum(userId: string, sha256: string): Promise<Resume | null>;
}

// src/ports/llm-gateway.ts
export interface LlmGateway {
  structured<T>(request: {
    node: string; schema: ZodType<T>; system: string;
    user: string; maxTokens: number; signal?: AbortSignal;
  }): Promise<{ data: T; usage: TokenUsage }>;

  stream(request: {
    node: string; messages: ChatMessage[];
    maxTokens: number; signal?: AbortSignal;
  }): AsyncIterable<{ delta: string }>;
}

// src/ports/renderer.ts
export interface RenderedFile {
  bytes: Uint8Array;
  format: ResumeFormat;
  fidelity: FidelityClass;
  warnings: readonly string[];
}

export interface Renderer {
  readonly format: ResumeFormat;
  supports(source: ParsedDocument): boolean;
  render(source: ParsedDocument, original: Uint8Array, plan: ChangePlan): Promise<RenderedFile>;
}
```

The renderer registry resolves `format → Renderer`, so adding a format is a new adapter plus
registration — no edits to services (open/closed).

## 🎯 SOLID mapping

| Principle | Concrete application |
| --- | --- |
| **S**ingle responsibility | Route handlers translate HTTP only; `application/*` orchestrates; `domain/*` decides; `adapters/*` talks to the outside |
| **O**pen/closed | `Renderer` registry and `LlmGateway` adapter: new formats or providers are added, not branched into services |
| **L**iskov | Every `Renderer` honours the same contract: preserved order, locked blocks untouched, warning array populated rather than throwing on cosmetic issues |
| **I**nterface segregation | Repositories are split per aggregate (`ResumeRepository`, `RunRepository`, `ThreadRepository`) instead of one god repository |
| **D**ependency inversion | Services depend on port interfaces; Prisma, Redis, LangGraph, filesystem are injected at the route boundary |

Additional rules:

- **No `any`** in `domain/`, `application/`, `ports/`. `unknown` + Zod parsing at boundaries.
- **Errors are values** in the domain (`Result<T, DomainError>`), thrown only at adapter edges.
- **No model call inside the domain.** Domain functions accept already-parsed structures.

## 🔐 Auth module

better-auth is mounted at `src/app/api/auth/[...all]/route.ts` and configured once in
`src/lib/auth.ts`.

```ts
// src/lib/auth.ts (shape, not final options)
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "./db";

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "mongodb" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    requireEmailVerification: env.AUTH_REQUIRE_VERIFICATION === "true",
    sendResetPassword: async ({ user, url }) => { await mailer.sendReset(user.email, url); },
  },
  session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
  rateLimit: { enabled: true, window: 60, max: 10 },
  plugins: [nextCookies()],
});
```

Authorisation guard used by every non-public route:

```ts
// src/lib/session.ts
export async function requireUser(): Promise<{ userId: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) throw new AppError("UNAUTHENTICATED", 401);
  return { userId: session.user.id };
}
```

Cross-user access returns `404` (R-07), so resource lookups always include `userId` in the
filter rather than fetching then comparing.

## 🔄 Request pipeline

Every API route follows the same order; deviation is a review defect.

```mermaid
flowchart LR
    accTitle: API Request Pipeline
    accDescr: A request passes request-id assignment, authentication, schema validation, rate limiting, use case execution, and a single error-to-response mapping.

    req([📥 Request]) --> rid[🏷️ Assign request id]
    rid --> auth{🔐 Session valid?}
    auth -->|No| e401[❌ 401]
    auth -->|Yes| zod[📋 Validate with Zod]
    zod -->|Invalid| e400[❌ 400 + fields]
    zod -->|Valid| limit{🛡️ Within limit?}
    limit -->|No| e429[❌ 429 + Retry-After]
    limit -->|Yes| uc[⚙️ Execute use case]
    uc --> ok[✅ 2xx JSON or SSE]
    uc --> err[❌ Mapped error]

    e401 --> log[📝 Log + metric]
    e400 --> log
    e429 --> log
    ok --> log
    err --> log
```

### Error taxonomy

| Code | HTTP | Meaning | User-facing message |
| --- | --- | --- | --- |
| `UNAUTHENTICATED` | 401 | No or expired session | Sign in again |
| `FORBIDDEN` | 403 | Action not allowed for this account state | Not permitted |
| `NOT_FOUND` | 404 | Resource missing or owned by someone else | Not found |
| `VALIDATION_FAILED` | 400 | Zod rejected the payload | Field-level details |
| `UNSUPPORTED_FORMAT` | 415 | Magic bytes not DOCX/PDF/TEX | "Upload DOCX, PDF, or .tex" |
| `PARSE_FAILED` | 422 | Parser could not produce a usable document | Why + remediation |
| `LIMIT_EXCEEDED` | 429 | Rate or daily cap | When to retry |
| `QUOTA_EXCEEDED` | 409 | Storage or resume count cap | How to free space |
| `RUN_CONFLICT` | 409 | Another run is active | Join or cancel the active run |
| `MODEL_UNAVAILABLE` | 503 | Provider failure after retries | Retry shortly |
| `RENDER_FAILED` | 500 | Renderer or fidelity check failed | Regenerate or download original |
| `INTERNAL` | 500 | Unhandled | Reference the request ID |

Response envelope (all non-SSE responses):

```json
{
  "error": {
    "code": "PARSE_FAILED",
    "message": "The document could not be parsed.",
    "details": [{ "field": "file", "reason": "encrypted" }],
    "requestId": "req_01HX..."
  }
}
```

## 🧠 Pipeline integration

Graph construction lives in `src/pipelines/tailoring/graph.ts`; nodes are thin wrappers that
call application services. The graph never touches Prisma directly — it receives repositories
through a context object, which keeps it testable with in-memory fakes.

```ts
// src/application/tailoring/start-run.ts (shape)
export async function startRun(input: {
  userId: string; resumeId: string; jdId: string; instructions?: string;
}): Promise<{ runId: string; reused: boolean }> {
  await limits.assertAiAllowed(input.userId);          // R-80, R-81
  const lock = await locks.acquire(`run:${input.userId}`, 120);   // R-84
  if (!lock) throw new AppError("RUN_CONFLICT", 409);

  const existing = await runs.findSucceeded(input, promptVersion);
  if (existing) return { runId: existing.id, reused: true };      // R-46
  ...
}
```

## 📡 SSE helper

```ts
// src/lib/sse.ts
export function sseStream(
  run: (emit: (event: string, data: unknown) => void, signal: AbortSignal) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      const abort = new AbortController();
      try {
        await run(emit, abort.signal);
        emit("done", { at: new Date().toISOString() });
      } catch (error) {
        emit("error", toPublicError(error));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",     // Caddy/nginx must not buffer
    },
  });
}
```

Client consumption uses `fetch` + `ReadableStream` (not `EventSource`) so POST bodies and
abort signals work; the client parser handles partial frames.

## ⚙️ Configuration

```ts
// src/lib/env.ts (server-only)
import { z } from "zod";

export const env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  APP_URL: z.url(),
  DATABASE_URL: z.string().startsWith("mongodb"),
  REDIS_URL: z.string().startsWith("redis"),
  AUTH_SECRET: z.string().min(32),
  AUTH_REQUIRE_VERIFICATION: z.enum(["true", "false"]).default("false"),
  ARTIFACT_DIR: z.string().default("/data/artifacts"),
  LLM_PROVIDER: z.string(),                       // O-5
  LLM_MODEL_ANALYSIS: z.string(),
  LLM_MODEL_REWRITE: z.string(),
  LLM_TIMEOUT_MS: z.coerce.number().default(60_000),
  LLM_MAX_TOKENS_PER_RUN: z.coerce.number().default(40_000),
  MONTHLY_BUDGET_USD: z.coerce.number().default(0),   // 0 = no cap while free
  RATE_LIMIT_PER_MIN: z.coerce.number().default(10),
  DAILY_RUN_CAP: z.coerce.number().default(30),
  MAILER_TRANSPORT: z.enum(["log", "smtp", "api"]).default("log"),  // O-4
}).parse(process.env);
```

The app fails fast at boot on invalid configuration; `/api/health` reports which optional
integrations are configured (`mailer`, `tex`).

## 🔐 Security mechanics

| Concern | Mechanism |
| --- | --- |
| Artifact access | No static file route; downloads go through an authorised handler with `userId` scoping |
| Upload validation | Magic-byte sniffing, size cap, MIME allow-list, macro/encryption rejection |
| Prompt injection | Resume and JD text wrapped in data delimiters; system prompt states content is untrusted; `R-76` node checks for instruction-like content |
| Headers | CSP (no inline script except hashed Next runtime), HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` |
| CSRF | Same-site cookies + origin check on mutating routes |
| Logging | PII redaction list applied in the pino serializer; prompt and resume text never logged |
| Secrets | Environment only; `.env` git-ignored; Compose file references variable names, never values |

## 🧪 Test seams

| Seam | Fake used in tests |
| --- | --- |
| `LlmGateway` | Scripted fixture gateway returning recorded structured outputs and token streams |
| `BlobStore` | In-memory store |
| Repositories | In-memory implementations of the port interfaces |
| `RateLimiter` | Deterministic clock-aware fake |
| `Renderer` | Passthrough renderer for pipeline tests; real renderers in golden-file tests |

## 📍 Coding conventions

- Files `kebab-case.ts`, exported types `PascalCase`, functions `camelCase`.
- One exported responsibility per file; barrel files are not used in `domain/`.
- Server-only modules import `server-only` to prevent client leakage.
- Every route handler is ≤ 40 lines; logic lives in `application/`.
- Commit messages follow Conventional Commits (see [branching and CI/CD](../03-process/branching-ci-cd.md)).
