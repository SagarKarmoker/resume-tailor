# AI pipeline

_Resume Modifier · Version 0.1 · 2026-12-13 · Owner: AI Engineer (agent)_

---

## 🎯 Design goals

| Goal | Mechanism |
| --- | --- |
| Never invent experience (R-42) | Structured change plans + deterministic claim validator + repair loop |
| Preserve format (R-56) | Rendering and fidelity checks are **outside** the model |
| Predictable cost (NFR-13) | Per-node token ceilings, one analysis call reused across retries, hard run budget |
| Streaming UX (R-72) | Node progress and token deltas pushed over SSE as they happen |
| Testable without a model | Provider behind `LlmGateway`; deterministic nodes unit-tested with fixtures |

The model proposes **edits to existing blocks**, never documents. That constraint is what makes
fidelity possible.

## 🔄 Tailoring graph

```mermaid
flowchart TB
    accTitle: Tailoring Pipeline Graph
    accDescr: Inputs are validated and normalised, requirements extracted, coverage and gaps computed, a block-level change plan drafted, rewrites generated, claims validated with a repair loop, then rendered and structurally verified before a version is stored.

    start([📥 POST /api/runs]) --> load["⚙️ load_inputs<br/>no model"]
    load --> guard{"✅ Resume parsed<br/>and JD usable?"}
    guard -->|No| fail_input["❌ fail with reason"]
    guard -->|Yes| req["🧠 extract_requirements"]
    req --> fit["🧠 analyze_fit"]
    fit --> plan["🧠 plan_changes"]
    plan --> rewrite["🧠 draft_rewrites<br/>per section"]
    rewrite --> claims["🛡️ validate_claims<br/>deterministic"]
    claims --> claims_ok{"✅ No fabricated<br/>facts?"}
    claims_ok -->|No| repair["🔄 repair_claims<br/>max 2 passes"]
    repair --> claims
    claims_ok -->|Yes| render["📦 render<br/>format adapter"]
    render --> fidelity["🔍 validate_fidelity<br/>round trip"]
    fidelity --> fid_ok{"✅ Structure<br/>preserved?"}
    fid_ok -->|No| warn["⚠️ mark INVALID<br/>+ warnings"]
    fid_ok -->|Yes| store["💾 store version"]
    warn --> store
    store --> done([🏁 done event])

    classDef deterministic fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
    classDef model fill:#ede9fe,stroke:#7c3aed,stroke-width:2px,color:#3b0764
    classDef bad fill:#fee2e2,stroke:#dc2626,stroke-width:2px,color:#7f1d1d
    class load,claims,render,fidelity,store deterministic
    class req,fit,plan,rewrite,repair model
    class fail_input bad
```

## 🧠 Node specifications

| Node | Model? | Input → output | Token ceiling | Timeout |
| --- | --- | --- | --- | --- |
| `load_inputs` | No | ids → `ParsedDocument`, `JobDescription`, original bytes | — | 5 s |
| `extract_requirements` | Yes | JD text → `JobRequirements` (must/nice, seniority, constraints) | 2 k out | 30 s |
| `analyze_fit` | Yes | requirements + resume sections → `CoverageItem[]` with block IDs | 2 k out | 30 s |
| `plan_changes` | Yes | coverage + gaps → `ChangePlan` (block IDs, intent, requirement link) | 3 k out | 30 s |
| `draft_rewrites` | Yes | plan + target blocks (batched ≤ 8 blocks/call) → rewritten text | 4 k out total | 60 s |
| `validate_claims` | No | source + rewrites → violations list | — | 2 s |
| `repair_claims` | Yes | violations + blocked text → corrected text for flagged blocks only | 1 k out | 30 s |
| `render` | No | source bytes + plan + rewrites → rendered file | — | 20 s |
| `validate_fidelity` | No | source + rendered → report, `VALID`/`INVALID` | — | 10 s |
| `store_version` | No | artifact + report + diff → `ResumeVersion` in one transaction | — | 5 s |

Node invariants:

- `plan_changes` may only reference block IDs present in the source.
- `draft_rewrites` receives `locked` blocks as read-only context and cannot return text for them.
- `validate_claims` never calls a model; it is a pure function and the gate that enforces `R-42`.
- `render` is selected by format; a missing renderer is a configuration error, not a runtime branch.

