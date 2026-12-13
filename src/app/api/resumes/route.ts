import { getBlobStore } from "@/adapters/blob";
import { createParserFor } from "@/adapters/parse";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoUsageRepository } from "@/adapters/persistence/mongo/usage-repository";
import { uploadResume } from "@/application/resume/upload-resume";
import { UsageService } from "@/application/usage/usage-service";
import { MAX_UPLOAD_BYTES } from "@/domain/resume/upload-rules";
import { AppError } from "@/lib/errors";
import { serverEnv } from "@/lib/env";
import { requestLogger } from "@/lib/logger";
import { handler, jsonOk } from "@/lib/http";
import { requireUser } from "@/lib/session";

/**
 * Resume collection endpoints (R-10, R-17).
 *
 * Everything user-scoped takes the id from the session, never from the request. The upload path
 * stores the original unchanged, parses it once, and returns the record the list shows.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Usage accounting wiring (R-19): the daily upload cap is checked before storing anything. */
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

export const GET = handler(async (_request, _context, requestId) => {
  const user = await requireUser();
  const items = await new MongoResumeRepository().listForUser(user.id, { limit: 50 });

  return jsonOk({ items }, { requestId });
});

export const POST = handler(async (request, _context, requestId) => {
  const user = await requireUser();

  // Reject an obviously oversized body before buffering it.
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES + 256 * 1024) {
    throw new AppError("VALIDATION_FAILED", "The upload is larger than the 10 MB limit", {
      details: { maxBytes: MAX_UPLOAD_BYTES },
    });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new AppError("VALIDATION_FAILED", "Send the resume as multipart/form-data");
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    throw new AppError("VALIDATION_FAILED", "Attach the resume as the 'file' field");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError("VALIDATION_FAILED", "The file is larger than the 10 MB limit", {
      details: { maxBytes: MAX_UPLOAD_BYTES, receivedBytes: file.size },
    });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  // Daily upload quota (R-19) is checked after basic validation, before anything is stored.
  const usageService = buildUsageService(requestId, user.id);
  await usageService.assertUploadAllowed(user.id);

  const resume = await uploadResume(
    {
      repository: new MongoResumeRepository(),
      blobStore: getBlobStore(),
      parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
    },
    {
      userId: user.id,
      filename: file.name,
      mimeType: file.type,
      bytes,
    },
  );

  // Count only uploads that actually landed; a failed parse/store above records nothing.
  await usageService.recordUpload(user.id);

  return jsonOk({ resume }, { status: 201, requestId });
});
