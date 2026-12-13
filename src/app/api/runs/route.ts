import { z } from "zod";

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
import { runTailoringJob } from "@/application/tailoring/run-tailoring";
import { PROMPT_VERSION } from "@/pipelines/tailoring/prompts";
import { runTailoring } from "@/pipelines/tailoring/graph";
import { AppError } from "@/lib/errors";
import { serverEnv } from "@/lib/env";
import { handler, jsonOk, rateLimitHeaders, takeAiToken } from "@/lib/http";
import { requireUser } from "@/lib/session";

/**
 * Create a tailoring run (R-40, R-42, R-46, R-80).
 *
 * Synchronous for now: the client waits for the validated version. Streaming progress and a queue
 * are the next step; the response shape already matches what the SSE endpoint will emit.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  resumeId: z.string().regex(/^[0-9a-f]{24}$/, "resumeId must be a 24-character hex id"),
  jobDescription: z.string().min(40).max(20_000),
  jobTitle: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
});

export const POST = handler(async (request, _context, requestId) => {
  const user = await requireUser();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AppError("VALIDATION_FAILED", "Send a JSON body");
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError("VALIDATION_FAILED", "The run request is invalid", {
      details: parsed.error.issues.slice(0, 5).map((issue) => ({
        field: issue.path.join(".") || "(root)",
        reason: issue.message,
      })),
    });
  }

  const limit = await takeAiToken(user.id);
  const env = serverEnv();

  const result = await runTailoringJob(
    {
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
          },
          { document: input.document, jobDescription: input.jobDescription },
        ),
      model: env.LLM_MODEL_REWRITE,
      promptVersion: PROMPT_VERSION,
    },
    {
      userId: user.id,
      resumeId: parsed.data.resumeId,
      jobDescription: parsed.data.jobDescription,
      ...(parsed.data.jobTitle ? { jobTitle: parsed.data.jobTitle } : {}),
      ...(parsed.data.company ? { company: parsed.data.company } : {}),
    },
  );

  return jsonOk(
    {
      run: result.run,
      version: result.version,
      fidelity: result.fidelity,
      repairs: result.repairs,
      changes: result.changes,
    },
    { status: 201, requestId, headers: rateLimitHeaders(limit.result) },
  );
});
