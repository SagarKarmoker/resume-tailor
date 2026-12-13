# Branching, review and CI/CD

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: DevOps / SRE (agent)_

---

## 🌿 Branching model

Trunk-based development with short-lived branches and a single long-lived `main`.

```mermaid
gitGraph
    accTitle: Trunk Based Flow with Hotfix
    accDescr: Short feature branches merge into main, main deploys automatically, and a tagged hotfix branches from the release commit when production breaks.

    commit id: "v0.1.0"
    branch feat/us-21-docx-parser
    commit id: "parser + tests"
    commit id: "review fixes"
    checkout main
    merge feat/us-21-docx-parser
    commit id: "deploy"
    branch feat/us-45-docx-renderer
    commit id: "renderer"
    checkout main
    merge feat/us-45-docx-renderer
    commit id: "deploy" tag: "v0.2.0"
    branch hotfix/sse-buffering
    commit id: "disable proxy buffering"
    checkout main
    merge hotfix/sse-buffering
    commit id: "deploy" tag: "v0.2.1"
```

| Branch | From | Merges into | Lifetime |
| --- | --- | --- | --- |
| `main` | — | — | Permanent, always deployable |
| `feat/<story-id>-<slug>` | `main` | `main` via squash | ≤ 2 days |
| `fix/<issue-id>-<slug>` | `main` | `main` via squash | ≤ 1 day |
| `hotfix/<slug>` | release tag | `main` via merge commit | ≤ 4 hours |
| `docs/<slug>` | `main` | `main` via squash | ≤ 2 days |

Rules:

- No direct pushes to `main`; branch protection requires a PR, green checks, and one approval.
- Squash merge only, so `main` history is one commit per change.
- Rebase on `main` before requesting review; no merge commits inside feature branches.
- Tags are `vMAJOR.MINOR.PATCH` starting at `v0.1.0` for the MVP[^1], with `v0.x` while the
  product is pre-release.

## ✍️ Commit and PR conventions

Conventional Commits[^2], scoped by module:

```text
feat(renderer): preserve numbering when rewriting DOCX lists
fix(sse): disable proxy buffering for run progress
test(domain): cover claim validator numeric rules
docs(adr): accept ADR-0006 redis rate limiting
chore(ci): cache pnpm store
```

PR requirements:

| Item | Rule |
| --- | --- |
| Title | Conventional Commit format; becomes the squash commit |
| Description | Story/requirement IDs, what changed, how verified, rollback note |
| Size | ≤ 400 changed lines excluding tests, generated code, lockfiles |
| Tests | Included for new behaviour; failing test first for bugs |
| Docs | Updated when contract, data, or behaviour changes |
| Screenshots | Required for UI changes, light and dark |
| Reviewers | One engineer + the owning role; architect for structural changes; security for auth/data paths |
| Labels | `risk:high` triggers a second reviewer and a deploy plan |

## ⚙️ CI pipeline

Every PR runs the same pipeline; `main` additionally deploys.

```mermaid
flowchart LR
    accTitle: CI and Deployment Pipeline
    accDescr: Pull requests run install, static checks, unit and integration tests, build, and security scans; merges to main build images, push to the registry, deploy to the VPS, and verify with smoke tests.

    pr([🔀 Pull request]) --> install["📦 Install (cached)"]
    install --> static["🔍 Typecheck + lint + format"]
    static --> unit["🧪 Unit tests"]
    unit --> integ["🧪 Integration tests<br/>Mongo replica + Redis"]
    integ --> build["🏗️ Build (next build)"]
    build --> scan["🛡️ Dependency + secret scan"]
    scan --> e2e["🌐 E2E on preview build"]
    e2e --> gate{"✅ All green?"}
    gate -->|No| stop["❌ Block merge"]
    gate -->|Yes| merge["🔀 Squash merge to main"]

    merge --> images["📦 Build + push images<br/>GHCR, tagged by SHA"]
    images --> deploy["🚀 Compose pull + up<br/>on VPS"]
    deploy --> migrate["💾 prisma db push<br/>+ index check"]
    migrate --> health["❤️ /api/health wait 60s"]
    health --> smoke["🌐 Critical-path smoke"]
    smoke -->|pass| live["✅ Live"]
    smoke -->|fail| rollback["↩️ Roll back to previous tag"]
```

