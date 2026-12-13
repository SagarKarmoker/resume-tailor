import { createHash } from "node:crypto";

import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoVersionRepository } from "@/adapters/persistence/mongo/run-repository";
import { getBlobStore } from "@/adapters/blob";
import { AppError } from "@/lib/errors";
import { handler } from "@/lib/http";
import { requireUser } from "@/lib/session";

/**
 * Download a generated version (R-58, R-63).
 *
 * Authorisation is checked before storage is touched, and the checksum stored with the version is
 * verified on read, so a corrupted artifact surfaces as `ARTIFACT_CORRUPT` instead of being served.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INLINE_CONTENT_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  latex: "text/x-tex; charset=utf-8",
} as const;

export const GET = handler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const user = await requireUser();
    const { id } = await context.params;

    const version = await new MongoVersionRepository().findForUser(user.id, id);
    if (version === undefined) {
      throw new AppError("NOT_FOUND", "Version not found");
    }

    const bytes = await getBlobStore().get(version.blobKey);
    const checksum = createHash("sha256").update(bytes).digest("hex");
    if (checksum !== version.sha256) {
      throw new AppError("ARTIFACT_CORRUPT", "The stored version failed its checksum");
    }

    const extension = version.format === "latex" ? "tex" : version.format;
    // The tailored file downloads under the ORIGINAL uploaded filename — identical
    // name and extension, so it replaces/updates the user's own file seamlessly.
    // (The version label/jobTitle is display metadata, not a file name.)
    const resume = await new MongoResumeRepository().findByUserAndId(
      version.userId,
      version.resumeId,
    );
    const filename =
      resume !== undefined
        ? resume.source.filename.replace(/["\r\n]/g, "_")
        : `${version.label.replace(/[^\w.\- ]+/g, "_")}.${extension}`;

    const inline = ((): boolean => {
      try {
        return new URL(request.url).searchParams.get("inline") === "1";
      } catch {
        try {
          return new URL(request.url, "http://localhost").searchParams.get("inline") === "1";
        } catch {
          return false;
        }
      }
    })();

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": inline ? INLINE_CONTENT_TYPES[version.format] : "application/octet-stream",
        "content-disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
        "content-length": String(bytes.byteLength),
        "x-request-id": requestId,
        "cache-control": "private, no-store",
      },
    });
  },
);
