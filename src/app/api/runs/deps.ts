import { createParserFor } from "@/adapters/parse";
import { createRenderer } from "@/adapters/render";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import {
  MongoRunRepository,
  MongoVersionRepository,
} from "@/adapters/persistence/mongo/run-repository";
import { MongoRunLockRepository } from "@/adapters/persistence/mongo/run-lock-repository";
import { getBlobStore } from "@/adapters/blob";
import { getLlmGateway } from "@/adapters/llm";
import type { RunTailoringDeps } from "@/application/tailoring/run-tailoring";
import type { ProgressSink } from "@/domain/tailoring/progress";
import { PROMPT_VERSION } from "@/pipelines/tailoring/prompts";
import { runTailoring } from "@/pipelines/tailoring/graph";
import { serverEnv } from "@/lib/env";

/**
 * Shared tailoring-run wiring for the runs route and the chat-apply route (US-64).
 *
 * This lives in a non-route module (not `route.ts`, whose extra exports Next type-checks,
 * and not `lib/`, which must not import adapters) so both routes build identical deps.
 */
export function buildRunDeps(onProgress?: ProgressSink): RunTailoringDeps {
  const env = serverEnv();

  return {
    resumes: new MongoResumeRepository(),
    runs: new MongoRunRepository(),
    versions: new MongoVersionRepository(),
    locks: new MongoRunLockRepository(),
    blobStore: getBlobStore(),
    parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
    rendererFor: (format) => createRenderer(format),
    tailor: (input) =>
      runTailoring(
        {
          gateway: getLlmGateway(),
          analysisModel: env.LLM_MODEL_ANALYSIS,
          rewriteModel: env.LLM_MODEL_REWRITE,
          ...(onProgress ? { onProgress } : {}),
        },
        {
          document: input.document,
          jobDescription: input.jobDescription,
          ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
        },
      ),
    model: env.LLM_MODEL_REWRITE,
    maxTokensPerRun: env.LLM_MAX_TOKENS_PER_RUN,
    promptVersion: PROMPT_VERSION,
    ...(onProgress ? { onProgress } : {}),
  };
}
