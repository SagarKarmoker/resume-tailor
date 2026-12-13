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
| Accounts, session, persistence, uploads | ⛔ blocked — see below |

> ⚠️ **Blocking decision.** MongoDB support is not available on the stable Prisma line: Prisma 7
> requires a driver adapter and no MongoDB adapter is published for it, while MongoDB support is
> only in the Prisma 8 release candidate (`@prisma/orm-mongo`). The data layer, auth persistence and
> uploads are therefore not written. Options and evidence are recorded in
> [`docs/00-vision/open-decisions.md`](docs/00-vision/open-decisions.md) as **O-12**.

## 🚀 Quick start

```bash
# 1. Environment
cp .env.example .env.local       # local placeholders, never real secrets

# 2. Dependencies and checks
pnpm install
pnpm verify                      # typecheck + lint + unit tests

# 3. Run the app (memory rate limiter, no database needed yet)
pnpm dev                         # http://localhost:3000

# 4. Full stack with MongoDB, Redis and Caddy
cp .env.example .env
docker compose -f docker/compose.yml up --build
```

`/api/health` returns `{ status, checks, uptimeSeconds }` and never exposes connection strings.

## 🧰 Scripts

| Script | Purpose |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and serve |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint, including module-boundary rules |
| `pnpm format` / `pnpm format:check` | Prettier |
| `pnpm test:unit` | Vitest unit suite |
| `pnpm test:e2e` / `pnpm test:smoke` | Playwright journeys and smoke subset |
| `pnpm verify` | The three gates that must pass before a PR |

## 🗂️ Layout

```text
src/
├── app/          # App Router: pages, route handlers (thin)
├── domain/       # pure rules: document model, fidelity, no-fabrication
├── application/  # use cases, orchestrating ports
├── ports/        # interfaces (rate limiter, parser, blob store)
├── adapters/     # implementations (Redis, OOXML, unpdf, LaTeX, filesystem)
├── pipelines/    # LangGraph graphs and nodes
└── lib/          # env, errors, http edge, logger, utils
docker/           # Dockerfile, compose stack, Caddyfile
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
