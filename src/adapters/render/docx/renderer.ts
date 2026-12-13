import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

import type { ParsedDocument } from "@/domain/document/types";
import type { DocumentRenderer, RenderRequest, RenderResult } from "@/ports/document-renderer";
import { AppError } from "@/lib/errors";

/**
 * DOCX renderer (ADR-0003, R-52).
 *
 * In-place, at the XML level: the package is unzipped, only the addressed paragraph's first text
 * run is rewritten, and every other byte — styles, numbering, headers, relationships, section
 * properties, other runs' formatting — is carried over untouched. That is what makes a tailored
 * DOCX keep its layout instead of becoming a lookalike.
 *
 * Paragraph locators are positional (`p<n>`), matching the parser's document-order counter. A
 * document whose structure we cannot address safely (text boxes, content controls) is refused.
 */
const DOCUMENT_PATH = "word/document.xml";
const PARAGRAPH_OPEN = /<w:p(?=[\s>/])/g;
const TEXT_NODE = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g;

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Spans of top-level `<w:p>` elements, in document order. Nested paragraphs are skipped. */
export function findParagraphSpans(xml: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  let cursor = 0;

  while (cursor < xml.length) {
    PARAGRAPH_OPEN.lastIndex = cursor;
    const open = PARAGRAPH_OPEN.exec(xml);
    if (open === null) break;

    const start = open.index;
    let depth = 0;
    let end = -1;
    const scan = /<w:p(?=[\s>/])|<\/w:p>/g;
    scan.lastIndex = start;

    for (let match = scan.exec(xml); match !== null; match = scan.exec(xml)) {
      if (match[0].startsWith("</")) {
        depth -= 1;
        if (depth === 0) {
          end = match.index + match[0].length;
          break;
        }
      } else {
        depth += 1;
      }
    }

    if (end === -1) break;
    spans.push({ start, end });
    cursor = end;
  }

  return spans;
}

/**
 * Replace the paragraph's text, keeping paragraph properties and per-run formatting.
 *
 * The new text is distributed across the existing runs proportionally to their original
 * lengths (last run takes the remainder), so a bullet like "**Reduced latency:** cut p99…"
 * keeps its bold lead-in instead of collapsing the whole paragraph into the first run's
 * style. Run properties themselves are never touched — only each `<w:t>` body changes.
 */
export function replaceParagraphText(paragraphXml: string, text: string): string {
  const openEnd = paragraphXml.indexOf(">");
  if (openEnd === -1) return paragraphXml;

  const prefix = paragraphXml.slice(0, openEnd + 1);
  const rest = paragraphXml.slice(openEnd + 1);
  const pPr = /^<w:pPr>[\s\S]*?<\/w:pPr>/.exec(rest);
  const head = prefix + (pPr?.[0] ?? "");
  const body = rest.slice(pPr?.[0].length ?? 0, rest.length - "</w:p>".length);

  const matches = [...body.matchAll(TEXT_NODE)];
  if (matches.length === 0) return paragraphXml;

  const innerLength = (nodeXml: string): number => {
    const inner = nodeXml
      .replace(/^<w:t[^>]*>/, "")
      .replace(/<\/w:t>$/, "")
      .replace(/&[^;]+;/g, "x");
    return inner.length;
  };
  const lengths = matches.map((match) => innerLength(match[0]));
  const totalLength = lengths.reduce((sum, length) => sum + length, 0);

  // Boundaries between runs: proportional to original run lengths, snapped to the
  // nearest space so a bold lead-in does not end mid-word ("Redis-back|ed").
  const boundaries: number[] = [0];
  if (totalLength > 0) {
    let cumulative = 0;
    for (let index = 0; index < lengths.length - 1; index += 1) {
      cumulative += lengths[index] ?? 0;
      const ideal = Math.round((text.length * cumulative) / totalLength);
      let boundary = ideal;
      for (let offset = 0; offset <= text.length; offset += 1) {
        if (text[ideal + offset] === " ") {
          boundary = ideal + offset;
          break;
        }
        if (ideal - offset >= 0 && text[ideal - offset] === " ") {
          boundary = ideal - offset;
          break;
        }
        if (ideal + offset >= text.length && ideal - offset < 0) break;
      }
      boundaries.push(
        Math.max(boundaries[boundaries.length - 1] ?? 0, Math.min(boundary, text.length)),
      );
    }
  }
  boundaries.push(text.length);

  const sliceFor = (index: number): string => {
    if (totalLength === 0) return index === 0 ? text : "";
    return text.slice(boundaries[index] ?? 0, boundaries[index + 1] ?? text.length);
  };

  let output = "";
  let lastIndex = 0;
  matches.forEach((match, index) => {
    output += body.slice(lastIndex, match.index);
    output += `<w:t xml:space="preserve">${escapeXml(sliceFor(index))}</w:t>`;
    lastIndex = match.index + match[0].length;
  });
  output += body.slice(lastIndex);

  return `${head}${output}</w:p>`;
}

