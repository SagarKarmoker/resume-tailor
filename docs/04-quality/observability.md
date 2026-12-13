# Observability

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: DevOps / SRE (agent)_

---

## 🎯 Principles

1. **One request ID end to end** — HTTP request, pipeline node, model call, and artifact write
   share a correlation ID that is returned to the client on errors.
2. **No content in telemetry** — no resume text, prompt text, message content, tokens, or email
   addresses. IDs, sizes, durations, and code names only.
3. **Every SLO has a signal and an alert** — if a metric has no alert, it is a dashboard, not a
   guarantee.
4. **Model calls are first-class** — latency, token counts, cost, and failure codes per node.

## 📝 Logs

Structured JSON via pino (10.4.0), one line per event.

```json
{
  "level": "info",
  "time": "2026-12-13T10:07:04.118Z",
  "requestId": "req_01HX9Z…",
  "userId": "66f1a2c3d4e5f6a7b8c9d0e1",
  "route": "POST /api/runs",
  "status": 202,
  "durationMs": 84,
  "runId": "66f3aa…",
  "msg": "run started"
}
```

| Field | Rule |
| --- | --- |
| `requestId` | Generated at the edge, propagated to nodes and adapters |
| `userId` | ObjectId only; never the email |
| `route` | Method + path template, not the concrete URL |
| `status`, `durationMs` | Always present on request completion |
| `code` | Stable error code from the [API contract](../02-architecture/api-contract.md) |
| `node` | Pipeline node name for model and validation events |
| `msg` | Static, searchable text; no interpolated user content |

Redaction: a pino serializer strips keys matching `password`, `token`, `authorization`, `cookie`,
`content`, `prompt`, `resumeText`, `jobDescription`, `email`. Unknown objects are serialised
by allow-list, not by spreading the input.

Log levels: `error` for handled failures that affect a user, `warn` for degraded states
(rate-limit bursts, fallback renderer), `info` for lifecycle events, `debug` off in production.

Retention: 30 days hot, 90 days cold.

## 📊 Metrics

### HTTP (RED)

| Metric | Type | Labels |
| --- | --- | --- |
| `http_requests_total` | counter | `route`, `method`, `status_class` |
| `http_request_duration_seconds` | histogram | `route`, `method` |
| `http_errors_total` | counter | `route`, `code` |
| `sse_connections_active` | gauge | `stream` (`run`, `chat`) |
| `sse_disconnects_total` | counter | `stream`, `phase` |

### Pipeline (USE + AI)

| Metric | Type | Labels |
| --- | --- | --- |
| `pipeline_runs_total` | counter | `status` |
| `pipeline_run_duration_seconds` | histogram | `format`, `outcome` |
| `pipeline_node_duration_seconds` | histogram | `node` |
| `pipeline_node_failures_total` | counter | `node`, `code` |
| `llm_tokens_total` | counter | `node`, `direction` (`in`/`out`) |
| `llm_cost_usd_total` | counter | `node`, `model` |
| `claim_violations_total` | counter | `rule` |
| `render_fallback_total` | counter | `format`, `reason` |
| `fidelity_check_total` | counter | `format`, `result` |
| `fidelity_score` | histogram | `format` |

### Platform

| Metric | Type | Labels |
| --- | --- | --- |
| `rate_limit_rejections_total` | counter | `route` |
| `rate_limiter_available` | gauge | — |
| `artifact_bytes_total` | counter | `kind` (`source`/`version`) |
| `artifact_integrity_failures_total` | counter | `kind` |
| `purge_jobs_total` | counter | `result` |
| `budget_guard_state` | gauge | `scope` (`monthly`) |
| `backup_last_success_timestamp` | gauge | — |

### Business signals (from the data model, not synthesized)

| Metric | Source |
| --- | --- |
| Activation, time to first download | `tailoring_runs` + `resume_versions` events |
| Parse success rate | `resumes.parse_status` |
| Fidelity pass rate | `resume_versions.validation_status` |
| Chat adoption | `chat_messages` |
| Cost per run | `llm_calls` ledger |

## 🔍 Traces

One trace per HTTP request, spans for: `auth.getSession`, `limiter.check`, `repository.*`,
`blob.put/get`, `pipeline.node`, `llm.request`, `renderer.render`, `fidelity.check`.
Model spans carry `provider`, `model`, `tokens`, `cost_usd`, and `prompt_version` — never content.

