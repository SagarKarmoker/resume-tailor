# ADR-0001 — Agile SDLC with two-week sprints

**Status:** Accepted · **Date:** 2026-12-13 · **Deciders:** Product Owner, Architect

---

## 🎯 Context

The repository is empty, the delivery team is a set of role-specific AI agents, and the
hardest problem (format fidelity) is still unresolved. A sequential process would freeze
design before the risky parts are understood, and a purely continuous flow would give the
agent team no planning rhythm or review checkpoints.

## 🔍 Options

| Option | Advantage | Disadvantage |
| --- | --- | --- |
| **A. Scrum-style sprints** | Timeboxed, inspectable, clear acceptance points | Ceremony overhead; scope churn at sprint boundaries |
| **B. Kanban-only** | Smooth flow, no batch pressure | Weak planning anchor; risk of unbounded work in progress |
| **C. Waterfall with phase gates** | Strong documentation gates | Commits to design before format strategy is validated |
| **D. Hybrid gate model** | Enterprise traceability | Adds approvals that a single agent team cannot staff |

## ✅ Decision

Option **A**: two-week sprints, trunk-based delivery, sprint review against a deployed
increment, and SDLC checkpoints expressed as entry/exit criteria inside each sprint rather than
as sequential phases. Decisions that outlive a sprint are recorded as ADRs; unresolved questions
are recorded in the open-decision register instead of being guessed.

## ⚠️ Consequences

- Scope is planned, but commitments are per sprint; the roadmap is a forecast.
- Every sprint must produce a deployable increment, which forces CI/CD early (sprint 1).
- Decisions must be written before implementation, which slows the start of some stories
  deliberately: blocked stories are cheaper than wrong implementations.
- Retrospective actions enter the backlog and compete for capacity.

## 📍 Follow-ups

- Re-evaluate sprint length after sprint 3 (if review value is low, consider one-week sprints).
- Track open-decision age at every review; a decision open for more than one sprint is a process defect.
