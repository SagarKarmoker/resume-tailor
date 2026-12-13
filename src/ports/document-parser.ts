import type { DocumentFormat, ParsedDocument } from "@/domain/document/types";

/**
 * Parser port (R-12–R-14, R-50–R-57).
 *
 * One implementation per container format. Parsers never throw format-specific errors: they
 * fail with `PARSE_FAILED` / `UNSUPPORTED_FORMAT` so the edge can map them consistently.
 */
export interface ParseInput {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface DocumentParser {
  readonly format: DocumentFormat;
  readonly name: string;
  readonly version: string;
  parse(input: ParseInput): Promise<ParsedDocument>;
}
