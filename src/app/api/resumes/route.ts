import { getBlobStore } from "@/adapters/blob";
import { createParserFor } from "@/adapters/parse";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { uploadResume } from "@/application/resume/upload-resume";
import { MAX_UPLOAD_BYTES } from "@/domain/resume/upload-rules";
import { AppError } from "@/lib/errors";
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

  return jsonOk({ resume }, { status: 201, requestId });
});
