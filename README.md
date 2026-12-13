# <img src="src/app/icon.svg" width="36" alt=""> Job Hunter — Resume Modifier

**Upload the resume you already use, paste the job you're targeting, and get the same document back — tailored to it.**

Tailoring edits your existing file *in place* — DOCX styles, numbering and package parts preserved; LaTeX preambles untouched; PDFs re-rendered with their original fonts, layout and colours. A deterministic validator rejects any rewrite that invents facts, every output must pass a round-trip fidelity check before it can be downloaded, and a chat grounded in your resume and the posting can explain — or apply — any change. An ATS Checker scores parseability and keyword coverage before you even tailor.

![Landing page](docs/screenshots/landing-dark.png)

## How it works

**1. Tailor to a posting** — paste a job description (or save/upload it to your JD library), add optional instructions, and watch accepted changes, requirement coverage and honest gaps stream in.

![Tailoring run with accepted changes and requirement coverage](docs/screenshots/tailor-result-dark.png)

**2. Review before & after** — your original beside the tailored version, block by block, with word-level diffs. Both previews render in the original format, and downloads keep your exact original filename.

![Before and after preview](docs/screenshots/before-after-dark.png)

**3. Discuss, apply, verify** — chat about fit and gaps (token-streamed, injection-screened), apply a suggestion as a new version in one click, and run the ATS Checker any time.

![Chat](docs/screenshots/chat-dark.png)

![ATS Checker report](docs/screenshots/ats-dark.png)

> Try it right away with the fictional-but-realistic scenarios in [`sample-resumes/`](sample-resumes/) — matched resume + job-description pairs in DOCX, PDF and LaTeX, including a deliberate mismatch case that demonstrates honest gap reporting.

## Features

**Format-preserving tailoring**
- **DOCX** — edited in place at the XML level: styles, numbering, headers and untouched package parts stay byte-identical; rewritten text is distributed across existing runs so bold lead-ins and italics survive
- **PDF** — clone-faithful rebuild: original page size, margins, fonts (embedded source fonts when available on the server), sizes, weights, alignment and colours recovered from the file; disclosed medium fidelity where a format can't be edited in place
- **LaTeX** — line-addressed edits; preamble, macros and everything unaddressed stay byte-identical (you compile the source, per ADR-0009)

**Guardrails**
- No-fabrication validator with a repair loop — invented employers, dates, metrics, skills or titles are rejected before anything is rendered
- Round-trip fidelity gate — output is re-parsed and compared to the source (locked identity blocks, headings, structure) before a version can be downloaded
- Coverage analysis — must-have requirements mapped to resume evidence, gaps ranked and shown, never silently invented
- Per-run token cap, daily run/upload caps, monthly budget guard (80% warn → 100% pause), Redis rate limiting, parser timeouts

**Conversation & checking**
- Chat grounded in the resume + latest job description: token streaming, injection screening, scope guard, and “Apply as new version” built on the same validated pipeline
- **ATS Checker** in the sidebar: deterministic parseability score (contact details, standard headings, bullets, dates, word count, format safety) plus keyword coverage when a posting is supplied

**Platform**
- Email/password auth (better-auth), JD library, usage panel, sessions management, account deletion with configurable retention (`RETENTION_DAYS`)
- Idempotency-Key replay for runs, SSE progress streaming, structured logging, Prometheus metrics, CSP/HSTS, Compose stack with healthchecks, backup/restore scripts
- Design system in [`DESIGN.md`](DESIGN.md) — measured dark monochrome, Hanken Grotesk, pill controls, 16px corners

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

# 4. Model endpoint: any OpenAI-compatible /v1 API via LLM_BASE_URL + LLM_API_KEY + model names,
#    or run fully offline/demo with LLM_PROVIDER=fake (scripted replies, no network)
# 5. Run the app
pnpm dev                         # http://localhost:3000