## 🧩 State schema

```ts
// src/pipelines/tailoring/state.ts
import { Annotation } from "@langchain/langgraph";
import type {
  ParsedDocument, JobRequirements, CoverageItem, Gap, ChangePlan, ClaimViolation,
} from "@/domain/tailoring/types";
import type { RenderedFile, FidelityReport } from "@/domain/document/types";

export const TailoringState = Annotation.Root({
  // identity
  userId: Annotation<string>,
  resumeId: Annotation<string>,
  jdId: Annotation<string>,
  runId: Annotation<string>,
  instructions: Annotation<string | undefined>,

  // inputs
  source: Annotation<ParsedDocument>,
  originalBytes: Annotation<Uint8Array>,
  requirements: Annotation<JobRequirements | undefined>,
  coverage: Annotation<CoverageItem[]>({ reducer: (_, next) => next, default: () => [] }),
  gaps: Annotation<Gap[]>({ reducer: (_, next) => next, default: () => [] }),

  // work in progress
  plan: Annotation<ChangePlan | undefined>,
  rewrites: Annotation<Record<string, string>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  violations: Annotation<ClaimViolation[]>({ reducer: (_, next) => next, default: () => [] }),
  repairCount: Annotation<number>({ reducer: (_, next) => next, default: () => 0 }),

  // outputs
  rendered: Annotation<RenderedFile | undefined>,
  fidelity: Annotation<FidelityReport | undefined>,
  versionId: Annotation<string | undefined>,
  warnings: Annotation<string[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),

  // accounting
  usage: Annotation<TokenUsage[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
});
```

Checkpointing uses the MongoDB saver so a crashed container can resume a run rather than
restarting paid model calls. Checkpoints are deleted when the run reaches a terminal state.

## 💬 Chat graph

```mermaid
flowchart LR
    accTitle: Chat Graph
    accDescr: A chat turn is screened for scope and injection, context is assembled from held documents, optional keyword retrieval picks relevant blocks, the answer streams, and the turn is persisted.

    msg([💬 User message]) --> screen["🛡️ screen_input<br/>scope + injection"]
    screen -->|blocked| refuse["🚫 polite refusal"]
    screen -->|ok| ctx["📋 assemble_context<br/>resume + JD + last run"]
    ctx --> retrieve["🔍 retrieve_blocks<br/>keyword ranking"]
    retrieve --> answer["🧠 answer<br/>streaming"]
    answer --> persist["💾 persist turn"]
    persist --> done([🏁 done])
    refuse --> persist

    classDef det fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
    classDef modelx fill:#ede9fe,stroke:#7c3aed,stroke-width:2px,color:#3b0764
    class screen,ctx,retrieve,persist det
    class answer modelx
```

Retrieval is deliberately simple for MVP: keyword/BM25-style scoring over block text and
requirement terms, no vector store. A vector index would add an embedding dependency and a
second data store for a corpus that typically fits in a few thousand tokens.

`assemble_context` budget: 6 k tokens total — resume sections (truncated by relevance),
requirements, last run summary, and the last 8 messages. Older messages are summarised by the
`summarise_thread` node when the thread exceeds 20 messages.

## 🛡️ Guardrails

| Guardrail | Where | Behaviour |
| --- | --- | --- |
| No fabricated facts | `validate_claims` | Rejects new employers, dates, degrees, certifications, job titles, numeric metrics, and skills absent from the source; sends flagged blocks to repair |
| Identity protection | `validate_claims` + plan rules | `locked` blocks must be unchanged; a diff on them fails the run |
| Prompt injection | `screen_input` + system framing | Document text wrapped in `<document>` delimiters, declared as data; instruction-like content raises a violation |
| Scope | `screen_input` | Out-of-scope requests (legal, medical, hiring guarantees) are refused with a redirect to resume topics |
| Truthful limits | Answer template | No promises about interviews, ATS scores, or employer reactions |
| PII in logs | Logger serializer | Prompts, resume text, and completions never logged; only hashes, token counts, and node names |
| Cost | Budget guard | Run aborts when `LLM_MAX_TOKENS_PER_RUN` or the monthly budget is exhausted |

