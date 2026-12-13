/**
 * Document model (docs/02-architecture/lld.md § Domain).
 *
 * A resume is represented as ordered sections of ordered blocks. The model is deliberately
 * lossy in one direction only: it keeps enough source references to rebuild the original
 * container, but never carries presentation code (OOML, PDF operators, LaTeX commands) into
 * the layer the model edits.
 */
export type DocumentFormat = "docx" | "pdf" | "latex";

/** How much of the original formatting survives a round trip (R-50–R-57). */
export type FidelityClass = "high" | "medium" | "low";

export type BlockType =
  "heading" | "paragraph" | "list-item" | "table-cell" | "contact" | "unknown";

export interface TextHint {
  /** Style name resolved from the container (DOCX style name, LaTeX command, "pdf-text"). */
  styleName?: string;
  fontSizePt?: number;
  bold?: boolean;
  italic?: boolean;
  /** Nesting depth for list items, 0-based. */
  listLevel?: number;
  /** Horizontal alignment detected by the PDF parser (layout-faithful re-render, R-53). */
  align?: "left" | "center" | "right";
  /** X position of the block's first line in PDF points (layout-faithful re-render). */
  xPt?: number;
  /** Baseline Y of the block's first line in PDF points (origin bottom-left). */
  yPt?: number;
  /** Resolved font family name from the PDF parser (e.g. "LiberationSerif-Bold"). */
  fontFamily?: string;
  /** Fill colour of the block's first line as #rrggbb, when recovered from operators. */
  colorHex?: string;
  /** Original line height in points, for reflow-compatible re-rendering. */
  leadingPt?: number;
  /** Original block height (first baseline to last baseline + font size) in points. */
  heightPt?: number;
}

export interface DocumentBlock {
  /** Deterministic id: `s{section}b{index}`. Stable across parses of the same bytes. */
  id: string;
  type: BlockType;
  text: string;
  /** Where this block came from, so a renderer can write back in place. */
  source: { path: string; ref?: string };
  hint: TextHint;
  /** Identity/contact blocks may never be rewritten (R-43). */
  locked: boolean;
  /** Change detection without keeping previous text. */
  textHash: string;
}

export interface DocumentSection {
  id: string;
  title: string;
  blocks: DocumentBlock[];
}

export interface ParseWarning {
  code: string;
  message: string;
  path?: string;
}

export interface ParsedDocument {
  format: DocumentFormat;
  fidelity: FidelityClass;
  sections: DocumentSection[];
  /** LaTeX preamble, preserved byte-for-byte (ADR-0009). */
  preamble?: string;
  /** LaTeX tail after \end{document}; re-attached verbatim. */
  postamble?: string;
  metadata: {
    bytes: number;
    parser: string;
    parserVersion: string;
    sectionCount: number;
    blockCount: number;
    warnings: ParseWarning[];
  };
}

export interface RawBlock {
  type: BlockType;
  text: string;
  path: string;
  ref?: string;
  hint?: TextHint;
}

export interface RawSection {
  title: string;
  blocks: RawBlock[];
}

export function hashText(text: string): string {
  // FNV-1a: cheap, stable, and dependency-free. Not a security primitive.
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function allBlocks(document: ParsedDocument): DocumentBlock[] {
  return document.sections.flatMap((section) => section.blocks);
}

export function blockCount(document: ParsedDocument): number {
  return document.sections.reduce((total, section) => total + section.blocks.length, 0);
}

export function findBlock(document: ParsedDocument, blockId: string): DocumentBlock | undefined {
  for (const section of document.sections) {
    const match = section.blocks.find((block) => block.id === blockId);
    if (match) return match;
  }
  return undefined;
}

export function documentText(document: ParsedDocument): string {
  return document.sections
    .map((section) => `${section.title}\n${section.blocks.map((block) => block.text).join("\n")}`)
    .join("\n");
}

/** Collapse whitespace and drop characters that must never reach a document container. */
export function normalizeText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- stripping control characters is the intent
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/[ \t\u00A0]+/g, " ")
      .replace(/\s*\n\s*/g, "\n")
      .trim()
  );
}
