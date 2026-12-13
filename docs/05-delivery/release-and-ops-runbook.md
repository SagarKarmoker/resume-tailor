# Release and operations runbook

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: DevOps / SRE (agent)_

---

## 🧰 Environments and access

| Environment | Host | Access | Purpose |
| --- | --- | --- | --- |
| Local | Developer machine | `docker compose up` | Development and debugging |
| CI | GitHub runners | Workflow only | Verification, image build |
| Production | One Ubuntu LTS VPS | SSH key + GitHub Actions | Real users |

Required on the VPS before the first deploy: Docker Engine + Compose v2, a deploy user with
docker group membership, the app domain's DNS A record, ports 80/443 open, an artifact volume
location with encryption enabled, `env_file` with mode `600`, and an off-box backup target.

## 🚀 Deploy procedure

1. **Pre-flight:** confirm the merge is on `main`, CI green, and the PR contains a rollback note.
2. **Backup:** trigger a database and artifact snapshot if the release includes a schema or index change.
3. **Build:** workflow builds the `web` image, tags `sha-<short>` and `vX.Y.Z`, pushes to GHCR.
4. **Pull:** `docker compose pull web`.
5. **Apply the contract:** run `pnpm db:update` (or the `migrate` Compose service) before switching traffic, and capture the printed contract hash. The contract is state-based: the command diffs the committed contract against the live database, creates collections, indexes and validators, and signs the database. A destructive diff stops and requires consent flags (`--delete`, `--rename`), so a surprising prompt is a release blocker, not a click-through.
6. **Switch:** `docker compose up -d --no-deps web`.
7. **Health:** poll `GET /api/health` until `status: ok` (60 s, 10 attempts).
8. **Smoke:** run the smoke suite — health, sign-in fixture, upload fixture, download, chat ping.
9. **Verify:** check the deploy dashboard for 5xx and latency over the next 15 minutes.
10. **Record:** append the version, commit range, and result to the changelog below.

```bash
# Deploy steps, executed by .github/workflows/deploy.yml over SSH
docker compose pull web
docker compose --profile tools run --rm migrate
docker compose up -d --no-deps web
for i in $(seq 1 10); do curl -fsS https://app.example.com/api/health && break; sleep 6; done
docker compose exec -T web pnpm test:smoke
```

## ↩️ Rollback

| Situation | Action |
| --- | --- |
| Contract application failed | Keep the previous image running; `pnpm db:status` shows the applied hash. A refused destructive diff is fixed in the contract, not forced on the database. |
| Smoke or health fails | Redeploy the previous image tag: `IMAGE_TAG=v0.2.0 docker compose up -d --no-deps web` |
| Feature misbehaving, data intact | Flip the feature flag (`FEATURE_*`) and restart the container |
| Bad schema/index change | Stop the app, restore the pre-release database snapshot, redeploy the previous tag, then re-apply a corrected change |
| Artifact corruption | Restore the artifact volume from backup; integrity check runs before serving |
| Security incident | Rotate secrets, revoke sessions (`docker compose exec web pnpm tsx scripts/revoke-sessions.ts`), deploy the fix |

Rollback time target: **under 15 minutes**. Every rollback gets a note in the changelog and a
retrospective action.

## 💾 Backup and restore

| Item | Method | Frequency | Retention |
| --- | --- | --- | --- |
| MongoDB | `mongodump --gzip` piped to off-box storage | Daily 02:00 UTC | 14 days |
| Artifact volume | `restic` snapshot to off-box target | Daily 02:30 UTC | 14 days |
| Compose config and `env_file` | Encrypted archive in off-box storage | On change | 90 days |
| Restore drill | Restore latest snapshot into a scratch stack and run integrity checks | Per release | Evidence in the release note |

Restore procedure (drill and real):

1. Provision a scratch directory or host with the same Compose file.
2. Restore the Mongo dump: `mongorestore --gzip --drop --archive=<file>`.
3. Restore the artifact snapshot to `/data/artifacts`.
4. Start the stack, hit `/api/health`, then download one resume and one version.
5. Compare checksums of three sampled artifacts against the database records.
6. Record duration and any failures in the runbook notes.

Backup success is monitored; a stale backup (> 26 h) is a **High** alert.

## Metrics & alerts

`GET /api/metrics` exposes Prometheus text exposition (version 0.0.4) from the in-memory
registry in `src/lib/metrics.ts`. Every route wrapped by `handler()` records method,
normalised path (ids replaced with `:id`, so cardinality stays flat), exact status, and
duration. Counters are per-process and reset on restart — alert on `rate()`, never on the
raw value across a deploy.

