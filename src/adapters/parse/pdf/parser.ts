import { extractText } from "unpdf";

import { createParsedDocument } from "@/domain/document/compose";
import type { BlockType, ParseWarning, RawSection } from "@/domain/document/types";
import type { DocumentParser, ParseInput } from "@/ports/document-parser";
import { AppError } from "@/lib/errors";

/**
 * PDF parser (R-13, R-56).
 *
 * PDF is a delivery format, not an editable one: text order and styling are recovered on a
 * best-effort basis, so this parser documents itself as low fidelity and the UI must present
 * PDF-origin documents as text for review rather than pretending they will round-trip.
 */
const PARSER_NAME = "pdf-text";
const PARSER_VERSION = "1.0.0";

const HEADING_HINT =
  /^(summary|profile|experience|employment|education|skills|projects|certifications|awards|languages|interests|publications|volunteering|references)\b/i;

function splitParagraphs(pageText: string): string[] {
  const lines = pageText
    .split("\n")
    .map((line) => line.replace(/\s+$/g, "").trim())
    .filter((line) => line.length > 0);

  const paragraphs: string[] = [];
  let buffer: string[] = [];

  for (const line of lines) {
    buffer.push(line);
    // A sentence boundary is the only reliable signal available without font data.
    if (/[.!?;:]$/.test(line)) {
      paragraphs.push(buffer.join(" "));
      buffer = [];
    }
  }
  if (buffer.length > 0) paragraphs.push(buffer.join(" "));

  return paragraphs;
}

function classify(text: string): BlockType {
  const trimmed = text.trim();
  if (trimmed.length === 0) return "paragraph";
  if (HEADING_HINT.test(trimmed) && trimmed.length <= 60) return "heading";
  if (/^[-•·▪◦]\s+/.test(trimmed)) return "list-item";
  return "paragraph";
}

export async function parsePdf(
  bytes: Uint8Array,
): Promise<ReturnType<typeof createParsedDocument>> {
  let pages: string[];
  try {
    // pdf.js transfers the ArrayBuffer to its worker, DETACHING the caller's buffer.
    // Hand it a copy so the caller's bytes stay usable (upload stores the original after
    // parsing; the run pipeline stores rendered bytes after the round-trip re-parse).
    const result = await extractText(bytes.slice(), { mergePages: false });
    pages = result.text;
  } catch (error) {
    throw new AppError(
      "PARSE_FAILED",
      "The PDF could not be read. Encrypted PDFs are not supported.",
      {
        cause: error,
      },
    );
  }

  if (pages.length === 0 || pages.every((page) => page.trim().length === 0)) {
    throw new AppError(
      "PARSE_FAILED",
      "No selectable text was found. Scanned PDFs need OCR, which is out of scope for the MVP.",
    );
  }

  const warnings: ParseWarning[] = [
    {
      code: "PDF_NO_STYLE_INFO",
      message: "PDF styling cannot be inspected; edits are shown as plain text and re-rendered",
    },
    {
      code: "PDF_TEXT_ONLY",
      message: "Columns, tables and text boxes are flattened in reading order",
    },
  ];

  const sections: RawSection[] = pages
    .map((pageText, pageIndex) => ({
      title: `Page ${pageIndex + 1}`,
      blocks: splitParagraphs(pageText).map((text) => ({
        type: classify(text),
        text,
        path: `page${pageIndex + 1}`,
      })),
    }))
    .filter((section) => section.blocks.length > 0);

  return createParsedDocument({
    format: "pdf",
    fidelity: "low",
    sections,
    bytes: bytes.byteLength,
    parser: PARSER_NAME,
    parserVersion: PARSER_VERSION,
    warnings,
  });
}

export class PdfParser implements DocumentParser {
  readonly format = "pdf" as const;
  readonly name = PARSER_NAME;
  readonly version = PARSER_VERSION;

  async parse(input: ParseInput) {
    return parsePdf(input.bytes);
  }
}
