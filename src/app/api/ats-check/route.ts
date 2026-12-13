import { z } from "zod";

import { runAtsCheck } from "@/application/ats/run-ats-check";
import { buildAtsCheckDeps } from "@/app/api/ats-check/deps";
import { AppError } from "@/lib/errors";
import { handler, jsonOk, rateLimitHeaders, takeAiToken } from "@/lib/http";
import { requireUser } from "@/lib/session";

/**
 * ATS format check for one of the caller's resumes.
 *
 * Without a job description this is a purely deterministic format check and
 * spends no AI quota. When a job description is supplied, one AI token is
 * taken before the use case runs, because the coverage check needs an LLM
 * requirements-extraction call; the rate-limit headers ride on the response.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  resumeId: z.string().regex(/^[0-9a-f]{24}$/, "resumeId must be a 24-character hex id"),
  jobDescription: z.string().trim().min(40).max(20_000).optional(),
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
    throw new AppError("VALIDATION_FAILED", "The ATS check request is invalid", {
      details: parsed.error.issues.slice(0, 5).map((issue) => ({
        field: issue.path.join(".") || "(root)",
        reason: issue.message,
      })),
    });
  }

  const { resumeId, jobDescription } = parsed.data;

  const limit = jobDescription !== undefined ? await takeAiToken(user.id) : undefined;

  const report = await runAtsCheck(buildAtsCheckDeps(), {
    userId: user.id,
    resumeId,
    ...(jobDescription !== undefined ? { jobDescription } : {}),
  });

  return jsonOk(
    { report },
    {
      status: 200,
      requestId,
      headers: limit ? rateLimitHeaders(limit.result) : {},
    },
  );
});
