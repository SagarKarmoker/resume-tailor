import { z } from "zod";

import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoRunRepository } from "@/adapters/persistence/mongo/run-repository";
import { MongoUsageRepository } from "@/adapters/persistence/mongo/usage-repository";
import { buildRunDeps } from "@/app/api/runs/deps";
import { applyChat } from "@/application/chat/apply-chat";
import { UsageService } from "@/application/usage/usage-service";
import { AppError } from "@/lib/errors";
import { serverEnv } from "@/lib/env";
import { requestLogger } from "@/lib/logger";
import { handler, jsonOk, rateLimitHeaders, takeAiToken } from "@/lib/http";
import { isObjectIdHex } from "@/lib/ids";
import { requireUser } from "@/lib/session";

/**
 * Chat apply-to-version (US-64, R-74, O-10): behind `FEATURE_CHAT_APPLY`, the client sends the
 * last assistant suggestion as `instructions` and the server runs a normal tailoring job against
 * the latest completed run's job description. JSON only — no stream. Usage gating/recording
 * mirrors the runs route (`assertRunAllowed`/`recordRun`, `x-budget-state` header); the flag,
 * ownership and latest-run checks live in the `applyChat` use case.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  instructions: z.string().trim().min(1, "Send the suggestion to apply").max(2_000),
});

/** Usage accounting wiring (US-72), identical to the runs route. */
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

function requireResumeId(id: string): string {
  if (!isObjectIdHex(id)) {
    throw new AppError("NOT_FOUND", "Resume not found");
  }
  return id;
}

export const POST = handler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const user = await requireUser();
    const { id } = await context.params;
    const resumeId = requireResumeId(id);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppError("VALIDATION_FAILED", "Send a JSON body");
    }

    const parsed = BodySchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError("VALIDATION_FAILED", "The chat apply request is invalid", {
        details: parsed.error.issues.slice(0, 5).map((issue) => ({
          field: issue.path.join(".") || "(root)",
          reason: issue.message,
        })),
      });
    }

    // Gate before any rate-limit or budget spend: a disabled feature must cost nothing.
    if (serverEnv().FEATURE_CHAT_APPLY !== "true") {
      throw new AppError("FORBIDDEN", "Chat apply is not enabled");
    }

    const limit = await takeAiToken(user.id);

    // Daily run cap + monthly budget guard run after the rate limit and before any model spend,
    // exactly as the runs route does.
    const usageService = buildUsageService(requestId, user.id);
    const budgetState = await usageService.assertRunAllowed(user.id);
    const budgetHeaders: Record<string, string> =
      budgetState === "disabled" ? {} : { "x-budget-state": budgetState };

    const result = await applyChat(
      {
        resumes: new MongoResumeRepository(),
        runs: new MongoRunRepository(),
        buildTailoringDeps: () => buildRunDeps(),
        chatApplyEnabled: serverEnv().FEATURE_CHAT_APPLY === "true",
      },
      {
        userId: user.id,
        resumeId,
        instructions: parsed.data.instructions,
      },
    );

    // Usage is recorded only after a successful run, as in the runs route.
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
  },
);