### Claim validator rules

| Rule | Example violation |
| --- | --- |
| Numbers must exist in the source | "cut latency by 40%" when the source says 20% |
| Employers, titles, dates are immutable | Renaming "Engineer II" to "Senior Engineer" |
| Degrees and certifications are immutable | Adding a certificate not in the source |
| Skill mentions must map to an existing block | Adding "Kubernetes" with no supporting evidence |
| Every change cites a requirement ID | Plan entry without `requirementIds` |
| Locked blocks unchanged | Contact line reflowed |

## 📝 Prompt architecture

```text
System (versioned constant, promptVersion="v1")
  Role, constraints, output schema, refusal policy, data-is-untrusted policy.
User (assembled)
  <task>plan_changes</task>
  <job_requirements>{json}</job_requirements>
  <resume_blocks>{json}</resume_blocks>
  <rules>…</rules>
```

- Prompts are files under `src/pipelines/tailoring/prompts/v1/*.ts`; changing a prompt bumps
  `promptVersion`, which is stored on every run and version for reproducibility (`R-64`).
- Output is constrained by a Zod schema passed to the gateway (`structured<T>`), so a malformed
  response triggers one schema-repair attempt before failing the node.
- Temperature is low for analysis and planning, slightly higher for rewriting; values live in
  configuration with the model names (O-5).

## 🔁 Failure and recovery

| Failure | Handling |
| --- | --- |
| Provider timeout (60 s) | 2 retries with exponential backoff (1 s, 4 s), then `MODEL_UNAVAILABLE` |
| Schema mismatch | One repair prompt with the validation error, then fail the node |
| Claim violations after 2 repairs | Run fails with `NO_FABRICATION_FAILED`; no version stored |
| Renderer crash | Run fails with `RENDER_FAILED`; original remains intact (R-57) |
| Container restart mid-run | Checkpoint resumes from the last completed node; SSE reconnects via `GET /runs/{id}/events` |
| User cancels | `AbortSignal` propagates to provider; run marked `CANCELLED`; tokens recorded |
| Budget exhausted | Run `ABORTED`; message names the limit |

## 📊 Evaluation harness

Evaluation runs offline (not in CI) against a **golden corpus** of synthetic resumes and job
descriptions stored in `tests/fixtures/corpus/`. The corpus is invented for testing and is
labelled as such; it contains no real personal data.

| Metric | Definition | Target |
| --- | --- | --- |
| Fabrication rate | Runs with any unresolved claim violation reaching output | 0 |
| Locked-block integrity | Contact blocks unchanged | 100% |
| Round-trip pass rate | Versions marked `VALID` | ≥ 95% DOCX, ≥ 90% LaTeX, ≥ 80% PDF |
| Requirement coverage lift | Must-have requirements with evidence after vs before | Positive in ≥ 80% of cases |
| Readability delta | Flesch reading ease change within ±10 points | ≥ 90% of cases |
| Redundancy | Duplicate bullet detection | 0 duplicates introduced |
| Cost per run | Ledger mean | ≤ USD 0.15 |
| Human spot check | Blind review of 20 outputs per release on a 1–5 rubric | Mean ≥ 4 |

The LLM-as-judge pass is advisory only: a rubric score never gates a release without a human
spot check, because judge models share the failure modes they are meant to detect.

## 📍 Telemetry emitted per run

| Field | Where |
| --- | --- |
| `runId`, `node`, `provider`, `model`, `latencyMs` | `llm_calls` collection + structured log |
| `tokenIn`, `tokenOut`, `costUsd` | `llm_calls` and `UsageDaily` |
| `promptVersion`, `modelConfig` | `tailoring_runs` |
| `fidelityReport`, `warnings` | `resume_versions` |
| Node transitions | Trace spans (see [observability](../04-quality/observability.md)) |

## 🔗 Related

- [Data model](data-model.md) for the persisted shapes
- [API contract](api-contract.md) for event payloads
- [Test strategy](../04-quality/test-strategy-and-plan.md) for fixture and evaluation gates
- ADR [0005](../03-process/adr/0005-langgraph-streaming.md) for orchestration rationale
