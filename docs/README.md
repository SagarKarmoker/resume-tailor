# Resume Modifier — SDLC documentation set

_Project: `job-hunter` · Version 0.1 (draft for approval) · 2026-12-13 · Owner: Product Owner (agent)_

---

This folder is the single source of truth for how **Resume Modifier** is specified, designed,
built, tested, released, and operated. Every document is derived from
[`project-desc.md`](../project-desc.md) and the decisions recorded in
[`03-process/adr/`](03-process/adr/README.md) and
[`00-vision/open-decisions.md`](00-vision/open-decisions.md).

> **AI assistance disclosure:** this project was developed with AI assistance (OpenCode agents)
> under human direction and review. See the disclosure in the [root README](../README.md#ai-assistance-disclosure).

## 📋 Document map

| Stage | Document | Answers |
| --- | --- | --- |
| Vision | [Vision and scope](00-vision/vision-and-scope.md) | What are we building, for whom, and what is explicitly out |
| Vision | [Stakeholders and team](00-vision/stakeholders-and-team.md) | Who decides, who builds, who consumes |
| Vision | [Success metrics](00-vision/success-metrics.md) | How we know it worked |
| Vision | [Open decisions](00-vision/open-decisions.md) | Questions still needing a human decision |
| Requirements | [SRS](01-requirements/srs.md) | Functional and non-functional requirements with IDs |
| Requirements | [Use cases](01-requirements/use-cases.md) | End-to-end actor/system interactions |
| Requirements | [User stories and backlog](01-requirements/user-stories-and-backlog.md) | Epics, stories, priorities, acceptance criteria |
| Design | [High-level design](02-architecture/hld.md) | C4 context/container, technology baseline, VPS deployment |
| Design | [Low-level design](02-architecture/lld.md) | Module layout, SOLID mapping, interfaces, error handling |
| Design | [Data model](02-architecture/data-model.md) | Prisma/MongoDB collections, indexes, retention |
| Design | [API contract](02-architecture/api-contract.md) | Endpoints, payloads, SSE events, error envelope, limits |
| Design | [AI pipeline](02-architecture/ai-pipeline.md) | LangGraph graphs, state, guardrails, evaluation |
| Process | [Agile SDLC process](03-process/sdlc-agile-process.md) | Lifecycle, sprint cadence, roles, change control |
| Process | [Ceremonies, DoR/DoD](03-process/ceremonies-dor-dod.md) | How work enters and leaves a sprint |
| Process | [Branching, review, CI/CD](03-process/branching-ci-cd.md) | Git model, pipeline stages, deployment gates |
| Process | [ADRs](03-process/adr/README.md) | Why each technical decision was made |
| Quality | [Test strategy and plan](04-quality/test-strategy-and-plan.md) | Test levels, cases, gates, environments |
| Quality | [Security and privacy](04-quality/security-and-privacy.md) | Threat model, PII controls, retention |
| Quality | [Observability](04-quality/observability.md) | Logs, metrics, traces, SLOs, alerts |
| Delivery | [Roadmap and sprints](05-delivery/roadmap-and-sprints.md) | Timeline, sprint content, milestones |
| Delivery | [Risk register](05-delivery/risk-register.md) | Risks, scoring, mitigations, owners |
| Delivery | [Release and ops runbook](05-delivery/release-and-ops-runbook.md) | Deploy, rollback, backup, incident steps |
| Traceability | [Traceability matrix](06-traceability/traceability-matrix.md) | Requirement → design → test → sprint |

## 🎯 How to read this set

1. Start with [vision and scope](00-vision/vision-and-scope.md) and
   [open decisions](00-vision/open-decisions.md).
2. Read the [SRS](01-requirements/srs.md) — every design element and test traces back to a
   requirement ID (`R-*`, `NFR-*`).
3. Read the [HLD](02-architecture/hld.md), then the [LLD](02-architecture/lld.md) for the
   module you are implementing.
4. Use the [backlog](01-requirements/user-stories-and-backlog.md) and
   [roadmap](05-delivery/roadmap-and-sprints.md) to plan work.
5. Track anything unresolved in [open decisions](00-vision/open-decisions.md) — do not
   silently resolve it in code.

## ⚙️ Maintenance rules

- **Requirement IDs are stable.** Add new IDs, never renumber existing ones.
- **Every decision gets an ADR** once chosen; proposals stay `Proposed` until signed off.
- **Every new requirement** gets a row in the
  [traceability matrix](06-traceability/traceability-matrix.md) and at least one test.
- **Diagrams live in the document they explain**, as Mermaid source. See
  [Mermaid documentation](https://mermaid.js.org/intro/)[^1].
- **Version bump on approval.** Draft `0.x` while open decisions remain; `1.0` at MVP
  freeze.

## 📍 Assumptions carried into this draft

| ID | Assumption | Where to challenge |
| --- | --- | --- |
| A-1 | MVP is free; paid plans are designed for but not built | [Vision](00-vision/vision-and-scope.md) |
| A-2 | Single VPS, Docker Compose, no Kubernetes | [HLD](02-architecture/hld.md) |
| A-3 | 6 sprints of 2 weeks for MVP (12 weeks) | [Roadmap](05-delivery/roadmap-and-sprints.md) |
| A-4 | Team is role-specific AI agents operating the Agile process | [Team](00-vision/stakeholders-and-team.md) |
| A-5 | English-only UI and prompts for MVP | [SRS](01-requirements/srs.md) |
| A-6 | Implementation started 2026-12-13; the data layer is blocked until O-12 is answered | [Open decisions](00-vision/open-decisions.md) |

## 🔗 References

[^1]: Mermaid. "About Mermaid." https://mermaid.js.org/intro/
