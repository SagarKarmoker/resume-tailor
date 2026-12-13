# Success metrics

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

All targets below are **initial hypotheses** to be validated during sprints 4–6. They are not
benchmarks from published research, and no external statistics are cited because none were
retrieved for this draft. Instrumentation requirements are in
[`04-quality/observability.md`](../04-quality/observability.md).

## 🎯 Product outcomes

| ID | Metric | Definition | Target (MVP) | Source of truth |
| --- | --- | --- | --- | --- |
| M-1 | Activation | User who uploaded a resume **and** downloaded a tailored document within first session | ≥ 60% of sign-ups | `tailoring_runs` + `resume_versions` events |
| M-2 | Time to first download | Median minutes from first upload to first successful download | < 12 min | Event timestamps |
| M-3 | Parse success | Uploads producing a usable parsed document | ≥ 98% DOCX, ≥ 92% LaTeX, ≥ 85% PDF | `resumes.parse_status` |
| M-4 | Round-trip fidelity | Generated files passing structure comparison | ≥ 95% DOCX, ≥ 90% LaTeX, ≥ 80% PDF | `version.fidelity_report` |
| M-5 | Regeneration rate | Runs needing a second attempt for the same resume+JD | ≤ 25% | `tailoring_runs` |
| M-6 | Chat adoption | Users with ≥ 1 chat message after a tailoring run | ≥ 35% | `chat_messages` |
| M-7 | Week-2 retention | Users active in week 2 after sign-up | ≥ 20% | Session events |
| M-8 | Cost per run | Mean model + compute cost per tailoring run | ≤ USD 0.15 (provisional) | `llm_calls` ledger |
| M-9 | Crash-free sessions | Sessions without a client error or 5xx | ≥ 99.5% | Client + server telemetry |
| M-10 | Abuse containment | Requests rejected by the 10 req/min limiter | < 5% of legitimate traffic; zero sustained 429 storms | Redis limiter metrics |

## 📈 Delivery performance (DORA)

| Metric | Definition | MVP target |
| --- | --- | --- |
| Deployment frequency | Production deploys per sprint | ≥ 4 |
| Lead time for change | Commit merged → running in production | < 1 day |
| Change failure rate | Deploys requiring rollback or hotfix | ≤ 10% |
| Mean time to restore | Incident start → service restored | < 30 min |

These align with the widely used DORA definitions[^1].

## 🧪 Quality gates

| Gate | Threshold | Enforced in |
| --- | --- | --- |
| Automated test coverage (statements) | ≥ 80% on `lib/` and `server/`, ≥ 60% overall | CI |
| Critical-path E2E | 100% passing on `main` | CI + pre-deploy |
| P1/P2 defects open at release | 0 | Release checklist |
| Security findings (high/critical) | 0 unresolved | CI scan + review |
| Accessibility | No serious violations on auth, upload, result, chat pages | Playwright + axe |
| Fidelity regression | No drop below M-4 thresholds on golden corpus | Evaluation suite |

## 💡 Non-goals for measurement

- No growth or marketing funnel metrics in MVP (no acquisition channels yet).
- No per-plan revenue metrics until plans exist (A-1).
- No satisfaction survey/NPS in MVP; chat transcripts are the qualitative signal.

## 📍 Metric review cadence

| When | Who | Action |
| --- | --- | --- |
| End of each sprint | PO + QA | Inspect M-1–M-10; adjust backlog |
| Weekly (once live) | SRE | DORA + SLO burn review |
| Post-MVP | Human owner + PO | Decide which hypotheses were validated |

## 🔗 References

[^1]: Google Cloud. "DORA — DevOps Research and Assessment metrics." https://cloud.google.com/devops
