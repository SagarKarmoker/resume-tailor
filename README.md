# Resume Modifier

_Working repository for `job-hunter` — a format-preserving resume tailoring service._

---

Upload the resume you already use, paste the job description you are targeting, and get the same
document tailored to it — DOCX, PDF or LaTeX — plus a chat surface to discuss the changes.

Specification, design, process and quality documentation live in [`docs/`](docs/README.md). The
repository is the source of truth; nothing important is kept in an external wiki.

## 📋 Current status

**Sprint 1 (foundation) — partially complete.**

| Item | State |
| --- | --- |
| Next.js 16 + TypeScript + Tailwind 4 + shadcn-style UI shell | ✅ |
| Compose stack (web, MongoDB replica set, Redis, Caddy) | ✅ written |
| CI: typecheck, lint, format, unit tests, build, audit, secret scan | ✅ |
| Structured logging, error taxonomy, request ids | ✅ |
| Rate limiter (Redis token bucket + memory adapter) with 10 req/min rule | ✅ |
| Health endpoint and boot-time configuration validation | ✅ |
| Document model, DOCX/PDF/LaTeX parsers, parser registry | ✅ 54 unit tests |
| Round-trip fidelity comparator and no-fabrication validator | ✅ 54 unit tests |
| Artifact store (checksum, atomic write, traversal guard) | ✅ |
| Prisma 8 data contract, `db update`, Mongo repositories, run lock | ✅ 5 integration tests |
| Health probe with database + storage checks | ✅ |
| Email + password auth, session guard, auth pages | ✅ |
| Resume upload API and library UI (parse on upload, original stored unchanged) | ✅ 4 integration tests |
| LLM gateway (OpenAI-compatible) and LangGraph tailoring graph with repair loop | ✅ 6 tests + live smoke |
| LaTeX renderer with line-addressed edits and round-trip gate | ✅ 6 tests |
| Run persistence, accepted-change review and version download (LaTeX) | ✅ live end-to-end |
| DOCX in-place renderer (styles, numbering, package parts preserved) | ✅ live, round-trip verified |
| Side-by-side original vs generated comparison, block by block (US-49) | ✅ rebuilt from stored bytes, checksum-verified, 12 tests |
| SSE progress on the run route (stages, heartbeat, terminal event) | ✅ live with JSON fallback, 7 tests |
| PDF re-render from extracted text (disclosed MEDIUM fidelity, ADR-0004 Option A) | ✅ 11 tests |
| Chat grounded in resume + latest job description (advise-only, injection-screened, JSON + SSE) | ✅ 32 tests |
| Usage accounting: daily run/upload caps, monthly budget guard (80% warn → 100% pause), usage panel + `/api/me/usage` | ✅ 25 tests |
| Sessions page (list/revoke via better-auth) | ✅ |
| Prometheus metrics (`/api/metrics`, token-gated), CSP + production HSTS, compose healthchecks, backup script | ✅ 8 tests |
| Token-streaming chat replies (SSE deltas), regenerate with instructions | ✅ |
| Chat “apply as new version” behind `FEATURE_CHAT_APPLY` (off by default, O-10) | ✅ |
| Account deletion (`DELETE /api/me`, retention via `RETENTION_DAYS`), log/internal mailer for verification + reset | ✅ |
| Playwright journeys: auth, tailor, chat (fake-provider offline); load-smoke script | ✅ |
| JD library: save/reuse job descriptions, upload posting files (DOCX/PDF/TEX/TXT) | ✅ |
| Coverage/gap analysis persisted on runs + shown in the result card | ✅ |
| Run guards: `Idempotency-Key` replay, per-run token cap, parser timeout, PDF page-count check | ✅ |
| SMTP mailer (nodemailer, `SMTP_URL` env; log transport remains default) | ✅ |
| Editor's-desk UI: design tokens, sidebar shell, redesigned workspace pages | ✅ |

> 📌 **O-12 decided: option A** — Prisma 8 (RC) with MongoDB, recorded in
> [ADR-0010](docs/03-process/adr/0010-prisma8-mongodb.md). The release-candidate risk is contained
> by exact version pins, a committed contract re-emitted in `predev`/`prebuild`, `prisma db update`
> as an explicit deploy step, and a re-verification task each sprint. Auth collections stay outside
> the contract because Prisma 8 puts a strict validator on every modelled collection.

