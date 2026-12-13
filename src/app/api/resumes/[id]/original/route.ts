import { createHash } from "node:crypto";

import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { getBlobStore } from "@/adapters/blob";
import { AppError } from "@/lib/errors";
import { handler } from "@/lib/http";
import { requireUser } from "@/lib/session";

/**
 * Download a resume's immutable original upload (R-51, R-63).
 *
 * Authorisation is checked before storage is touched, and the checksum stored at upload
 * is verified on read, so a corrupted artifact surfaces as `ARTIFACT_CORRUPT`.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const user = await requireUser();
    const { id } = await context.params;

    const resume = await new MongoResumeRepository().findByUserAndId(user.id, id);
    if (resume === undefined || resume.deletedAt !== undefined) {
      throw new AppError("NOT_FOUND", "Resume not found");
    }

    const bytes = await getBlobStore().get(resume.source.key);
    const checksum = createHash("sha256").update(bytes).digest("hex");
    if (checksum !== resume.source.sha256) {
      throw new AppError("ARTIFACT_CORRUPT", "The stored original failed its checksum");
    }

    const filename = resume.source.filename.replace(/["\r\n]/g, "_");
    // ?inline=1 serves the original inline (before-preview on the version page);
    // the default remains a download attachment.
    const inline = new URL(request.url).searchParams.get("inline") === "1";

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": inline ? resume.source.mimeType : "application/octet-stream",
        "content-disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
        "content-length": String(bytes.byteLength),
        "x-request-id": requestId,
        "cache-control": "private, no-store",
      },
    });
  },
);
