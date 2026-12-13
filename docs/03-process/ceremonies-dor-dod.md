# Ceremonies, definition of ready and definition of done

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: Product Owner (agent)_

---

## ✅ Definition of ready

A story may enter a sprint only when **all** items are true.

| # | Check | Evidence |
| --- | --- | --- |
| 1 | User, job-to-be-done, and outcome are stated | Story description |
| 2 | At least one requirement ID is linked | `R-*` / `NFR-*` in the story |
| 3 | Acceptance criteria are observable and testable | Given/When/Then or checklist |
| 4 | Estimate agreed by implementer and QA | Points on the card |
| 5 | UX states identified (empty, loading, error, success) | Sketch or notes |
| 6 | Data and API impact identified | Field/endpoint list or "none" |
| 7 | No open decision blocks it | [Open decisions](../00-vision/open-decisions.md) row is closed or the story does not depend on it |
| 8 | Test level decided (unit / integration / E2E) | Test note |
| 9 | Security and privacy impact considered | One line: data touched, authz rule |
| 10 | Dependencies named and available | Mock fixtures, credentials, or feature flag |

> ⚠️ Item 7 is a hard gate. A story that depends on an unanswered decision stays in `Backlog`
> or `Blocked`; it is never "started with an assumption".

## 🏁 Definition of done

Applies to **every** story. A story is not done because code merges.

| Area | Done means |
| --- | --- |
| Code | Implements the acceptance criteria; follows [LLD](../02-architecture/lld.md) boundaries |
| Types | No `any` added in `domain/`, `application/`, `ports/`; strict typecheck passes |
| Unit tests | New logic covered; branch paths for rules (no-fabrication, fidelity, limits) |
| Integration tests | Route + persistence path covered with fakes or a test database |
| E2E | Updated if a critical journey changed |
| Migrations | Mongo index/model change applied with `prisma db push` and a migration note |
| Error states | Failure modes from the SRS are handled and have user-facing copy |
| Accessibility | Keyboard reachable, labelled controls, focus visible on new UI |
| Observability | New node/endpoint emits logs and metrics per [observability](../04-quality/observability.md) |
| Security | Authorisation scoped to `userId`; secrets not logged; inputs schema-validated |
| Docs | `docs/` updated in the same PR when behaviour, contract, or data changes |
| Review | One approving review; architectural change reviewed by the Architect |
| CI | All required checks green on the merge commit |
| Deploy | Deployed to the VPS environment and smoke-tested |
| Acceptance | PO confirms the story on the deployed build (not on a local screenshot) |

### Increment-level done (end of sprint)

- Sprint goal met or explicitly renegotiated with the PO in the review.
- The deployed build passes the critical-path E2E suite.
- No P1 or P2 defects open.
- Fidelity thresholds from M-4 hold on the golden corpus.
- Release note written; runbook updated for any new operational step.
- Open decisions touched by the sprint are closed or explicitly carried with a date.

## 📝 Story template

```markdown
### US-XX — Title

**As a** <role>
**I want** <capability>
**So that** <outcome>

**Requirements:** R-XX, NFR-XX
**Estimate:** <points>
**Test level:** unit / integration / E2E

**Acceptance criteria**
- [ ] Given … when … then …
- [ ] Given … when … then …

**Not in scope**
- …

**Design notes**
- Endpoints, data fields, failure codes

**Open questions**
- None / link to O-XX
```

## 🗣️ Ceremony guides

### Sprint planning (60 min)

1. PO states the sprint goal in one sentence.
2. Re-read the top of the backlog; confirm each story meets DoR.
3. Break stories into tasks (≤ 6 h each); name the responsible role per task.
4. Check the sprint against capacity and the definition of done at increment level.
5. Record the goal and committed set in the [roadmap](../05-delivery/roadmap-and-sprints.md).

### Refinement (60 min, weekly)

- Re-estimate the next two sprints; split anything above 5 points.
- Add missing acceptance criteria; surface the decisions the story will need.
- Any new open decision goes into the [register](../00-vision/open-decisions.md) immediately.

### Daily sync (async, ≤ 15 min)

Each agent posts: what moved, what is next, what is blocked (with owner and decision ID).
Blockers older than one day escalate to the PO the same day.

### Sprint review (30 min)

Demo only what is deployed. The PO accepts or rejects each story explicitly. Rejected stories
return to the backlog with a reason; hidden partial work is not counted.

### Retrospective (30 min)

Format: *what worked*, *what hurt*, *one experiment for next sprint*. Maximum three actions,
each with an owner and a check date. Actions are backlog items, not meeting notes.

## 📏 Estimation guide

| Points | Shape | Typical work |
| ---: | --- | --- |
| 1 | Trivial | Copy change, single field, config |
| 2 | Small | One endpoint or one component with tests |
| 3 | Medium | Endpoint + persistence + UI + tests |
| 5 | Large | Cross-layer feature with one integration risk |
| 8 | Too large | Must be split before entering a sprint |

Reference stories: `US-01` (3), `US-21` (8, split candidate), `US-45` (8, split candidate).
Points measure relative size, never hours; a blocked story with a question mark carries no
estimate.

## 🔍 Review checklist

| Check | Reviewer |
| --- | --- |
| Behaviour matches acceptance criteria | QA + PO |
| Module boundaries respected (no domain importing Prisma) | Architect |
| Error codes from the [API contract](../02-architecture/api-contract.md) used | Backend |
| Authz filter includes `userId` on every resource query | Security |
| No PII, prompts, or tokens in logs | Security |
| Migration note for schema/index changes | Backend |
| Tests actually assert the rule, not the implementation | QA |
| Docs updated | Tech writer |

## 📍 Artifact ownership

| Artifact | Created at | Owner |
| --- | --- | --- |
| Story with ACs | Refinement | BA |
| Task breakdown | Planning | Implementer |
| Test plan delta | Planning | QA |
| ADR (if needed) | Design | Architect |
| Release note | Release | SRE |
| Retro actions | Retrospective | PO |
