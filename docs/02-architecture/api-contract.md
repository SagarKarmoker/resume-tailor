# API contract

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Solution Architect (agent)_

---

Base path: `/api`. All routes require a session cookie unless marked public. All JSON bodies
are parsed with Zod; unknown keys are rejected. Responses are UTF-8 JSON except streaming
routes, which return `text/event-stream`.

## 📋 Endpoint index

| Method | Path | Purpose | Auth | Limits |
| --- | --- | --- | --- | --- |
| `*` | `/api/auth/[...all]` | better-auth handler (sign-up, sign-in, reset, session) | Public | 10/min per IP |
| `GET` | `/api/health` | Liveness and dependency readiness | Public | 60/min per IP |
| `GET` | `/api/me` | Current user, plan flag, usage summary | Session | — |
| `DELETE` | `/api/me` | Delete account and data | Session | 3/hour |
| `POST` | `/api/resumes` | Upload a resume (multipart) | Session | 10/min |
| `GET` | `/api/resumes` | List resumes | Session | — |
| `GET` | `/api/resumes/{id}` | Resume detail with parse warnings | Session | — |
| `PATCH` | `/api/resumes/{id}` | Rename label | Session | — |
| `DELETE` | `/api/resumes/{id}` | Delete resume and dependants | Session | — |
| `GET` | `/api/resumes/{id}/source` | Download original artifact | Session | 30/min |
| `POST` | `/api/job-descriptions` | Create JD from pasted text | Session | 20/min |
| `GET` | `/api/job-descriptions` | List JDs | Session | — |
| `GET` | `/api/job-descriptions/{id}` | JD detail with requirements | Session | — |
| `DELETE` | `/api/job-descriptions/{id}` | Delete JD | Session | — |
| `POST` | `/api/runs` | Start a tailoring run | Session | **10/min**, daily cap |
| `GET` | `/api/runs` | List runs | Session | — |
| `GET` | `/api/runs/{id}` | Run status, analysis, changes | Session | — |
| `GET` | `/api/runs/{id}/events` | SSE progress stream | Session | 10/min |
| `POST` | `/api/runs/{id}/cancel` | Cancel a running run | Session | — |
| `GET` | `/api/versions/{id}/download` | Download generated artifact | Session | 30/min |
| `DELETE` | `/api/versions/{id}` | Delete a version | Session | — |
| `POST` | `/api/threads` | Create chat thread | Session | 20/min |
| `GET` | `/api/threads` | List threads | Session | — |
| `GET` | `/api/threads/{id}` | Thread with messages (cursor) | Session | — |
| `POST` | `/api/threads/{id}/messages` | Send message, SSE reply | Session | **10/min** |
| `PATCH` | `/api/threads/{id}` | Rename thread | Session | — |
| `DELETE` | `/api/threads/{id}` | Delete thread | Session | — |

> 📌 "10/min" is the SRS limit `R-80`. Whether other routes are additionally AI-limited is
> **O-11**; the table shows the narrow reading.

## 📥 Upload a resume

```http
POST /api/resumes
Content-Type: multipart/form-data; boundary=...
```

| Field | Type | Rules |
| --- | --- | --- |
| `file` | file | Required; ≤ 10 MB; magic bytes DOCX/PDF/TEX |
| `label` | string | Optional, ≤ 80 chars; defaults to file name without extension |

```json
// 201 Created
{
  "resume": {
    "id": "66f1a2c3d4e5f6a7b8c9d0e1",
    "label": "Senior Backend — 2026",
    "sourceFormat": "DOCX",
    "fidelityClass": "HIGH",
    "parseStatus": "PARSED",
    "sizeBytes": 48213,
    "sha256": "9b2c…",
    "pageCount": 2,
    "warnings": [],
    "createdAt": "2026-12-13T10:04:11.482Z"
  }
}
```

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED` | Missing file or oversized label |
| 409 | `QUOTA_EXCEEDED` | Resume count or storage cap |
| 413 | `VALIDATION_FAILED` | File above 10 MB |
| 415 | `UNSUPPORTED_FORMAT` | Magic bytes not allowed |
| 422 | `PARSE_FAILED` | Parser could not produce a usable document |

Duplicate detection: if `sha256` already exists for the user, the response is `200` with the
existing resume and `"duplicate": true`, so the UI can offer reuse instead of double storage.

## 🧠 Start a tailoring run

```json
// POST /api/runs
{
  "resumeId": "66f1…",
  "jobDescriptionId": "66f2…",
  "instructions": "Emphasise platform reliability work",
  "promptVersion": "v1"
}
```

```json
// 202 Accepted
{
  "run": {
    "id": "66f3…",
    "status": "RUNNING",
    "resumeId": "66f1…",
    "jobDescriptionId": "66f2…",
    "promptVersion": "v1",
    "startedAt": "2026-12-13T10:07:02.031Z",
    "reused": false
  }
}
```

| Status | Code | When |
| --- | --- | --- |
| 404 | `NOT_FOUND` | Resume or JD not owned by the user |
| 409 | `RUN_CONFLICT` | Another run is active (`R-84`) |
| 409 | `QUOTA_EXCEEDED` | Daily run cap reached (`R-81`) |
| 422 | `PARSE_FAILED` | Resume is not in `PARSED` state |
| 429 | `LIMIT_EXCEEDED` | More than 10 requests/minute |
| 502 | `MODEL_OUTPUT_INVALID` | Model produced unusable JSON, or could not pass the fact checks within two repairs |
| 503 | `MODEL_UNAVAILABLE` | Provider unreachable at start |

Idempotency: the client may send `Idempotency-Key`. Replaying the same key within 10 minutes
returns the original run instead of a second one.

> 📌 **As built (2026-12-13):** `POST /api/runs` has two shapes. With `Accept: text/event-stream`
> it streams `progress` events (one per stage: `load_source`, `parse`, `analyze`, `propose`,
> `validate`, `repair`, `render`, `round_trip`, `store`), a `: ping` heartbeat every 15 s, and
> exactly one terminal `done` (carrying the same body as the JSON response, plus `pct: 100`) or
> `error` event. Without that header it stays synchronous and returns the completed run, the
> version and the accepted changes as `201`. Both paths respect the 10 req/min AI limit.
>
> Streaming on the same request keeps the run and its progress in one lifecycle; a separate
> `GET /api/runs/{id}/events` for reconnects arrives with background execution. `Idempotency-Key`
> replay, `GET /api/runs/:id` and the cancellation route are still pending.

## 📡 Streaming events

Both `/runs/{id}/events` and `/threads/{id}/messages` use the same envelope:

```text
event: progress
data: {"node":"extract_requirements","message":"Reading the job description","pct":25}

