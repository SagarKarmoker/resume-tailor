# Agile SDLC process

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

The project uses **Agile delivery with Scrum-style cadence** and an explicit SDLC phase map.
Agile is the operating method; the SDLC phases below are the checkpoints every increment must
satisfy, not sequential waterfall gates.

## 🔄 Lifecycle

```mermaid
flowchart TB
    accTitle: Agile SDLC Lifecycle
    accDescr: Each two-week sprint cycles through planning, design, build, verify, and release; discovery and operations run continuously around the loop, and retrospectives feed the next sprint.

    disc["🔍 Discovery<br/>continuous"] --> plan["📋 Sprint planning<br/>day 1"]
    plan --> design["🏗️ Design<br/>story-level + ADR"]
    design --> build["⚙️ Build<br/>TDD, small PRs"]
    build --> verify["🧪 Verify<br/>CI + QA + review"]
    verify -->|"not ready"| build
    verify -->|"ready"| release["🚀 Release<br/>deploy + smoke"]
    release --> ops["⚙️ Operate<br/>monitor + respond"]
    ops --> retro["🔄 Retrospective<br/>day 10"]
    retro --> plan
    ops -.->|"incident"| hotfix["🚨 Hotfix path"]
    hotfix --> release
    disc -.->|"new opportunity"| plan
```

| SDLC phase | Agile expression | Required artifacts | Exit condition |
| --- | --- | --- | --- |
| Discovery | Continuous backlog shaping by PO + BA | Vision, [open decisions](../00-vision/open-decisions.md), epic sketch | Story is worth estimating |
| Planning | Sprint planning, day 1 | Sprint goal, committed stories, [DoR](ceremonies-dor-dod.md) checks | Stories meet DoR |
| Design | Story-level design + ADR when structural | Interface sketch, data/API delta, ADR if a decision is made | Architect sign-off on cross-module changes |
| Build | 2-week implementation, trunk-based | Code, tests, migration note | Local gates green |
| Verify | CI, code review, QA, security scan | Test evidence, review approval | [DoD](ceremonies-dor-dod.md) met |
| Release | Continuous deploy to the VPS | Release note, rollback plan | Smoke test passes |
| Operate | Monitoring, incidents, cost review | Dashboards, alerts, runbook entries | Steady state restored |
| Retrospective | Day 10 | Action items with owners | Actions enter the backlog |

## 📅 Sprint cadence

**Sprint length: 2 weeks.** Six sprints cover the MVP ([roadmap](../05-delivery/roadmap-and-sprints.md)).

| Day | Event | Duration | Output |
| --- | --- | --- | --- |
| D0 (Fri before) | Backlog refinement | 60 min | Top 2 sprints estimated and clarified |
| D1 | Sprint planning | 60 min | Sprint goal, committed set, task breakdown |
| D1–D10 | Daily async sync | Written, ≤ 15 min | Blockers surfaced with owner |
| D5 | Mid-sprint check | 20 min | Scope adjustment if a decision is blocking |
| D9 | Code freeze for the sprint release | — | Only fixes merged |
| D10 | Sprint review | 30 min | Demo of deployed increment, PO accepts/rejects |
| D10 | Retrospective | 30 min | 1–3 actions with owners |
| D10 | Release + retro notes | 30 min | Deployed increment, notes in this folder |

### Sprint board

States and WIP limits per agent: `Backlog → Ready → In Progress (2) → In Review (2) → Verify →
Done`, plus `Blocked` (unlimited, must carry a reason and an owner) and `Won't Do` (needs PO
confirmation).

```mermaid
stateDiagram-v2
    accTitle: Story Workflow States
    accDescr: A story moves from backlog to ready when it meets the definition of ready, then through implementation, review, verification, and done; blocked stories return when unblocked.

    [*] --> Backlog
    Backlog --> Ready: ✅ DoR met
    Ready --> InProgress: ▶️ Agent picks it up
    InProgress --> InReview: 📤 PR opened
    InReview --> Verify: ✅ Review approved + CI green
    Verify --> Done: ✅ DoD met
    InReview --> InProgress: ✏️ Changes requested
    Verify --> InProgress: ❌ Test failure
    InProgress --> Blocked: ❓ Open decision / dependency
    InReview --> Blocked: ❓ Open decision / dependency
    Blocked --> Ready: ✅ Decision recorded
    Backlog --> WontDo: 🚫 PO deprioritises
    Done --> [*]
```

## 👥 Working agreements

| Agreement | Rule |
| --- | --- |
| Story size | ≤ 5 points; 8-point stories are split before commitment |
| PR size | ≤ 400 changed lines excluding tests, generated code, and lockfiles |
| PR lifetime | ≤ 2 working days; stale PRs are re-reviewed or closed |
| Tests with code | Same PR; no "tests later" stories |
| Decisions | Written as ADRs before implementation, never after |
| Blocked work | Escalated same day with the decision ID, not carried silently |
| Scope change | PO swaps equal points or defers to the next sprint; no silent growth |
| Documentation | Requirement/design/test changes update `docs/` in the same PR |
| Deploy | Every merged change is deployable; deploy at least twice per sprint |
| Definition of Done | See [ceremonies and DoR/DoD](ceremonies-dor-dod.md) — it is not negotiable per story |

## 🚨 Change and incident paths

| Situation | Path |
| --- | --- |
| New requirement mid-sprint | PO records it; enters backlog; sprint set unchanged unless a swap is agreed |
| Open decision blocks a story | Story moves to `Blocked`, [open decisions](../00-vision/open-decisions.md) row updated, PO escalates to the human owner |
| Architecture change discovered mid-sprint | ADR in `Proposed`, architect + PO review within 1 day; scope may be reduced |
| Production incident | [Runbook](../05-delivery/release-and-ops-runbook.md) hotfix path: branch `hotfix/*`, minimal fix + test, expedited review (1 reviewer), deploy, post-incident note |
| Security finding | Blocks release if high/critical; security reviewer owns the fix plan |
| Model cost overrun | AI features pause per NFR-14; PO decides on model downgrade or cap change |

## 📊 Inspect and adapt

| Signal | Reviewed at | Action |
| --- | --- | --- |
| Sprint burndown vs committed points | Daily + review | Re-scope, not overtime |
| DORA metrics ([success metrics](../00-vision/success-metrics.md)) | Weekly | Fix the constraint (usually test or deploy time) |
| Escaped defects | Review + retro | Add a test at the level that would have caught it |
| Blocked age | Daily | Escalate anything blocked > 1 day |
| Open decision age | Review | Escalate anything open > 1 sprint |
| Fidelity regression | Every release | Treat as a P1 defect (the core promise) |

## 🎯 Agile principles applied here

1. **Working increment over documentation** — but format fidelity and privacy are invariants, so
   they are documented and tested.
2. **Small batches** — 8-point stories split; PRs under 400 lines; deploys at least twice a sprint.
3. **Fast feedback** — CI under 10 minutes; E2E on the critical paths only.
4. **Decisions visible** — ADRs and open decisions; assumptions labelled in every document.
5. **Sustainable automation** — every gate is executable by an agent without human ceremony.

## 📍 Roles

Role definitions, decision rights, and handoff contracts are in
[stakeholders and team](../00-vision/stakeholders-and-team.md).