| Series | Labels | Meaning |
| --- | --- | --- |
| `app_http_requests_total` | `method`, `path`, `status` | Request count by exact status (class rollups: `status=~"5.."` etc.) |
| `app_http_request_duration_seconds_bucket` | `path`, `le` | Duration histogram, buckets 0.01–5 s plus `+Inf` |
| `app_http_request_duration_seconds_sum` / `_count` | `path` | Histogram sum (seconds) and count |
| `app_uptime_seconds` | — | Seconds since the process started |

**Access.** Set `METRICS_TOKEN` in the server env and scrape with
`Authorization: Bearer <token>`; a missing or wrong token returns the standard `401`
error envelope. If `METRICS_TOKEN` is unset the endpoint is open — restrict it at the
reverse proxy or network layer in that case, never expose it publicly. Responses carry
`Cache-Control: no-store`.

Sample Prometheus alert rules:

```yaml
groups:
  - name: job-hunter
    rules:
      # 5xx rate: page when more than 5% of requests fail over 5 minutes.
      - alert: High5xxRate
        expr: |
          sum(rate(app_http_requests_total{status=~"5.."}[5m]))
          / sum(rate(app_http_requests_total[5m])) > 0.05
        for: 5m
        labels:
          severity: page
        annotations:
          summary: "5xx rate above 5% for {{ $labels.path }}"
      # p95 latency per route: warn when the slowest routes exceed 2.5 s.
      - alert: HighP95Latency
        expr: |
          histogram_quantile(0.95,
            sum(rate(app_http_request_duration_seconds_bucket[5m])) by (le, path)) > 2.5
        for: 10m
        labels:
          severity: ticket
        annotations:
          summary: "p95 latency above 2.5s on {{ $labels.path }}"
```

The monthly budget guard has no metric series yet, so alert on its log signal instead:
when the LLM gateway pauses AI features at 100% of `MONTHLY_BUDGET_USD`, the structured
logs (and the `QUOTA_EXCEEDED` responses it produces) are the signal. Example log query
(adjust the pattern to the exact message the gateway emits when budget pausing lands):

```text
count_over_time({service="job-hunter"} |= "QUOTA_EXCEEDED" [5m]) > 0
```

Treat a sustained budget-paused signal as a cost incident, not an availability one:
check spend before raising the budget.

## Backups

`scripts/backup.sh` takes a timestamped snapshot from the running stack — a gzipped
`mongodump` archive from the `mongo` container and a tarball of `/data/artifacts` from
the `web` container, each with a `.sha256` sidecar — into `./backups/` (next to the
repo root), then deletes dumps older than `RETENTION_DAYS`.

```bash
scripts/backup.sh
RETENTION_DAYS=14 MONGO_DB=job-hunter BACKUP_DIR=/var/backups/job-hunter scripts/backup.sh
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `BACKUP_DIR` | `<repo>/backups` | Where dumps land |
| `MONGO_DB` | `job-hunter` | Database name passed to `mongodump` |
| `RETENTION_DAYS` | `7` | Delete dumps older than this many days |

The retention period itself is still an open decision (**O-9**); the script's default
is a placeholder, not a policy. The stack must be up (`docker compose up -d`), and the
output must be copied off-box — a backup on the same host is not a backup.

Restore sketch (drill or real):

```bash
# 1. Database: drop and reload the archive into the (scratch) mongo container.
docker compose exec -T mongo mongorestore --gzip --drop --archive < job-hunter-backup-<stamp>-mongo.gz
# 2. Artifacts: untar into the web container's artifact directory.
docker compose exec -T web tar -xzf - -C /data/artifacts < job-hunter-backup-<stamp>-artifacts.tgz
# 3. Verify sidecars first: sha256sum -c job-hunter-backup-<stamp>.sha256
```

Then start the stack, hit `/api/health`, download one resume and one version, and
compare a few artifact checksums against the database records (see *Backup and
restore* above).

> **TODO (Sprint 6 exit):** run a timed restore drill from `scripts/backup.sh` output
> into a scratch stack and record the duration and failures here. Until that drill
> passes, backups are unproven.

### Restore drill

`scripts/restore.sh` is the counterpart of `scripts/backup.sh`. It refuses to run without
`CONFIRM_RESTORE=yes`, verifies the `.sha256` sidecar when present (and refuses when the
sidecar exists but `sha256sum` is unavailable), restores the database with
`mongorestore --gzip --drop` into the `mongo` container, and untars the artifacts into
`/data/artifacts` in the `web` container. It stops and starts nothing. `--drop` replaces
the restored collections, and untarring writes over existing artifact files without
deleting files that are absent from the tarball — clear `/data/artifacts` first for a
pristine restore.

```bash
CONFIRM_RESTORE=yes scripts/restore.sh 20261213T020000Z            # bare stamp
CONFIRM_RESTORE=yes scripts/restore.sh job-hunter-backup-20261213T020000Z
CONFIRM_RESTORE=yes scripts/restore.sh /var/backups/job-hunter     # newest dump in the dir
CONFIRM_RESTORE=yes BACKUP_DIR=/var/backups/job-hunter scripts/restore.sh 20261213T020000Z
```

Drill log — one row per drill, filled in when the drill actually runs:

| Date (UTC) | Operator | Backup stamp | Target stack | Duration | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-13 | agent (local) | manual `mongodump --archive --gzip` of `job-hunter` | scratch DB `jobhunter_drill` on standalone `jh-mongo` | ~10 s restore | ✅ Pass | 171 documents restored, 0 failed; per-collection counts identical to source (users 31, resumes 18, versions 6, runs 9, threads 10, messages 20, usage_daily 17, sessions 29, accounts 31). Artifacts tarred (112 entries). Scratch DB dropped after verification. Caveat: this drill used the standalone local Mongo, not the Compose `mongo`/`web` services `scripts/backup.sh`/`restore.sh` target — first on-host drill still TODO before release. |

## Load smoke & capacity notes

`scripts/load-test.mjs` is a zero-dependency Node smoke script (no k6 needed for a first
signal): concurrent `fetch` loops alternating `/api/health` and `/` against a running
server, with a 10-request warmup that is excluded from all numbers. An error is a thrown
fetch or an HTTP 5xx; the script exits 1 if any error occurred.

```bash
node scripts/load-test.mjs
LOAD_BASE_URL=https://app.example.com LOAD_CONCURRENCY=50 LOAD_REQUESTS=1000 node scripts/load-test.mjs
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `LOAD_BASE_URL` | `http://127.0.0.1:3000` | Server under test |
| `LOAD_CONCURRENCY` | `10` | In-flight requests (workers) |
| `LOAD_REQUESTS` | `200` | Total measured requests (warmup excluded) |
| `LOAD_TIMEOUT_MS` | `15000` | Per-request timeout |

