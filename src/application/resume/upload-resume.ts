import type { ParsedDocument } from "@/domain/document/types";
import { validateUpload } from "@/domain/resume/upload-rules";
import type { ResumeRecord } from "@/domain/resume/types";
import type { BlobStore } from "@/ports/blob-store";
import type { ResumeRepository } from "@/ports/resume-repository";
import { newObjectIdHex } from "@/lib/ids";

/**
 * Upload use case (US-20, R-10, R-11).
 *
 * Order matters: the original is stored before the record exists, so a resume in the database
 * always has its bytes. If recording fails, the artifact is removed again rather than leaked.
 */
export interface UploadResumeDeps {
  repository: ResumeRepository;
  blobStore: BlobStore;
  parse: (input: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  }) => Promise<ParsedDocument>;
}

export interface UploadResumeInput {
  userId: string;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  label?: string;
}

export async function uploadResume(
  deps: UploadResumeDeps,
  input: UploadResumeInput,
): Promise<ResumeRecord> {
  const validated = validateUpload({ filename: input.filename, size: input.bytes.byteLength });
  const id = newObjectIdHex();
  const key = `u/${input.userId}/r/${id}/source.${validated.extension}`;

  // Parsers may transfer the buffer they are given (pdf.js does), so they get a copy: the
  // original bytes are the artifact and must survive the parse unchanged.
  const parsed = await deps.parse({
    filename: validated.filename,
    mimeType: input.mimeType,
    bytes: input.bytes.slice(),
  });

  const blob = await deps.blobStore.put(key, input.bytes, {
    contentType: contentTypeFor(validated.format),
  });

  try {
    return await deps.repository.create({
      id,
      userId: input.userId,
      label: input.label?.trim() || defaultLabel(validated.filename),
      format: parsed.format,
      fidelity: parsed.fidelity,
      status: "parsed",
      source: {
        key: blob.key,
        sha256: blob.sha256,
        bytes: blob.bytes,
        filename: validated.filename,
        mimeType: contentTypeFor(validated.format),
      },
      sectionCount: parsed.metadata.sectionCount,
      blockCount: parsed.metadata.blockCount,
    });
  } catch (error) {
    await deps.blobStore.delete(key).catch(() => undefined);
    throw error;
  }
}

function defaultLabel(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, "");
  return base.length > 0 ? base : "Resume";
}

export function contentTypeFor(format: "docx" | "pdf" | "latex"): string {
  switch (format) {
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "pdf":
      return "application/pdf";
    case "latex":
      return "application/x-tex";
    default: {
      const exhaustive: never = format;
      throw new Error(`Unhandled format: ${String(exhaustive)}`);
    }
  }
}