event: token
data: {"delta":"Your "}

event: warning
data: {"code":"PAGE_GROWTH","message":"Output grew by one page"}

event: done
data: {"versionId":"66f4…","tokens":{"in":8123,"out":2104}}

event: error
data: {"code":"MODEL_UNAVAILABLE","message":"Retry in a moment","requestId":"req_01HX…"}
```

| Event | Required fields | Notes |
| --- | --- | --- |
| `progress` | `node`, `message`, `pct` (0–100) | At least one per pipeline node |
| `token` | `delta` | Incremental text, may split mid-word |
| `analysis` | `coverage`, `gaps` | Emitted once after analysis completes |
| `warning` | `code`, `message` | Non-fatal; the run may still succeed |
| `done` | `versionId` (runs) or `messageId` (chat), `tokens` | Terminal success |
| `error` | `code`, `message`, `requestId` | Terminal failure; no `done` follows |

Contract rules:

- Every stream ends with exactly one terminal event (`done` or `error`).
- The server sends a comment heartbeat (`: ping`) every 15 s so proxies keep the connection.
- A client disconnect aborts the upstream model request within 5 s.
- No resume text, prompt text, or token counts beyond the summary appears in events.

## 💬 Chat message

```json
// POST /api/threads/{id}/messages
{ "content": "Make the summary sound less generic", "clientMessageId": "local-42" }
```

The response is `text/event-stream` with `token` deltas, then `done` containing the assistant
`messageId`. `clientMessageId` makes retries idempotent: a repeat returns the already-persisted
turn instead of generating again.

## 🔢 Rate limit semantics

| Header | Meaning |
| --- | --- |
| `RateLimit-Limit` | Requests allowed in the window (10) |
| `RateLimit-Remaining` | Requests left in the current window |
| `RateLimit-Reset` | Seconds until the window resets |
| `Retry-After` | Present on `429`; seconds to wait |

Headers follow the IETF `RateLimit` header field draft[^1] so clients can read them without a
custom protocol. Limits are per authenticated user (O-11); unauthenticated auth endpoints are
limited per IP plus email.

```json
// 429 Too Many Requests
{
  "error": {
    "code": "LIMIT_EXCEEDED",
    "message": "You have reached the request limit. Try again in 6 seconds.",
    "details": { "limit": 10, "windowSeconds": 60, "retryAfterSeconds": 6 },
    "requestId": "req_01HX…"
  }
}
```

## 📄 Pagination and filtering

| Route | Query | Default |
| --- | --- | --- |
| `GET /api/resumes` | `limit` (1–50), `cursor` | 20, newest first |
| `GET /api/runs` | `resumeId`, `status`, `limit`, `cursor` | 20 |
| `GET /api/threads` | `limit`, `cursor` | 20 by `lastMessageAt` |
| `GET /api/threads/{id}` | `limit`, `before` | 50 messages, oldest-last |

Cursors are opaque, base64url-encoded `(createdAt, id)` pairs. No offset pagination.

## 🔐 Authorisation rules

1. Resource lookups always filter by `userId`; a foreign ID yields `404`.
2. `GET /api/health` returns only `{ status, checks: { db, cache, model, mailer } }` — no
   versions, no configuration values, no error strings.
3. Downloads stream through the handler; there are no public artifact URLs.
4. `DELETE /api/me` requires `{ "confirm": "delete my account" }` and revokes sessions
   before returning `202`.

## 🔢 Versioning

The contract is versioned by path once a breaking change is needed (`/api/v2`). Additive
changes (new fields, new event types) do not bump the version; clients must ignore unknown
event types and fields.

## 🔗 References

[^1]: IETF. "RateLimit header fields for HTTP (draft)." https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/
