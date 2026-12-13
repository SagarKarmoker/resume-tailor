import type { DocumentFormat } from "@/domain/document/types";
import type { DocumentParser, ParseInput } from "@/ports/document-parser";
import { AppError } from "@/lib/errors";
import { serverEnv } from "@/lib/env";

import { DocxParser } from "@/adapters/parse/docx/parser";
import { LatexParser } from "@/adapters/parse/latex/parser";
import { PdfParser } from "@/adapters/parse/pdf/parser";

/**
 * Parser registry (R-12–R-14).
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

/**
 * Race a parse against a deadline (R-18). A parser stuck on a malformed or hostile file must
 * fail the request, not hold it: at `ms` the caller gets `PARSE_FAILED` and the run stops.
 * The underlying promise keeps a catch handler after the race is lost so its late rejection
 * can never surface as an unhandled rejection. A non-positive or non-finite deadline disables
 * the timeout (the parse simply runs).
 */
export async function withParseTimeout<T>(parseFn: () => Promise<T>, ms: number): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) {
    return parseFn();
  }

  const parsePromise = parseFn();
  parsePromise.catch(() => undefined);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new AppError("PARSE_FAILED", "Parsing the resume timed out"));
    }, ms);
  });

  try {
    return await Promise.race([parsePromise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function createParserFor(filename: string, mimeType: string): DocumentParser {
  const parser = createParser(detectFormat(filename, mimeType));

  return {
    format: parser.format,
    name: parser.name,
    version: parser.version,
    // Env is read lazily per parse so merely constructing the registry never requires config.
    parse: (input: ParseInput) =>
      withParseTimeout(() => parser.parse(input), serverEnv().PARSE_TIMEOUT_MS),
  };
}
