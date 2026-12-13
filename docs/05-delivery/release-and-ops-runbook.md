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
