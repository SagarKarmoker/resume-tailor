# Security and privacy

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Security Reviewer (agent)_

---

Resumes contain direct identifiers and employment history — **special-category-adjacent personal
data** in practice, even where the law does not classify it that way. The design assumes the
data is sensitive by default.

## 🔐 Assets and trust boundaries

```mermaid
flowchart TB
    accTitle: Trust Boundaries
    accDescr: Browser traffic crosses the public boundary into Caddy and the app; the app crosses a data boundary to MongoDB, Redis, and the artifact volume; document text crosses a third boundary when sent to the model provider.

    subgraph pub ["🌐 Untrusted"]
        browser["👤 Browser"]
        uploads["📄 Uploaded resume bytes"]
        jd["📋 Pasted job description"]
    end

    subgraph edge ["🛡️ Public edge"]
        caddy["🚦 Caddy TLS"]
        app["🖥️ Next.js app<br/>auth, validation, limits"]
    end

    subgraph data ["🔒 Private network"]
        mongo["💾 MongoDB"]
        redis["🛡️ Redis"]
        vol["📦 Artifact volume"]
    end

    subgraph third ["☁️ Third party"]
        model["🧠 Model provider"]
        mail["📧 Email sender"]
    end

    browser --> caddy --> app
    uploads --> app
    jd --> app
    app --> mongo
    app --> redis
    app --> vol
    app -->|"minimum text only"| model
    app -->|"address only"| mail
```

| Asset | Confidentiality | Integrity | Availability |
| --- | --- | --- | --- |
| Resume artifacts (originals, versions) | High | High | Medium |
| Parsed documents and diffs | High | High | Medium |
| Chat transcripts | High | Medium | Low |
| Credentials and sessions | Critical | Critical | High |
| Model prompts containing resume text | High | Medium | — |
| Usage and cost records | Low | High | Low |
| Audit events | Medium | High | Medium |

## 🎯 Threat model (STRIDE)

| Threat | Scenario | Control | Requirement |
| --- | --- | --- | --- |
| **Spoofing** | Credential stuffing, session theft | 12-character minimum, generic errors, 5/min auth limit per IP (Redis per-email pending), httpOnly+Secure cookies, revocation on password change | R-01, R-02, R-06, R-09 |
| **Tampering** | User edits another user's resume or version via ID guess | ObjectId plus mandatory `userId` filter on every query; foreign IDs return `404` | R-07 |
| **Tampering** | Artifact mutated on disk | SHA-256 verified on read; immutable source artifact; write-then-rename | NFR-08 |
| **Repudiation** | User denies deleting data | Audit events without PII for auth and deletion actions | R-08 |
| **Information disclosure** | PII or prompt text in logs | pino redaction allow-list; no prompt/resume logging; request IDs only | NFR-05, NFR-10 |
| **Information disclosure** | Direct artifact URL leaks a file | No static file serving; downloads go through authorised handlers | R-51, NFR-05 |
| **Information disclosure** | Model provider retains data | Minimum-necessary payloads, provider terms reviewed before launch (O-5) | NFR-05 |
| **Denial of service** | Loop of runs burns budget | 10/min limiter, daily cap, monthly budget guard, one active run per user | R-80, R-81, R-83, R-84 |
| **Elevation of privilege** | Prompt injection makes the model exfiltrate other data | Documents framed as data; model receives only the current user's context; no tool access to storage | R-76 |
| **Elevation of privilege** | Malicious DOCX (macro, zip bomb, XXE) | Magic-byte check, macro/encryption rejection, decompression limits, parser sandbox with timeout | R-16, R-18 |
| **Supply chain** | Compromised dependency or image | Lockfile, audit gate, pinned image digests, minimal images, no postinstall scripts from unknown packages | NFR-04 |

## 🔐 Controls by layer

### Authentication and session

- better-auth handles hashing and session issuance; no custom credential code (ADR-0007).
- Cookies: `httpOnly`, `Secure`, `SameSite=Lax`; origin check on all mutating routes.
- Session lifetime 7 days, rolling; password change revokes other sessions.
- Authorisation is enforced in the data layer by including `userId` in filters, not by
  fetch-then-check.

### Input handling

| Input | Validation |
| --- | --- |
| Upload | Size ≤ 10 MB, magic bytes, MIME allow-list, macro/encryption rejection, zip entry count and uncompressed-size caps |
| Job description | 50–20,000 chars, control characters stripped, HTML not rendered |
| Chat message | ≤ 4,000 chars, rate limited, no HTML rendering |
| Path/ID params | ObjectId shape validated; ownership checked |
| Model output | Zod schema; unknown fields rejected; text length caps |

### Output handling