Output: count, errors, status tally, p50/p95/p99/max latency, req/s, and a per-path
breakdown. This is a smoke signal only — the release gate remains TC-LOAD-01 (k6,
100 concurrent users, NFR-01/NFR-02 budgets).

**Local run, 2026-12-13** (dev server via `pnpm dev` with `LLM_PROVIDER=fake` on a shared
sandbox host — not the production build or the Compose stack, so treat the numbers as a
lower-bound sanity check, not capacity evidence): base `http://127.0.0.1:3000`,
concurrency 10, 200 measured requests → 0 errors, all responses 200; p50 150.9 ms,
p95 193.7 ms, p99 210.8 ms, max 258.8 ms; 67.0 req/s. Per path: `/api/health` p95
150.2 ms, `/` p95 206.2 ms. Re-run against `pnpm start` (or the release image) on the
target VPS class before drawing conclusions.

Bottleneck notes from the code, for capacity planning:

- **Long-lived SSE run streams dominate connection occupancy.** A tailoring run holds its
  connection for the whole pipeline (analysis + rewrite + up to two repair passes; each
  provider call may take up to `LLM_TIMEOUT_MS`, default 60 s; NFR-01 budgets full-run
  p95 ≤ 90 s). Concurrent runs, not page reads, are what fill the server.
- **Per-run LLM latency is provider-side and dominates wall time.** The web tier spends
  most of a run waiting on the model; the local bottlenecks are parse/render CPU and
  memory while a run is in flight.
- **Parsing is CPU-bound** (DOCX/PDF extraction, NFR-01 p95 ≤ 10 s for ≤ 10 pages) and
  runs on the same host as everything else in the single-VPS Compose deploy
  (`web` + `mongo` + `redis` + `caddy`), so host CPU/RAM is the ceiling.
- Sessions and rate limits are externalised (stateless web tier, NFR-02), and the
  reference sizing baseline is **100 concurrent users per VPS with no >2× latency
  degradation**. Watch active SSE connections, per-route p95 on the page/health routes
  via `/api/metrics` (run routes will legitimately exceed read budgets), container
  memory during parallel parses/renders, and artifact-volume growth (purge job).

## 🚨 Incident response

| Severity | Definition | Response | Communication |
| --- | --- | --- | --- |
| S1 | Service down, data exposure, fabricated output downloadable | Immediate, all agents on it | Status note within 30 min; owner notified |
| S2 | Core journey broken for some users | Within 1 hour | Status note within 2 hours |
| S3 | Degraded quality or single-feature failure | Next working block | Ticket in backlog |
| S4 | Cosmetic | Backlog | — |

