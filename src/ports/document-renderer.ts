import type { DocumentFormat, ParsedDocument } from "@/domain/document/types";

/**
 * Renderer port (R-50, ADR-0003/0004/0009).
 *
 * A renderer receives the parsed source document, the original bytes and the accepted rewrites,
 * and returns a new file. It may never invent a document: rewrites are addressed by block id and
 * everything not addressed must survive untouched.
 */
export interface RenderRequest {
  document: ParsedDocument;
  sourceBytes: Uint8Array;
  rewrites: Record<string, string>;
}

export interface RenderResult {
  bytes: Uint8Array;
  format: DocumentFormat;
  /** Blocks whose text was replaced. */
  appliedBlocks: number;
  /** Blocks the renderer refused to touch (headings, locked or unsupported blocks). */
  skippedBlocks: number;
}

export interface DocumentRenderer {
  readonly format: DocumentFormat;
  render(request: RenderRequest): Promise<RenderResult>;
}
