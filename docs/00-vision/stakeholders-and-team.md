# Stakeholders and team

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

## 👥 Roles and decision rights

The delivery team is a set of **role-specific AI agents** operating the Agile process in
[`03-process/sdlc-agile-process.md`](../03-process/sdlc-agile-process.md). One human —
the project owner — holds final authority and answers [open decisions](../00-vision/open-decisions.md).

| Role (agent) | Responsibility | Decides | Does not decide |
| --- | --- | --- | --- |
| **Product Owner** (orchestrator) | Backlog order, scope, acceptance, open-decision escalation | Story priority, sprint goal, MVP boundary | Architecture internals, security sign-off |
| **Business Analyst** | Requirements, use cases, acceptance criteria, traceability | Requirement clarity and testability | Implementation approach |
| **Solution Architect** | HLD/LLD, module contracts, ADRs | Technical structure, dependency direction | Product scope |
| **Backend Engineer** | API routes, services, persistence, rendering pipeline | Implementation within contracts | Public API shape (needs architect) |
| **Frontend Engineer** | Next.js UI, shadcn components, streaming UX | Component structure, interaction detail | Data model |
| **AI Engineer** | LangGraph graphs, prompts, evaluation harness | Graph topology, prompt structure, model parameters | Cost ceiling (needs PO) |
| **QA Engineer** | Test strategy, automated suites, release verdict | Test level choices, defect severity | Ship/no-ship (needs PO + SRE) |
| **DevOps / SRE** | Compose stack, CI/CD, VPS, backups, monitoring | Pipeline and runtime configuration | Feature behaviour |
| **Security Reviewer** | Threat model, dependency and secret hygiene | Security gates, blocking findings | Product trade-offs |
| **Technical Writer** | This documentation set, runbooks, changelog | Doc structure and accuracy | Product decisions |

### Human owner

| Responsibility | Cadence |
| --- | --- |
| Answer open decisions and ADR sign-off | Within 1 sprint, before the blocking story starts |
| Approve scope changes and sprint goal changes | Sprint planning |
| Provide credentials/secrets and VPS access | Once, before sprint 1 deployment |
| Final acceptance of MVP | Sprint 6 review |

> ⚠️ **Escalation rule:** if an agent hits a question not answered by this document set or an
> accepted ADR, it **stops and records an entry in [open decisions](../00-vision/open-decisions.md)**
> instead of choosing. Blocking stories move to `Blocked` with the decision ID in the ticket.

## 📋 RACI by artifact

R = responsible, A = accountable, C = consulted, I = informed.

| Artifact | PO | BA | Arch | BE | FE | AI | QA | SRE | Sec |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Vision and scope | **A** | R | C | I | I | C | I | I | C |
| SRS | A | **R** | C | C | C | C | C | I | C |
| Use cases | A | **R** | C | C | C | C | C | I | I |
| HLD / LLD | I | C | **A/R** | C | C | C | C | C | C |
| Data model | I | C | **A** | R | I | C | C | C | C |
| API contract | I | C | **A** | R | R | C | C | I | C |
| AI pipeline design | A | C | C | C | I | **R** | C | I | C |
| ADRs | A | I | **R** | C | C | C | I | C | C |
| Test plan | I | C | C | C | C | C | **A/R** | I | C |
| Security and privacy | I | I | C | C | C | C | C | C | **A/R** |
| Observability | I | I | C | C | I | C | C | **A/R** | C |
| Roadmap / sprint plan | **A/R** | C | C | C | C | C | C | C | I |
| Risk register | **A** | C | R | C | C | C | C | R | R |
| Runbook | I | I | C | C | I | C | C | **A/R** | C |

## 🔄 Handoffs between agents

```mermaid
flowchart LR
    accTitle: Agent Handoff Chain
    accDescr: Requirement flow from product owner through business analysis and architecture into implementation, verification, and release, with feedback loops back to the backlog.

    po["👤 Product Owner<br/>prioritise"] --> ba["📋 Business Analyst<br/>specify"]
    ba --> arch["🏗️ Architect<br/>design + ADR"]
    arch --> be["⚙️ Backend / FE<br/>implement"]
    arch --> ai["🧠 AI Engineer<br/>graphs + prompts"]
    be --> qa["🧪 QA<br/>verify"]
    ai --> qa
    qa --> sre["🚀 DevOps<br/>release"]
    sre --> po
    qa -.->|"defect"| ba
    arch -.->|"design gap"| po

    classDef handoff fill:#dbeafe,stroke:#2563eb,stroke-width:2px,color:#1e3a5f
    classDef gate fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
    class po,ba,arch,be,ai handoff
    class qa,sre gate
```

### Handoff contracts

| From → To | Required input | Definition of ready to hand off |
| --- | --- | --- |
| PO → BA | Story with outcome and priority | Story has a user, a job-to-be-done, and a measurable result |
| BA → Architect | Requirement IDs + acceptance criteria | Every criterion is observable by a test |
| Architect → Engineers | Interface sketch + data/API changes + ADR | No unresolved cross-module question |
| Engineers → QA | Deployed build + test notes | CI green, migration applied, feature flag documented |
| QA → SRE | Test evidence + known issues | Exit criteria in the test plan met |
| SRE → PO | Release notes + monitoring links | Rollback path verified |

## 🧭 Stakeholder map

_Interest/influence map used to decide who to consult before scope changes._
Influence runs left to right, interest bottom to top; the upper-right quadrant requires
active consultation.

```mermaid
quadrantChart
    accTitle: Stakeholder Influence and Interest
    accDescr: Stakeholder map placing the human owner, end users, and delivery agents by influence over decisions and interest in the outcome.

    title 🎯 Stakeholder map
    x-axis Low influence --> High influence
    y-axis Low interest --> High interest
    quadrant-1 Manage closely
    quadrant-2 Keep informed
    quadrant-3 Monitor
    quadrant-4 Keep satisfied
    Human owner: [0.95, 0.95]
    Job seeker users: [0.35, 0.92]
    Product Owner agent: [0.85, 0.9]
    Architect agent: [0.7, 0.75]
    QA agent: [0.5, 0.7]
    DevOps agent: [0.55, 0.5]
    Hosting provider: [0.8, 0.2]
    AI model provider: [0.85, 0.35]
```

## 📍 Communication norms

| Artifact | Where | Frequency |
| --- | --- | --- |
| Sprint goal and board | [`05-delivery/roadmap-and-sprints.md`](../05-delivery/roadmap-and-sprints.md) | Per sprint |
| Decisions | [`03-process/adr/`](../03-process/adr/README.md) | On change |
| Open questions | [`00-vision/open-decisions.md`](open-decisions.md) | Continuous |
| Status | Release notes in runbook + PR descriptions | Per merge |
| Defects | Traceability matrix + test report | Per test cycle |

\* Work tracking lives in the repository (`docs/` + GitHub issues); no external tracker is
assumed in this draft.
