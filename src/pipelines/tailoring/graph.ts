import { Annotation, END, START, StateGraph } from "@langchain/langgraph";

import type { ParsedDocument } from "@/domain/document/types";
import type { ChangePlan, Requirements } from "@/domain/tailoring/change-plan";
import { parseChangePlan, parseRequirements } from "@/domain/tailoring/change-plan";
import { validateRewrites, type ClaimViolation } from "@/domain/tailoring/claims";
import { emitProgress, type ProgressSink } from "@/domain/tailoring/progress";
import type { LlmGateway } from "@/ports/llm-gateway";
import { AppError } from "@/lib/errors";

import {
  ANALYSIS_SYSTEM,
  PROMPT_VERSION,
  REWRITE_SYSTEM,
  analysisUser,
  repairUser,
  rewriteUser,
} from "@/pipelines/tailoring/prompts";

/**
 * Tailoring graph (R-40–R-45, ADR-0005).
 *
 *   analyze ─▶ propose ─▶ validate ─┬─▶ finalize        (no violations)
 *                                   ├─▶ repair ─▶ validate   (retry, max 2)
 *                                   └─▶ reject          (still violating)
 *
 * The model proposes; `validateRewrites` decides. A run that cannot produce a clean plan fails
 * instead of shipping text nobody checked.
 */
const TailoringState = Annotation.Root({
  document: Annotation<ParsedDocument>(),
  jobDescription: Annotation<string>(),
  /** Optional user regenerate preferences (US-52, R-62); prompt context only, never facts. */
  instructions: Annotation<string>({
    reducer: (_previous, next) => next,
    default: () => "",
  }),
  requirements: Annotation<Requirements | null>({
    reducer: (_previous, next) => next,
    default: () => null,
  }),
  plan: Annotation<ChangePlan | null>({
    reducer: (_previous, next) => next,
    default: () => null,
  }),
  lastRaw: Annotation<string>({
    reducer: (_previous, next) => next,
    default: () => "",
  }),
  violations: Annotation<ClaimViolation[]>({
    reducer: (_previous, next) => next,
    default: () => [],
  }),
  repairPasses: Annotation<number>({
    reducer: (_previous, next) => next,
    default: () => 0,
  }),
  tokensIn: Annotation<number>({
    reducer: (previous, next) => previous + next,
    default: () => 0,
  }),
  tokensOut: Annotation<number>({
    reducer: (previous, next) => previous + next,
    default: () => 0,
  }),
  promptVersion: Annotation<string>({
    reducer: (_previous, next) => next,
    default: () => PROMPT_VERSION,
  }),
});

export type TailoringStateType = typeof TailoringState.State;

export interface TailoringDeps {
  gateway: LlmGateway;
  analysisModel: string;
  rewriteModel: string;
  maxRepairPasses?: number;
  maxOutputTokens?: number;
  /** Optional progress listener; the run route forwards these events to the client. */
  onProgress?: ProgressSink;
}

export interface TailoringResult {
  plan: ChangePlan;
  requirements: Requirements;
  repairPasses: number;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  promptVersion: string;
}

const MAX_JD_CHARS = 12_000;

function skillVocabulary(requirements: Requirements): string[] {
  const terms = [...requirements.must, ...requirements.nice]
    .map((term) => term.trim().toLowerCase())
    .filter((term) => term.length > 1 && term.length <= 40);
  return [...new Set(terms)];
}

