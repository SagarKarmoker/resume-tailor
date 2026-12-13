import { MongoUsageRepository } from "@/adapters/persistence/mongo/usage-repository";
import { UsageService } from "@/application/usage/usage-service";
import { serverEnv } from "@/lib/env";
import { handler, jsonOk } from "@/lib/http";
import { requestLogger } from "@/lib/logger";
import { requireUser } from "@/lib/session";

/**
 * Caller's own usage (US-71, US-72): today's counters, month-to-date spend, the configured
 * caps, and the monthly budget state. Zeros when nothing was recorded today. The user id always
 * comes from the session, never the request.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handler(async (_request, _context, requestId) => {
  const user = await requireUser();
  const env = serverEnv();
  const log = requestLogger(requestId, user.id);

  const summary = await new UsageService({
    usage: new MongoUsageRepository(),
    dailyRunCap: env.DAILY_RUN_CAP,
    dailyUploadCap: env.DAILY_UPLOAD_CAP,
    monthlyBudgetUsd: env.MONTHLY_BUDGET_USD,
    inputUsdPer1k: env.LLM_INPUT_USD_PER_1K,
    outputUsdPer1k: env.LLM_OUTPUT_USD_PER_1K,
    warn: (msg, fields) => log.warn(fields, msg),
  }).getSummary(user.id);

  return jsonOk(summary, { requestId });
});
