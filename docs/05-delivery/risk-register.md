# Risk register

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

Scoring: probability and impact 1–5 each; score = probability × impact.
**≥ 15** requires a mitigation plan with a dated action; **8–14** monitored weekly;
**≤ 7** accepted and reviewed at release.

## 📋 Register

| ID | Risk | Category | P | I | Score | Response | Mitigation | Owner | Trigger |
| --- | --- | --- | :-: | :-: | :-: | --- | --- | --- | --- |
| RK-01 | DOCX in-place editing corrupts layouts, breaking the core promise | Product/tech | 4 | 5 | **20** | Mitigate | Sprint 2 spike; 12-fixture golden corpus; fallback renderer; round-trip gate blocks bad downloads | Architect | Any fixture drops below 12/12 |
| RK-02 | PDF output cannot approach the source layout | Product/tech | 4 | 4 | **16** | Mitigate + disclose | ADR-0004: DOCX conversion, fidelity class in UI, DOCX fallback | Architect | PDF fidelity < 80% after spike |
| RK-03 | LaTeX output fails to compile for common templates | Tech | 3 | 3 | 9 | Mitigate | 8-template fixture set; preamble byte-preservation test; no body-macro rewriting | AI Engineer | Any fixture fails to compile |
| RK-04 | A fabricated metric, title, or credential reaches a downloaded file | Trust/legal | 3 | 5 | **15** | Avoid | Deterministic claim validator, repair loop, run fails rather than ships; zero-tolerance SLO; human spot checks | AI Engineer | Any output violation |
| RK-05 | Prompt injection embedded in a JD or resume alters model behaviour or leaks context | Security | 3 | 4 | 12 | Mitigate | Data delimiters, screening node, no tool access, per-user context only, refusal tests | Security | Attempt logged in tests or prod |
| RK-06 | Model spend exceeds the owner's budget | Cost | 3 | 4 | 12 | Transfer + mitigate | Per-node token ceilings, daily cap, monthly guard with pause, cost dashboard | Product Owner | 80% of monthly budget |
| RK-07 | Provider outage or degraded streaming breaks runs and chat | Dependency | 3 | 3 | 9 | Mitigate | Retries with backoff, clear error mapping, provider-agnostic gateway | AI Engineer | Provider status page red |
| RK-08 | Single VPS failure takes the service down with no failover | Availability | 3 | 4 | 12 | Accept (MVP) + mitigate | Daily off-box backups, restore drill, documented rebuild procedure | DevOps | Host health check fails |
| RK-09 | Personal data exposure through a storage or authz bug | Security/privacy | 2 | 5 | 10 | Avoid | `userId` filters, authorised downloads only, encrypted volume, authz matrix test, ZAP baseline | Security | Any cross-user access in tests |
| RK-10 | Malicious or pathological upload exhausts CPU or memory | Security/DoS | 3 | 3 | 9 | Mitigate | Size cap, magic bytes, macro/zip-bomb rejection, 30 s parse timeout, container memory limits | DevOps | Parse timeout or OOM counters rise |
| RK-11 | Upgrading better-auth, Prisma, or LangGraph breaks auth, data, or pipelines | Tech | 3 | 3 | 9 | Mitigate | Pinned versions, auth and graph regression suites, upgrade in a dedicated PR | Architect | A major upgrade is proposed |
| RK-12 | Open decisions stay unanswered and block committed stories | Process | 4 | 4 | **16** | Mitigate | Decision register, same-day escalation, stories blocked rather than assumed, decision age reviewed each sprint | Product Owner | Any decision open > 1 sprint |
| RK-13 | Sprint 3 is overloaded (≈ 39 points) and slips | Delivery | 4 | 3 | 12 | Mitigate | Explicit buffer, pre-planned scope drop (US-22/23 to sprint 4), spike completed in sprint 2 | Product Owner | Burndown flat by day 6 |
| RK-14 | Scope creep (payments, OAuth, cover letters) dilutes the MVP | Product | 3 | 3 | 9 | Avoid | Out-of-scope list in vision; change needs a swap or deferral | Product Owner | New epic appears mid-sprint |
| RK-15 | Outputs are perceived as generic, hurting adoption | Product | 3 | 4 | 12 | Mitigate | Requirement-linked rationales, diff view, chat iteration, spot-check rubric | Product Owner | M-5 regeneration > 30% |
| RK-16 | Model quality varies across providers or versions without warning | Tech | 3 | 3 | 9 | Mitigate | Pinned models per prompt version, evaluation corpus per release, canary comparison before switching | AI Engineer | Evaluation score drop > 10% |
| RK-17 | Prisma 8 release candidate changes API/CLI behaviour or blocks a release | Tech/schedule | 3 | 3 | 9 | Mitigate | O-12 decided for option A ([ADR-0010](../03-process/adr/0010-prisma8-mongodb.md)): exact pins, committed contract + artifacts, `db update` as a deploy step, full integration suite in CI, re-verification each sprint; fallback to the native driver behind the same ports | Backend | Any RC release blocked by a Prisma defect, or two upgrade attempts failing |