## 🚀 Quick start

```bash
# 1. Environment
cp .env.example .env             # local placeholders, never real secrets

# 2. Dependencies and checks
pnpm install
pnpm verify                      # typecheck + lint + unit tests

# 3. Database: MongoDB 8 must run as a replica set (transactions + run locks)
docker run -d --name jh-mongo -p 27017:27017 mongo:8 --replSet rs0 --bind_ip_all
docker exec jh-mongo mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
pnpm db:update                   # apply the data contract (collections, indexes, validators)

# 4. Run the app
pnpm dev                         # http://localhost:3000

# 5. Or the full stack: MongoDB, Redis, Caddy, and contract application
docker compose -f docker/compose.yml up --build
docker compose -f docker/compose.yml --profile tools run --rm migrate
```

`/api/health` returns `{ status, checks, uptimeSeconds }` and never exposes connection strings.
`checks.database` and `checks.storage` are included once the persistence layer is wired.

## 🧰 Scripts

| Script | Purpose |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and serve |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint, including module-boundary rules |
| `pnpm format` / `pnpm format:check` | Prettier |
| `pnpm test:unit` | Vitest unit suite |
| `pnpm test:integration` | Persistence and upload tests against a real MongoDB (needs `TEST_DATABASE_URL`) |
| `pnpm prisma:emit` | Re-emit `prisma/schema.json` + `schema.d.ts` from the contract |
| `pnpm db:update` / `pnpm db:status` | Apply the contract; show the signed contract hash |
| `pnpm test:e2e` / `pnpm test:smoke` | Playwright journeys and smoke subset |
| `pnpm verify` | The three gates that must pass before a PR |

## 🗂️ Layout

```text
src/
├── app/          # App Router: pages, route handlers (thin)
├── domain/       # pure rules: document model, fidelity, no-fabrication, resume aggregate
├── application/  # use cases, orchestrating ports
├── ports/        # interfaces (rate limiter, parser, blob store, repositories)
├── adapters/     # implementations (Redis, OOXML, unpdf, LaTeX, filesystem, Prisma 8)
├── pipelines/    # LangGraph graphs and nodes
└── lib/          # env, errors, http edge, logger, utils
prisma/           # data contract + emitted schema.json / schema.d.ts (committed)
docker/           # Dockerfile (incl. migrator stage), compose stack, Caddyfile
tests/            # unit, integration, e2e, fixtures
docs/             # SDLC documentation set
```

Dependency direction is enforced by lint: `domain` imports nothing, `application` imports ports,
`adapters` implement ports, `app` stays at the edge.

## 🔐 Configuration

All configuration is validated at boot by [`src/lib/env.ts`](src/lib/env.ts); the app refuses to
start on missing or invalid values. Feature flags exist for the decisions that are still open
(`FEATURE_PDF_OUTPUT`, `FEATURE_TEX_COMPILE`, `FEATURE_CHAT_APPLY`, `FEATURE_EMAIL_VERIFICATION`).

## 📈 Quality gates

| Gate | Command | Enforced |
| --- | --- | --- |
| Types | `pnpm typecheck` | CI |
| Lint + boundaries | `pnpm lint` | CI |
| Formatting | `pnpm format:check` | CI |
| Unit tests | `pnpm test:unit` | CI |
| Production build | `pnpm build` | CI |
| Dependency audit, secret scan | CI workflow | CI |

## 🔗 Documentation

- [Documentation index](docs/README.md)
- [Open decisions](docs/00-vision/open-decisions.md) — read before starting a blocked story
- [SRS](docs/01-requirements/srs.md) · [HLD](docs/02-architecture/hld.md) · [LLD](docs/02-architecture/lld.md)
- [Agile process](docs/03-process/sdlc-agile-process.md) · [DoR/DoD](docs/03-process/ceremonies-dor-dod.md)
- [Test plan](docs/04-quality/test-strategy-and-plan.md) · [Runbook](docs/05-delivery/release-and-ops-runbook.md)
