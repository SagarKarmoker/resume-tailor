import type { DocumentFormat } from "@/domain/document/types";
import { AppError } from "@/lib/errors";

/**
 * Upload rules (R-10, R-16, NFR-13).
 *
 * Deliberately independent of the parser registry: format detection here is about what the
 * product accepts, while the registry is about which adapter handles the bytes. Both must agree,
 * and a test asserts that they do.
 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const BY_EXTENSION: Record<string, DocumentFormat> = {
  docx: "docx",
  pdf: "pdf",
  tex: "latex",
  latex: "latex",
};

const EXTENSION_FOR: Record<DocumentFormat, string> = {
  docx: "docx",
  pdf: "pdf",
  latex: "tex",
};

export interface ValidatedUpload {
  format: DocumentFormat;
  /** Safe display/storage filename: no directories, no control characters. */
  filename: string;
  /** Extension used for artifact keys. */
  extension: string;
}

export function sanitizeFilename(input: string): string {
  const base = input.split(/[\\/]/).pop() ?? "resume";
  const cleaned = base
    // eslint-disable-next-line no-control-regex -- control characters are what we remove
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/[^\w.\- ]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);

  return cleaned.length > 0 ? cleaned : "resume";
}

function extensionOf(filename: string): string {
  const parts = filename.toLowerCase().split(".");
  return parts.length > 1 ? (parts.pop() ?? "") : "";
}

export function validateUpload(input: { filename: string; size: number }): ValidatedUpload {
  const filename = sanitizeFilename(input.filename);
  const extension = extensionOf(filename);

  if (input.size === 0) {
    throw new AppError("VALIDATION_FAILED", "The file is empty");
  }

  if (input.size > MAX_UPLOAD_BYTES) {
    throw new AppError("VALIDATION_FAILED", "The file is larger than the 10 MB limit", {
      details: { maxBytes: MAX_UPLOAD_BYTES, receivedBytes: input.size },
    });
  }

  const format = BY_EXTENSION[extension];
  if (format === undefined) {
    throw new AppError(
      "UNSUPPORTED_FORMAT",
      "Only DOCX, PDF and LaTeX (.tex) resumes are supported",
      {
        details: { filename },
      },
    );
  }

  return { format, filename, extension: EXTENSION_FOR[format] };
}

export function extensionFor(format: DocumentFormat): string {
  return EXTENSION_FOR[format];
}
