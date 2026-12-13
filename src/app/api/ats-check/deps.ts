import { getBlobStore } from "@/adapters/blob";
import { getLlmGateway } from "@/adapters/llm";
import { createParserFor } from "@/adapters/parse";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import type { RunAtsCheckDeps } from "@/application/ats/run-ats-check";
import { parseRequirements } from "@/domain/tailoring/change-plan";
import { serverEnv } from "@/lib/env";
import { ANALYSIS_SYSTEM, analysisUser } from "@/pipelines/tailoring/prompts";

/**
 * ATS-check wiring (mirrors the runs route deps).
 *
 * Lives in a non-route module so `route.ts` stays thin. The requirements
 * extractor is the single analysis-model call: same prompts and parser as the
 * tailoring pipeline's analysis node.
 */
export function buildAtsCheckDeps(): RunAtsCheckDeps {
  return {
    resumes: new MongoResumeRepository(),
    blobStore: getBlobStore(),
    parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
    extractRequirements: async (jobDescription) => {
      const env = serverEnv();
      const completion = await getLlmGateway().complete({
        model: env.LLM_MODEL_ANALYSIS,
        messages: [
          { role: "system", content: ANALYSIS_SYSTEM },
          { role: "user", content: analysisUser(jobDescription) },
        ],
        json: true,
        temperature: 0,
        maxTokens: 4000,
      });
      return parseRequirements(completion.text);
    },
  };
}
