import { z } from "zod";

import { createParserFor } from "@/adapters/parse";
import { MongoJobDescriptionRepository } from "@/adapters/persistence/mongo/job-description-repository";
import {
  createJobDescription,
  createJobDescriptionFromText,
  listJobDescriptions,
} from "@/application/job-descriptions/manage-job-descriptions";
import { documentText } from "@/domain/document/types";
import type { JobDescriptionRecord } from "@/ports/job-description-repository";
import { AppError } from "@/lib/errors";
import { serverEnv } from "@/lib/env";
import { handler, jsonOk } from "@/lib/http";
import { requireUser } from "@/lib/session";

import { decodeTextUpload, filenameTitle, isTextUpload } from "./upload-text";

/**
 * Saved job-description library endpoints.
 *
 * `GET` lists the caller's saved descriptions newest-first (limit 50). `POST` accepts either
 * JSON `{title?, company?, text}` (pasted, source "paste") or multipart/form-data with a
 * `file` field (source "upload"): `.txt`/`.md` files are decoded as UTF-8 directly, other
 * files go through the document parser registry and `documentText()`.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const LIST_LIMIT = 50;

const JsonBodySchema = z.object({
  title: z.string().optional(),
  company: z.string().optional(),
  text: z.string(),
});

function serialize(rec: JobDescriptionRecord) {
  return {
    id: rec.id,
    title: rec.title ?? null,
    company: rec.company ?? null,
    text: rec.text,
    source: rec.source,
    createdAt: rec.createdAt.toISOString(),
    updatedAt: rec.updatedAt.toISOString(),
  };
}

async function parseUploadText(
  filename: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<string> {
  const timeoutMs = serverEnv().PARSE_TIMEOUT_MS;
  const parser = createParserFor(filename, mimeType);
  const parsed = await Promise.race([
    parser.parse({ bytes: bytes.slice(), filename, mimeType }),
    new Promise<never>((_resolve, reject) => {
      setTimeout(
        () => reject(new AppError("PARSE_FAILED", "Timed out while reading the file")),
        timeoutMs,
      );
    }),
  ]);
  return documentText(parsed);
}

export const GET = handler(async (_request, _context, requestId) => {
  const user = await requireUser();
  const items = await listJobDescriptions(
    { repo: new MongoJobDescriptionRepository() },
    user.id,
    LIST_LIMIT,
  );
  return jsonOk({ jobDescriptions: items.map(serialize) }, { requestId });
});

export const POST = handler(async (request, _context, requestId) => {
  const user = await requireUser();
  const repo = new MongoJobDescriptionRepository();
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new AppError("VALIDATION_FAILED", "Send the job description as multipart/form-data");
    }

    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new AppError("VALIDATION_FAILED", "Attach the job description as the 'file' field");
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new AppError("VALIDATION_FAILED", "The file is larger than the 5 MB limit", {
        details: { maxBytes: MAX_UPLOAD_BYTES, receivedBytes: file.size },
      });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = isTextUpload(file.name)
      ? decodeTextUpload(bytes)
      : await parseUploadText(file.name, file.type, bytes);

    const titleField = form.get("title");
    const companyField = form.get("company");
    const title =
      typeof titleField === "string" && titleField.trim().length > 0
        ? titleField
        : filenameTitle(file.name);
    const company = typeof companyField === "string" ? companyField : undefined;

    const jobDescription = await createJobDescriptionFromText(
      { repo },
      {
        userId: user.id,
        title,
        ...(company !== undefined ? { company } : {}),
        source: "upload",
        text,
      },
    );
    return jsonOk({ jobDescription: serialize(jobDescription) }, { status: 201, requestId });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AppError("VALIDATION_FAILED", "Send a JSON body");
  }
  const parsed = JsonBodySchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError("VALIDATION_FAILED", "The job description request is invalid", {
      details: parsed.error.issues.slice(0, 5).map((issue) => ({
        field: issue.path.join(".") || "(root)",
        reason: issue.message,
      })),
    });
  }

  const jobDescription = await createJobDescription(
    { repo },
    {
      userId: user.id,
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.company !== undefined ? { company: parsed.data.company } : {}),
      source: "paste",
      text: parsed.data.text,
    },
  );
  return jsonOk({ jobDescription: serialize(jobDescription) }, { status: 201, requestId });
});