Sampling: 100% of errors and slow requests (> 1 s), 10% of successful requests, 100% of pipeline
runs (they are expensive and few). Trace export happens over OTLP to a collector running in the
Compose stack; losing the collector must not affect request handling (async export, bounded queue).

## 📈 Dashboards

| Dashboard | Panels |
| --- | --- |
| **Service health** | Request rate, 5xx rate, p50/p95/p99 latency, active SSE connections, health status |
| **Pipeline** | Runs by status, run duration by format, node durations, claim violations, fallbacks |
| **Quality** | Fidelity pass rate by format, `INVALID` versions, parse failures by reason |
| **Cost** | Tokens and USD per node/day, cost per run, budget burn, guard state |
| **Limits** | 429 rate by route, limiter availability, daily caps hit |
| **Data** | Artifact volume growth, purge results, backup age, integrity failures |

## 🎯 SLOs and error budgets

| SLO | Target (rolling 28 days) | SLI | Error budget |
| --- | --- | --- | --- |
| Availability | 99.5% of non-5xx responses | `1 - (5xx / total)` | ~3.6 h/month |
| Latency (API reads) | p95 ≤ 400 ms | histogram | 5% of requests |
| Latency (first chat token) | p95 ≤ 2 s | `chat_first_token_seconds` | 5% of streams |
| Run success | ≥ 97% of started runs succeed | `runs_total{status="SUCCEEDED"}` | 3% |
| Fidelity | ≥ 95% DOCX / 90% LaTeX / 80% PDF versions `VALID` | `fidelity_check_total` | per format |
| No fabricated bytes | 0 versions with unresolved violations | `claim_violations_total` at output | zero tolerance |

Zero-tolerance SLOs are not "budgets": any occurrence is an incident, not a burn rate.

## 🚨 Alerts

| Alert | Condition | Severity | First action |
| --- | --- | --- | --- |
| Service down | `/api/health` failing 2 min | Critical | Check container, logs, disk |
| 5xx rate | > 2% for 5 min | Critical | Inspect error codes and recent deploy |
| Latency regression | p95 > 2× budget for 10 min | High | Check DB, model latency, CPU |
| Run failure spike | > 5% failed runs in 15 min | High | Inspect node failures, provider status |
| Fabrication leak | any output violation | Critical | Disable downloads for affected versions, incident |
| Fidelity regression | pass rate below SLO for 1 day | High | Run golden corpus, check renderer change |
| Rate-limit storm | > 5% of legitimate traffic 429 for 15 min | Medium | Verify limiter keys and clock |
| Limiter unavailable | `rate_limiter_available = 0` for 2 min | High | AI endpoints are closed; restore Redis |
| Budget guard | 80% warning, 100% pause | High | Notify owner, decide on cap/model |
| Disk usage | > 80% of artifact volume | High | Prune, extend volume, check purge |
| Backup stale | last success > 26 h | High | Run backup manually, inspect job |
| Purge failure | 2 consecutive failures | Medium | Re-run, inspect artifact permissions |
| Certificate expiry | < 14 days | Medium | Check Caddy renewal |

Alert routing: a single notification channel for MVP (email or webhook to the SRE agent), with
Critical alerts repeated after 15 minutes until acknowledged. Each alert links to the relevant
runbook section.

## ❤️ Health checks

`GET /api/health` returns:

```json
{
  "status": "ok",
  "checks": { "db": "ok", "cache": "ok", "model": "configured", "mailer": "disabled", "storage": "ok" },
  "version": "v0.2.1",
  "uptimeSeconds": 18422
}
```

- `status` is `ok` only when `db` and `storage` are healthy; `cache` degraded returns `degraded`.
- No configuration values, connection strings, or error text are exposed.
- The deploy pipeline polls it for 60 s; monitoring polls every 30 s.

## 💰 Cost observability

| Signal | Purpose |
| --- | --- |
| `llm_cost_usd_total` per node/day | Detect a prompt regression that inflates tokens |
| Cost per successful run | Compare against NFR-13 |
| Token histogram per node | Spot prompt bloat and truncation |
| `budget_guard_state` | Visibility before the hard stop |

Cost alerts fire at 50%, 80%, and 100% of the monthly budget from O-5 (0 = uncapped while free).

## 📍 Operational reviews

| Cadence | Review |
| --- | --- |
| Daily (async) | Error budget status, alert digest, cost yesterday |
| Weekly | p95 trends, top error codes, limiter rejections |
| Per release | Fidelity and fabrication metrics from the evaluation harness |
| Per sprint | SLO review with the PO; adjust thresholds only with an ADR-style note |
