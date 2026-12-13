import { z } from "zod";

import { createParserFor } from "@/adapters/parse";
import { createRenderer } from "@/adapters/render";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import {
  MongoRunRepository,
  MongoVersionRepository,
} from "@/adapters/persistence/mongo/run-repository";
import { MongoRunLockRepository } from "@/adapters/persistence/mongo/run-lock-repository";
import { MongoUsageRepository } from "@/adapters/persistence/mongo/usage-repository";
import { getBlobStore } from "@/adapters/blob";
import { getLlmGateway } from "@/adapters/llm";
import {
  runTailoringJob,
  type RunTailoringDeps,
  type RunTailoringInput,
} from "@/application/tailoring/run-tailoring";
import { UsageService } from "@/application/usage/usage-service";
import type { ProgressSink } from "@/domain/tailoring/progress";
import { PROMPT_VERSION } from "@/pipelines/tailoring/prompts";
import { runTailoring } from "@/pipelines/tailoring/graph";
import { AppError, toPublicError } from "@/lib/errors";
import { serverEnv } from "@/lib/env";
import { requestLogger } from "@/lib/logger";
import { handler, jsonOk, rateLimitHeaders, takeAiToken } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { SSE_HEARTBEAT_MS, eventStreamResponse, sseBytes, sseComment, sseFrame } from "@/lib/sse";

/**
 * Create a tailoring run (R-40, R-42, R-46, R-72, R-80).
 *
 * A client that asks for `text/event-stream` gets the run as it happens: one `progress` event per
 * stage, a comment heartbeat every 15 s, and exactly one terminal event — `done` with the same
 * payload the JSON response carries, or `error` with the public error envelope. Clients that send
 * a normal `Accept` header keep the synchronous JSON path, because a crawler or an internal caller
 * should not have to parse a stream to read one run.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  resumeId: z.string().regex(/^[0-9a-f]{24}$/, "resumeId must be a 24-character hex id"),
  jobDescription: z.string().min(40).max(20_000),
  jobTitle: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
});

/** Usage accounting wiring (US-71/72): caps and cost rates come from validated env. */
function buildUsageService(requestId: string, userId: string): UsageService {
  const env = serverEnv();
  const log = requestLogger(requestId, userId);
  return new UsageService({
    usage: new MongoUsageRepository(),
    dailyRunCap: env.DAILY_RUN_CAP,
    dailyUploadCap: env.DAILY_UPLOAD_CAP,
    monthlyBudgetUsd: env.MONTHLY_BUDGET_USD,
    inputUsdPer1k: env.LLM_INPUT_USD_PER_1K,
    outputUsdPer1k: env.LLM_OUTPUT_USD_PER_1K,
    warn: (msg, fields) => log.warn(fields, msg),
  });
}

function buildDeps(onProgress?: ProgressSink): RunTailoringDeps {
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
        { document: input.document, jobDescription: input.jobDescription },
      ),
    model: env.LLM_MODEL_REWRITE,
    promptVersion: PROMPT_VERSION,
    ...(onProgress ? { onProgress } : {}),
  };
}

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

  // Daily run cap + monthly budget guard run after the rate limit and before any model spend.
  const usageService = buildUsageService(requestId, user.id);
  const budgetState = await usageService.assertRunAllowed(user.id);
  const budgetHeaders: Record<string, string> =
    budgetState === "disabled" ? {} : { "x-budget-state": budgetState };

  const input: RunTailoringInput = {
    userId: user.id,
    resumeId: parsed.data.resumeId,
    jobDescription: parsed.data.jobDescription,
    ...(parsed.data.jobTitle ? { jobTitle: parsed.data.jobTitle } : {}),
    ...(parsed.data.company ? { company: parsed.data.company } : {}),
  };

  const wantsStream = (request.headers.get("accept") ?? "").includes("text/event-stream");
  if (!wantsStream) {
    const result = await runTailoringJob(buildDeps(), input);
    // Usage is recorded only after a successful run; failure paths above never reach here, so a
    // failed run does not consume daily quota or budget in the usage counters.
    await usageService.recordRun(user.id, result.run.tokensIn, result.run.tokensOut);
    return jsonOk(
      {
        run: result.run,
        version: result.version,
        fidelity: result.fidelity,
        repairs: result.repairs,
        changes: result.changes,
      },
      {
        status: 201,
        requestId,
        headers: { ...rateLimitHeaders(limit.result), ...budgetHeaders },
      },
    );
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(sseBytes(chunk));
        } catch {
          closed = true;
        }
      };
      const send = (event: string, data: unknown) => write(sseFrame(event, data));

      const heartbeat = setInterval(() => write(sseComment()), SSE_HEARTBEAT_MS);
      const stop = () => {
        clearInterval(heartbeat);
        closed = true;
      };

      // A disconnected client stops the writes; the run itself is not cancelled mid-model call,
      // because a half-applied version would be worse than an orphaned run record.
      request.signal.addEventListener("abort", stop);

      void (async () => {
        try {
          const result = await runTailoringJob(
            buildDeps((event) => send("progress", event)),
            input,
          );
          // Only successful runs are recorded; a failure above is sent as `error` and records
          // nothing. A recording failure must not turn a completed run into an error event.
          try {
            await usageService.recordRun(user.id, result.run.tokensIn, result.run.tokensOut);
          } catch (error) {
            requestLogger(requestId, user.id).warn(
              { err: error, runId: result.run.id },
              "failed to record run usage",
            );
          }
          send("done", {
            pct: 100,
            versionId: result.version.id,
            tokens: { in: result.run.tokensIn, out: result.run.tokensOut },
            run: result.run,
            version: result.version,
            fidelity: result.fidelity,
            repairs: result.repairs,
            changes: result.changes,
          });
        } catch (error) {
          const { body: failure } = toPublicError(error, requestId);
          send("error", failure.error);
        } finally {
          stop();
          try {
            controller.close();
          } catch {
            // The consumer already closed the stream.
          }
        }
      })();
    },
  });

  return eventStreamResponse(stream, {
    requestId,
    headers: { ...rateLimitHeaders(limit.result), ...budgetHeaders },
  });
});