export class DocxRenderer implements DocumentRenderer {
  readonly format = "docx" as const;

  async render(request: RenderRequest): Promise<RenderResult> {
    const { document } = request;

    if (document.format !== "docx") {
      throw new AppError("RENDER_FAILED", "This document is not DOCX");
    }
    if (document.fidelity !== "high") {
      throw new AppError(
        "RENDER_FAILED",
        "This DOCX contains structures that cannot be edited in place",
        { details: { warnings: document.metadata.warnings.map((warning) => warning.code) } },
      );
    }

    let archive: Record<string, Uint8Array>;
    try {
      archive = unzipSync(request.sourceBytes);
    } catch (error) {
      throw new AppError("RENDER_FAILED", "The source file is not a readable DOCX", {
        cause: error,
      });
    }

    const documentBytes = archive[DOCUMENT_PATH];
    if (documentBytes === undefined) {
      throw new AppError("RENDER_FAILED", "The DOCX has no word/document.xml");
    }

    const xml = strFromU8(documentBytes);
    const spans = findParagraphSpans(xml);
    const edits = collectEdits(document, request.rewrites, spans.length);

    let rendered = xml;
    for (const edit of edits.sort((left, right) => right.index - left.index)) {
      const span = spans[edit.index];
      if (span === undefined) {
        throw new AppError("RENDER_FAILED", "A block locator does not match the document", {
          details: { blockId: edit.blockId, ref: edit.ref },
        });
      }
      const original = rendered.slice(span.start, span.end);
      rendered =
        rendered.slice(0, span.start) +
        replaceParagraphText(original, edit.text) +
        rendered.slice(span.end);
    }

    const output = zipSync({ ...archive, [DOCUMENT_PATH]: strToU8(rendered) }, { level: 6 });

    return {
      bytes: new Uint8Array(output),
      format: "docx",
      appliedBlocks: edits.length,
      skippedBlocks: countSkipped(document, request.rewrites),
    };
  }
}

interface Edit {
  blockId: string;
  ref: string;
  index: number;
  text: string;
}

function collectEdits(
  document: ParsedDocument,
  rewrites: Record<string, string>,
  paragraphCount: number,
): Edit[] {
  const edits: Edit[] = [];

  for (const section of document.sections) {
    for (const block of section.blocks) {
      const next = rewrites[block.id];
      if (next === undefined || next === block.text) continue;
      // Headings keep their text: renaming a section would fail the structural round trip.
      if (block.type === "heading") continue;

      const ref = block.source.ref ?? "";
      const match = /^p(\d+)$/.exec(ref);
      if (match === null) {
        throw new AppError("RENDER_FAILED", "A block has no paragraph locator", {
          details: { blockId: block.id, ref },
        });
      }

      const index = Number(match[1]);
      if (index >= paragraphCount) {
        throw new AppError("RENDER_FAILED", "A block locator is outside the document", {
          details: { blockId: block.id, ref },
        });
      }

      edits.push({ blockId: block.id, ref, index, text: next });
    }
  }

  return edits;
}

function countSkipped(document: ParsedDocument, rewrites: Record<string, string>): number {
  return document.sections
    .flatMap((section) => section.blocks)
    .filter((block) => rewrites[block.id] !== undefined && block.type === "heading").length;
}