## 🎯 Top-risk map

_Likelihood on the horizontal axis, impact on the vertical. Upper-right items drive the sprint
plan and the open-decision register._

```mermaid
quadrantChart
    accTitle: Risk Likelihood and Impact
    accDescr: Risk register items plotted by likelihood and impact; DOCX fidelity, open-decision delay, and PDF fidelity sit in the high-high quadrant.

    title 🎯 Risk map
    x-axis Low likelihood --> High likelihood
    y-axis Low impact --> High impact
    quadrant-1 Act now
    quadrant-2 Plan and monitor
    quadrant-3 Accept
    quadrant-4 Watch
    RK-01 DOCX fidelity: [0.88, 0.95]
    RK-12 Decision delay: [0.85, 0.85]
    RK-02 PDF fidelity: [0.8, 0.8]
    RK-04 Fabrication: [0.6, 0.95]
    RK-06 Cost overrun: [0.55, 0.72]
    RK-08 VPS failure: [0.55, 0.75]
    RK-09 Data exposure: [0.35, 0.98]
    RK-13 Sprint 3 overload: [0.75, 0.6]
    RK-05 Prompt injection: [0.5, 0.7]
    RK-15 Generic output: [0.55, 0.7]
    RK-10 Upload DoS: [0.45, 0.55]
    RK-03 LaTeX compile: [0.45, 0.45]
    RK-07 Provider outage: [0.45, 0.45]
    RK-11 Upgrade breakage: [0.4, 0.42]
    RK-16 Model drift: [0.45, 0.45]
    RK-14 Scope creep: [0.45, 0.45]
```

## 🔥 Heat summary

| Band | Risks | Handling |
| --- | --- | --- |
| Critical (≥ 15) | RK-01, RK-02, RK-04, RK-12 | Named mitigation, dated action, reviewed every sprint |
| High (11–14) | RK-05, RK-06, RK-08, RK-09, RK-13, RK-15 | Weekly review, trigger conditions defined |
| Moderate (8–10) | RK-03, RK-07, RK-10, RK-11, RK-14, RK-16 | Monitor, act if triggered |

## 📌 Standing mitigations

| Mitigation | Covers |
| --- | --- |
| Golden fixture corpus run on every renderer change | RK-01, RK-02, RK-03 |
| Deterministic validators outside the model | RK-04, RK-05 |
| Limits and budget guard | RK-06, RK-10 |
| Backup + restore drill each release | RK-08, RK-09 |
| Pinned dependencies with regression suites | RK-11, RK-16 |
| Blocked-not-assumed story rule | RK-12, RK-14 |
| Deploy-every-sprint cadence | RK-13 |

## 📍 Review protocol

1. Owner re-scores each risk at sprint review; a changed score is recorded with a one-line reason.
2. A new risk enters with a trigger and an owner in the same meeting.
3. A risk that materialises becomes an incident or a defect, and the register entry links to it.
4. Closed risks stay in the table with a closure date; rows are never deleted.