| Stage | Command (illustrative) | Budget | Blocking |
| --- | --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | 60 s | Yes |
| Static | `pnpm typecheck && pnpm lint && pnpm format:check` | 90 s | Yes |
| Unit | `pnpm test:unit --coverage` | 90 s | Yes (coverage gates) |
| Integration | `pnpm test:integ` | 180 s | Yes |
| Build | `pnpm build` | 120 s | Yes |
| Security | `pnpm audit --audit-level high`, secret scan, container scan | 120 s | Yes (high/critical) |
| E2E | `pnpm test:e2e --project=chromium` on the build output | 300 s | Yes on `main`; smoke subset on PRs |
| Accessibility | `axe` assertions in E2E on core pages | included | Yes on `main` |
| Deploy | workflow `deploy.yml` | 180 s | Yes |

CI total target: **under 10 minutes** on `main`[^3]. Caches: pnpm store, Next build cache,
Playwright browsers.

### Required checks on `main`

`static`, `unit`, `integration`, `build`, `security`, `e2e-smoke`. A red check cannot be
bypassed by an admin merge; the only exception is the documented hotfix path, which still runs
`static`, `unit`, and the smoke subset.

## 🚀 Deployment

| Environment | Purpose | Trigger | URL |
| --- | --- | --- | --- |
| Local | Development | `docker compose up` | `http://localhost:3000` |
| CI | Verification | PR | Ephemeral |
| Production (VPS) | Real users | Merge to `main` + tag | `https://app.<domain>` |

Deployment steps (GitHub Actions over SSH):

1. Build `web` image; tag with `sha-<short>` and `vX.Y.Z`.
2. Push to GHCR.
3. Copy `compose.yml` and `Caddyfile` to the host (config lives in the repo).
4. `docker compose pull web && docker compose up -d --no-deps web`.
5. Run `prisma db push` inside the new container **before** traffic switches, with a pre-flight
   backup and an index diff review.
6. Wait for `/api/health` to report `status: ok` (60 s max, 10 attempts).
7. Run the smoke suite (sign-in fixture, upload DOCX fixture, health, chat ping).
8. On failure: `docker compose up -d --no-deps web` with the previous image tag, then alert.

Migration discipline for MongoDB:

- Schema changes are additive first (add field, dual-read, then clean up later).
- Index creation is reviewed for collection scans and done during low traffic.
- Destructive changes require a backup **and** a written rollback note in the PR.
- `prisma db push` output is captured in the deploy log; drift is checked with `prisma db pull`
  in a CI job on a schedule.

## 🔐 Secrets and configuration

| Secret | Where | Rotation |
| --- | --- | --- |
| `AUTH_SECRET` | Compose `env_file` on the VPS | 180 days or on suspicion |
| `DATABASE_URL`, `REDIS_URL` | Compose `env_file` | On host change |
| `LLM_API_KEY` | Compose `env_file` | Per provider policy (O-5) |
| Mailer credentials | Compose `env_file` | Per provider (O-4) |
| `GHCR_TOKEN` | GitHub Actions secret | 90 days |
| SSH deploy key | GitHub Actions secret | 90 days |

Rules: no secrets in the repo, logs, PR descriptions, or build args; the app validates config at
boot and refuses to start on missing required values.

## 🚩 Feature flags and rollback

| Flag | Purpose | Default |
| --- | --- | --- |
| `FEATURE_CHAT_APPLY` | Chat creating versions (O-10) | `false` |
| `FEATURE_PDF_OUTPUT` | PDF path (O-2) | per decision |
| `FEATURE_TEX_COMPILE` | TeX sidecar rendering (O-3) | `false` |
| `FEATURE_EMAIL_VERIFICATION` | Verification requirement (O-4) | `false` |

Flags are read from environment at boot (no runtime toggle service in MVP). Rollback options in
order of preference: flip a flag → redeploy previous image → restore backup (data incidents
only). Full procedure: [release and ops runbook](../05-delivery/release-and-ops-runbook.md).

## 📊 Pipeline health

| Signal | Target |
| --- | --- |
| CI duration on `main` | ≤ 10 min |
| Flaky test rate | < 2% of runs |
| Deploy success rate | ≥ 95% |
| Rollback frequency | ≤ 1 per sprint |
| Time from merge to live | ≤ 10 min |

## 🔗 References

[^1]: Semantic Versioning. https://semver.org/
[^2]: Conventional Commits. https://www.conventionalcommits.org/
[^3]: GitHub. "Workflow syntax for GitHub Actions." https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
