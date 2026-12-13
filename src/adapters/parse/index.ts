import type { DocumentFormat } from "@/domain/document/types";
import type { DocumentParser } from "@/ports/document-parser";
import { AppError } from "@/lib/errors";

import { DocxParser } from "@/adapters/parse/docx/parser";
import { LatexParser } from "@/adapters/parse/latex/parser";
import { PdfParser } from "@/adapters/parse/pdf/parser";

/**
 * Parser registry (R-11–R-13).
 *
 * Detection prefers the file extension and falls back to the MIME type, because browsers send
 * inconsistent MIME types for `.tex` and for DOCX written by some word processors.
 */
const EXTENSIONS: Record<string, DocumentFormat> = {
  docx: "docx",
  pdf: "pdf",
  tex: "latex",
  latex: "latex",
};

const MIME_TYPES: Record<string, DocumentFormat> = {
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/pdf": "pdf",
  "application/x-tex": "latex",
  "application/x-latex": "latex",
  "text/x-tex": "latex",
  "text/plain": "latex",
};

export function detectFormat(filename: string, mimeType: string): DocumentFormat {
  const extension = filename.toLowerCase().split(".").pop() ?? "";
  const byExtension = EXTENSIONS[extension];
  if (byExtension !== undefined) return byExtension;

  const byMime = MIME_TYPES[mimeType.toLowerCase()];
  if (byMime !== undefined) return byMime;

  throw new AppError(
    "UNSUPPORTED_FORMAT",
    "Only DOCX, PDF and LaTeX (.tex) resumes are supported",
    { details: { filename, mimeType } },
  );
}

const PARSERS: Record<DocumentFormat, () => DocumentParser> = {
  docx: () => new DocxParser(),
  pdf: () => new PdfParser(),
  latex: () => new LatexParser(),
};

export function createParser(format: DocumentFormat): DocumentParser {
  return PARSERS[format]();
}

export function createParserFor(filename: string, mimeType: string): DocumentParser {
  return createParser(detectFormat(filename, mimeType));
}