export function buildTailoringGraph(deps: TailoringDeps) {
  const maxRepairPasses = deps.maxRepairPasses ?? 2;
  const maxOutputTokens = deps.maxOutputTokens ?? 8_000;

  const analyze = async (state: TailoringStateType) => {
    emitProgress(deps.onProgress, {
      node: "analyze",
      message: "Reading the requirements that matter",
      pct: 25,
    });

    const completion = await deps.gateway.complete({
      model: deps.analysisModel,
      messages: [
        { role: "system", content: ANALYSIS_SYSTEM },
        { role: "user", content: analysisUser(state.jobDescription.slice(0, MAX_JD_CHARS)) },
      ],
      json: true,
      temperature: 0,
      // Reasoning models spend part of the budget thinking; 1000 was too small and
      // produced finish_reason "length" with no JSON on larger postings.
      maxTokens: 4_000,
    });

    return {
      requirements: parseRequirements(completion.text),
      tokensIn: completion.usage.promptTokens,
      tokensOut: completion.usage.completionTokens,
    };
  };

  const propose = async (state: TailoringStateType) => {
    emitProgress(deps.onProgress, {
      node: "propose",
      message: "Rewriting the addressed lines",
      pct: 45,
    });

    const requirements = state.requirements;
    if (requirements === null) {
      throw new AppError("MODEL_OUTPUT_INVALID", "The job analysis is missing");
    }

    const completion = await deps.gateway.complete({
      model: deps.rewriteModel,
      messages: [
        { role: "system", content: REWRITE_SYSTEM },
        {
          role: "user",
          content: rewriteUser(state.document, requirements, {
            ...(state.instructions.trim().length > 0 ? { instructions: state.instructions } : {}),
          }),
        },
      ],
      json: true,
      temperature: 0.2,
      maxTokens: maxOutputTokens,
    });

    return {
      plan: parseChangePlan(completion.text),
      lastRaw: completion.text,
      tokensIn: completion.usage.promptTokens,
      tokensOut: completion.usage.completionTokens,
    };
  };

  const validate = async (state: TailoringStateType) => {
    emitProgress(deps.onProgress, {
      node: "validate",
      message: "Checking every rewrite against your original",
      pct: 60,
    });

    const plan = state.plan ?? { rewrites: [] };
    const rewrites = Object.fromEntries(
      plan.rewrites.map((change) => [change.blockId, change.text]),
    );
    const report = validateRewrites(state.document, rewrites, {
      knownSkills: state.requirements ? skillVocabulary(state.requirements) : [],
    });

    return { violations: report.violations };
  };

  const repair = async (state: TailoringStateType) => {
    emitProgress(deps.onProgress, {
      node: "repair",
      message: "Repairing a rewrite that failed the checks",
      pct: 70,
    });

    if (state.requirements === null) {
      throw new AppError("MODEL_OUTPUT_INVALID", "The job analysis is missing");
    }

    const completion = await deps.gateway.complete({
      model: deps.rewriteModel,
      messages: [
        { role: "system", content: REWRITE_SYSTEM },
        {
          role: "user",
          content: repairUser(
            state.document,
            state.requirements,
            state.violations,
            state.lastRaw,
            state.instructions.trim().length > 0 ? state.instructions : undefined,
          ),
        },
      ],
      json: true,
      temperature: 0.1,
      maxTokens: maxOutputTokens,
    });

    return {
      plan: parseChangePlan(completion.text),
      lastRaw: completion.text,
      repairPasses: state.repairPasses + 1,
      tokensIn: completion.usage.promptTokens,
      tokensOut: completion.usage.completionTokens,
    };
  };

  const reject = async (state: TailoringStateType) => {
    throw new AppError(
      "MODEL_OUTPUT_INVALID",
      "The model could not produce a rewrite that passes the fact checks",
      {
        details: {
          repairPasses: state.repairPasses,
          violations: state.violations.slice(0, 5).map((violation) => ({
            blockId: violation.blockId,
            rule: violation.rule,
          })),
        },
      },
    );
  };

  const finalize = async (state: TailoringStateType) => {
    const plan = state.plan;
    if (plan === null) {
      throw new AppError("MODEL_OUTPUT_INVALID", "The run finished without a change plan");
    }
    return { plan };
  };

  const routeAfterValidation = (state: TailoringStateType): "finalize" | "repair" | "reject" => {
    if (state.violations.length === 0) return "finalize";
    return state.repairPasses < maxRepairPasses ? "repair" : "reject";
  };

  return new StateGraph(TailoringState)
    .addNode("analyze", analyze)
    .addNode("propose", propose)
    .addNode("validate", validate)
    .addNode("repair", repair)
    .addNode("reject", reject)
    .addNode("finalize", finalize)
    .addEdge(START, "analyze")
    .addEdge("analyze", "propose")
    .addEdge("propose", "validate")
    .addEdge("repair", "validate")
    .addConditionalEdges("validate", routeAfterValidation, {
      finalize: "finalize",
      repair: "repair",
      reject: "reject",
    })
    .addEdge("finalize", END)
    .compile();
}

export async function runTailoring(
  deps: TailoringDeps,
  input: {
    document: ParsedDocument;
    jobDescription: string;
    promptVersion?: string;
    instructions?: string;
  },
): Promise<TailoringResult> {
  if (input.jobDescription.trim().length === 0) {
    throw new AppError("VALIDATION_FAILED", "Paste the job description to tailor against");
  }

  const graph = buildTailoringGraph(deps);
  const final = await graph.invoke({
    document: input.document,
    jobDescription: input.jobDescription,
    instructions: (input.instructions ?? "").trim().slice(0, 2_000),
    promptVersion: input.promptVersion ?? PROMPT_VERSION,
  });

  const plan = final.plan;
  const requirements = final.requirements;
  if (plan === null || requirements === null) {
    throw new AppError("MODEL_OUTPUT_INVALID", "The run finished without a plan");
  }

  return {
    plan,
    requirements,
    repairPasses: final.repairPasses,
    usage: {
      promptTokens: final.tokensIn,
      completionTokens: final.tokensOut,
      totalTokens: final.tokensIn + final.tokensOut,
    },
    promptVersion: final.promptVersion,
  };
}