### First 15 minutes

1. **Acknowledge** the alert; note the time and the signal that fired.
2. **Classify** severity using the table above.
3. **Stabilise** before diagnosing: roll back, flip a flag, or pause AI features
   (`FEATURE_AI_PAUSED=true`) depending on the failure.
4. **Preserve evidence:** copy relevant logs and metric screenshots before restarting containers.
5. **Inform** the owner for S1/S2 with impact, current state, and next update time.
6. **Record** a timeline in the incident note; a post-incident review is due within 48 h for S1.

### Common failures

| Symptom | Likely cause | First checks | Fix |
| --- | --- | --- | --- |
| 502 from Caddy | Web container down or restarting | `docker compose ps`, web logs | Restart; check memory limit and OOM |
| Health `db: fail` | Mongo not running or replica set not initiated | `docker compose logs mongo`, `rs.status()` | Initiate the replica set, restart app |
| Runs fail with `MODEL_UNAVAILABLE` | Provider outage, wrong key, timeout | `llm_calls` error codes, provider status | Wait and retry; rotate key if auth error |
| Chat tokens arrive in bursts at the end | Proxy buffering | Check `X-Accel-Buffering` and Caddy config | Disable buffering for `/api/*/events` and chat routes |
| 429 storms | Limiter key collision or clock skew | `rate_limit_rejections_total` by route | Flush the affected key, check host clock (NTP) |
| AI endpoints return `LIMIT_UNAVAILABLE` | Redis down | `redis-cli ping`, container status | Restart Redis; AI fails closed by design |
| Disk > 80% | Artifacts not purged, backups on the same volume | `du -sh /data/artifacts`, backup logs | Run purge job, move backups off-box |
| LaTeX download missing after approval of server compile | TeX sidecar not configured or failing | sidecar logs, `FEATURE_TEX_COMPILE` | Flip the flag off; ship `.tex` only |
| PDF download mismatch | Conversion fallback triggered | `render_fallback_total` labels | Expected; verify the warning is shown |
| Login loops | Cookie domain or HTTPS misconfiguration | Browser devtools, Caddy config | Fix domain/secure cookie settings |

## ⏰ Scheduled jobs

| Job | Schedule | Failure behaviour |
| --- | --- | --- |
| Backup (Mongo + artifacts) | Daily 02:00 / 02:30 UTC | Alert; retry once |
| Artifact purge (deleted records) | Hourly | Retry with backoff; alert after 2 failures |
| Session expiry sweep | Hourly | Log only |
| Artifact integrity sample (1%) | Nightly | Report count; alert on any mismatch |
| Cost aggregation | Hourly | Log only |
| Dependency and image scan | Weekly | Ticket with findings |

## 🔄 Routine operations

| Task | Cadence | Owner |
| --- | --- | --- |
| Dependency upgrades (patch) | Weekly, batched | Backend |
| Major upgrades (Next, Prisma, LangGraph, better-auth) | Per quarter or on security need | Architect + Backend |
| Secret rotation | Per schedule in [branching and CI/CD](../03-process/branching-ci-cd.md) | DevOps |
| Certificate renewal | Automatic via Caddy; verify monthly | DevOps |
| Restore drill | Per release | DevOps |
| Capacity review | Monthly | DevOps + Architect |
| Log retention check | Monthly | DevOps |

## 📝 Changelog and release notes

Release notes follow Keep a Changelog[^1] and Semantic Versioning[^2], generated from
Conventional Commits since the last tag, with a hand-written summary.

```markdown
## [v0.2.0] — 2027-02-08
### Added
- DOCX in-place renderer with structural fallback (ADR-0003)
### Changed
- Run progress now streams per node
### Fixed
- SSE buffering behind the reverse proxy
### Operational
- Backup drill passed in 11 minutes
```

| Field | Required |
| --- | --- |
| Version and date | Yes |
| User-visible changes | Yes |
| Operational notes (migration, flag, capacity) | When applicable |
| Known limitations | When applicable |
| Rollback target | Yes |

## 🧯 Maintenance window

Announce 48 h ahead in the product banner. Window: ≤ 30 minutes, outside 08:00–22:00 UTC on
weekdays. Steps: enable maintenance page, snapshot, deploy, verify, disable page. Target
availability calculation excludes announced maintenance (SLO review records the exclusion).

## 📍 Post-incident review

Within 48 h for S1, one week for S2. Output: timeline, contributing factors, what worked, one
prevention action with an owner and a test that would have caught it. Actions enter the backlog,
not a document appendix.

## 🔗 References

[^1]: Keep a Changelog. https://keepachangelog.com/
[^2]: Semantic Versioning. https://semver.org/