# 6. Or the full stack: MongoDB, Redis, Caddy, and contract application
docker compose -f docker/compose.yml up --build
docker compose -f docker/compose.yml --profile tools run --rm migrate
```

`/api/health` returns `{ status, checks, uptimeSeconds }` and never exposes connection strings.

## 📋 Current status

**MVP feature-complete.** All six roadmap sprints are implemented (see [roadmap](docs/05-delivery/roadmap-and-sprints.md)); what remains is operational: production email sender provisioning (`SMTP_URL` is wired, log transport is the dev default), deploying to a VPS with CD secrets, and the first Compose-level backup drill.

| Area | State |
| --- | --- |
| Formats & fidelity | ✅ DOCX in-place · PDF clone-faithful rebuild · LaTeX line edits — all behind round-trip gates |
| Tailoring pipeline | ✅ LangGraph analyze → propose → validate (repair loop), coverage/gaps persisted, SSE progress, idempotent runs |
| Chat | ✅ Token-streamed, grounded, injection-screened; apply-as-new-version enabled by default |
| ATS Checker | ✅ Deterministic parseability scorecard + JD keyword coverage |
| JD library | ✅ Save/reuse postings; upload DOCX/PDF/TEX/TXT |
| Accounts & safety | ✅ Auth, sessions, deletion; rate limits, daily caps, budget guard, parser timeouts |
| Observability | ✅ Structured logs, `/api/health`, Prometheus `/api/metrics`, request ids |
| Quality | ✅ 282 unit · 15 integration · 9 Playwright e2e — all green in CI |

## 🗂️ Layout

```text
src/
├── app/          # App Router: pages, route handlers (thin)
├── domain/       # pure rules: document model, fidelity, coverage, ATS checks, no-fabrication
├── application/  # use cases, orchestrating ports
├── ports/        # interfaces (rate limiter, parser, renderer, blob store, repositories)
├── adapters/     # implementations (Redis, OOXML, unpdf, LaTeX, filesystem, Prisma 8)
├── pipelines/    # LangGraph tailoring graph
└── lib/          # env, errors, http edge, logger, metrics, utils
prisma/           # data contract + emitted schema.json / schema.d.ts (committed)
docker/           # Dockerfile (incl. migrator stage), compose stack, Caddyfile
tests/            # unit, integration, e2e, fixtures
sample-resumes/   # realistic resume + JD scenarios to try
docs/             # SDLC documentation set
```

Dependency direction is enforced by lint: `domain` imports nothing, `application` imports ports, `adapters` implement ports, `app` stays at the edge.

## 🔐 Configuration

All configuration is validated at boot by [`src/lib/env.ts`](src/lib/env.ts); the app refuses to start on missing or invalid values.

| Variable | Purpose |
| --- | --- |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_ANALYSIS`, `LLM_MODEL_REWRITE` | Any OpenAI-compatible endpoint (local proxy or cloud). `LLM_PROVIDER=fake` runs fully offline with scripted replies. |
| `LLM_MAX_TOKENS_PER_RUN` | Hard per-run token cap (default 120k, sized for reasoning models) |
| `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET` | MongoDB replica set, Redis, session secret |
| `DAILY_RUN_CAP`, `DAILY_UPLOAD_CAP`, `MONTHLY_BUDGET_USD`, `LLM_*_USD_PER_1K` | Usage caps and budget guard (0 budget = guard disabled) |
| `RETENTION_DAYS` | Account-deletion retention window (0 = immediate purge, the tested path) |
| `SMTP_URL`, `MAIL_FROM` | Real mail sending when set; log transport otherwise |
| `FEATURE_CHAT_APPLY` (default `true`), `FEATURE_PDF_OUTPUT` (default `true`), `FEATURE_TEX_COMPILE` (default `false`, source-only by decision), `FEATURE_EMAIL_VERIFICATION` (default `false`) | Feature flags |

> 📌 Prisma 8 (RC) with MongoDB was chosen deliberately (option A, [ADR-0010](docs/03-process/adr/0010-prisma8-mongodb.md)): exact version pins, a committed contract re-emitted in `predev`/`prebuild`, `prisma db update` as an explicit deploy step, and re-verification each sprint. Auth collections stay outside the contract because Prisma 8 puts a strict validator on every modelled collection.

## 🧰 Scripts

| Script | Purpose |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and serve |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint, including module-boundary rules |
| `pnpm format` / `pnpm format:check` | Prettier |
| `pnpm test:unit` | Vitest unit suite (282 tests) |
| `pnpm test:integration` | Real-MongoDB suites (needs `TEST_DATABASE_URL`) |
| `pnpm test:e2e` / `pnpm test:smoke` | Playwright journeys and smoke subset |
| `pnpm verify` | Typecheck + lint + unit tests (must pass before a PR) |
| `pnpm prisma:emit` | Re-emit `prisma/schema.json` + `schema.d.ts` from the contract |
| `pnpm db:update` / `pnpm db:status` | Apply the contract; show the signed contract hash |
| `pnpm llm:smoke` / `pnpm tailor:smoke` | Live-endpoint smoke checks |
| `scripts/backup.sh` / `scripts/restore.sh` | Mongo + artifact backup/restore (see runbook) |
| `node scripts/generate-sample-resumes.mjs` | Regenerate `sample-resumes/` scenarios |

## 📈 Quality gates

| Gate | Command | Enforced |
| --- | --- | --- |
| Types | `pnpm typecheck` | CI |
| Lint + boundaries | `pnpm lint` | CI |
| Formatting | `pnpm format:check` | CI |
| Unit tests (282) | `pnpm test:unit` | CI |
| Integration (15) | `pnpm test:integration` | CI (with `TEST_DATABASE_URL`) |
| E2E journeys (9) | `pnpm test:e2e` | CI |
| Production build | `pnpm build` | CI |
| Dependency audit, secret scan | CI workflow | CI |

## 🤖 AI assistance disclosure

This project was developed with AI assistance. AI coding assistants (OpenCode agents, including
parallel role-based agents for backend, frontend, design, QA and DevOps work) helped draft code,
tests, documentation and design iterations under human direction, and the project owner reviewed
and accepted the results. Key decisions that came from that collaboration are recorded openly in
the [ADRs](docs/03-process/adr/README.md) and [open-decisions log](docs/00-vision/open-decisions.md).

All shipped code is verified by automated quality gates (282 unit tests, 15 integration tests,
9 Playwright journeys, typecheck, lint and production build in CI), and the sample resumes and job
descriptions in [`sample-resumes/`](sample-resumes/) are fictional — no real personal data was used
in development or testing.

## 🔗 Documentation

- [Documentation index](docs/README.md)
- [Design system](DESIGN.md) · [Open decisions](docs/00-vision/open-decisions.md)
- [Roadmap & sprints](docs/05-delivery/roadmap-and-sprints.md) · [Traceability matrix](docs/06-traceability/traceability-matrix.md)
- [SRS](docs/01-requirements/srs.md) · [HLD](docs/02-architecture/hld.md) · [LLD](docs/02-architecture/lld.md)
- [Agile process](docs/03-process/sdlc-agile-process.md) · [DoR/DoD](docs/03-process/ceremonies-dor-dod.md)
- [Test plan](docs/04-quality/test-strategy-and-plan.md) · [Runbook](docs/05-delivery/release-and-ops-runbook.md)