- React escaping by default; no `dangerouslySetInnerHTML` for user or model content.
- Downloaded files are served with `Content-Disposition: attachment` and a sanitised filename.
- CSP restricts scripts to self and Next's hashed runtime; frames and objects are blocked.
- Security headers: HSTS (1 year), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimal.

### Secrets

| Rule | Detail |
| --- | --- |
| Storage | Host `env_file` mode `600`, never in the repo or image |
| Access | Only the web container; not passed to the TeX/PDF sidecars |
| Rotation | Auth secret 180 days; provider keys per vendor policy; documented in the runbook |
| Failure | App refuses to boot on missing required secrets |
| Leak response | Rotate immediately, invalidate sessions, review `llm_calls` for cost anomalies |

### Model-specific risks

| Risk | Mitigation |
| --- | --- |
| Prompt injection from resume or JD text | Data-delimited context, explicit system policy, `screen_input`, refusal logging |
| Fabrication | Deterministic claim validator with a repair loop; run fails rather than shipping unsupported claims |
| Cross-user leakage | Context assembled only from the requesting user's records; no shared cache keyed without `userId` |
| Cost abuse | Rate limit, daily cap, per-run token ceiling, monthly guard |
| Output used as advice | Product copy states the output is a draft requiring user review; no hiring-outcome claims |

## 🗂️ Privacy and data lifecycle

### PII inventory

| Data | Purpose | Storage | Retention |
| --- | --- | --- | --- |
| Email address | Account, notifications | MongoDB `user` | Until account deletion |
| Password hash | Authentication | MongoDB `account` | Until account deletion |
| Resume content (name, phone, address, history) | Core service | MongoDB + artifact volume | Until deletion or O-9 |
| Generated versions | Core service | Artifact volume | Until deletion or O-9 |
| Chat messages | Continuity | MongoDB | Until thread deletion or O-9 |
| IP address, user agent | Security and audit | Session records | Session lifetime; hashed in audit |
| Model call metadata | Cost and quality | `llm_calls` | 90 days, no content |
| Request logs | Operations | Log store | 30 days, redacted |

### User rights

| Right | Implementation |
| --- | --- |
| Access | Resume/JD/version/thread lists and downloads in the UI |
| Rectification | Re-upload, rename, regenerate |
| Erasure | `DELETE /api/me` with confirmation; purge job within 24 h of live data; backups expire in 14 days |
| Portability | Download originals and versions in their native format; JSON export of metadata is a Should (`US-05` follow-up) |
| Restriction | Deletion of individual resumes, versions, and threads |

> ⚠️ Retention windows, the privacy notice, and the lawful basis depend on **O-9**. Until answered,
> the code reads the window from configuration and defaults to immediate deletion on request.

### Data minimisation

- Only resume and JD text needed for the task is sent to the provider; no identifiers beyond what
  the document itself contains.
- Logs carry IDs and metrics, never content.
- Analytics (if added later) are aggregate events; no resume text, no email addresses.

## 🔍 Security verification

| Check | Frequency | Gate |
| --- | --- | --- |
| Dependency audit (`high`/`critical`) | Every PR | Blocks merge |
| Secret scanning | Every PR | Blocks merge |
| Container image scan | Every image build | Blocks deploy on high findings |
| Authz matrix test (user A vs B on every route) | Every PR | Blocks merge |
| OWASP ZAP baseline against staging | Per release | High findings block release |
| Manual review of auth, upload, and rendering paths | Per release | Security reviewer sign-off |
| Backup encryption and restore test | Per release | Runbook evidence |

## 🚨 Incident response

| Severity | Example | Action |
| --- | --- | --- |
| Critical | Cross-user data exposure, leaked secret, fabricated facts downloaded | Rotate secrets, revoke sessions, disable AI features, notify affected users, post-mortem |
| High | Upload bypass, artifact path traversal | Patch, block the input pattern, audit access logs |
| Medium | Rate-limit bypass, verbose error leaking internals | Fix in-sprint, review error mapping |
| Low | Missing header on a non-sensitive page | Backlog |

Procedure and contacts: [release and ops runbook](../05-delivery/release-and-ops-runbook.md).

## 📍 Residual risks (accepted for MVP)

| Risk | Why accepted | Revisit |
| --- | --- | --- |
| No email verification until O-4 | Accounts are cheap to create; limits bound abuse | When email transport exists |
| No MFA | Small consumer surface; adds friction | Post-MVP if accounts hold payment data |
| Single-tenant VPS with no WAF | Traffic volume is low; Caddy handles TLS and basic limits | If abuse appears in logs |
| Model provider data handling depends on vendor terms | Cannot be enforced by code | Before public launch (O-5) |
