import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

import type { ParsedDocument } from "@/domain/document/types";
import type { DocumentRenderer, RenderRequest, RenderResult } from "@/ports/document-renderer";
import { AppError } from "@/lib/errors";

/**
 * PDF renderer (US-47, R-50/R-53/R-56, ADR-0004 Option A).
 *
 * A PDF has no editable structure, so this renderer does not patch the source bytes: it rebuilds
 * a clean, readable PDF from the parsed sections/blocks with pdf-lib standard fonts. That is the
 * disclosed MEDIUM-fidelity path of ADR-0004 — spacing and page breaks may shift, which is why
 * the round-trip gate uses `comparePdfFidelity` for PDF instead of the strict structural
 * comparator. Unlike DOCX/LaTeX this renderer must accept `fidelity: "low"` documents, because
 * PDF parses are low-fidelity by design (`PdfParser`).
 *
 * Every drawn string is sanitised to WinAnsi-safe text first, so the standard Helvetica fonts
 * never throw on smart quotes, en-dashes or bullets carried in from the source or a rewrite.
 */
const PAGE_WIDTH = 595; // A4, pt
const PAGE_HEIGHT = 842;
const MARGIN = 50;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

const HEADING_SIZE = 15;
const HEADING_LEADING = 19;
const BODY_SIZE = 11;
const BODY_LEADING = 15;
const GAP_AFTER_BLOCK = 6;
const GAP_AFTER_HEADING = 8;
const GAP_AFTER_SECTION = 10;

const REPLACEMENTS: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201A": "'",
  "\u201B": "'",
  "\u2032": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u201E": '"',
  "\u201F": '"',
  "\u00AB": '"',
  "\u00BB": '"',
  "\u2033": '"',
  "\u2010": "-",
  "\u2011": "-",
  "\u2012": "-",
  "\u2013": "-",
  "\u2014": "-",
  "\u2015": "-",
  "\u2212": "-",
  "\u2026": "...",
  "\u2022": "-",
  "\u00B7": "-",
  "\u2023": "-",
  "\u25AA": "-",
  "\u25E6": "-",
  "\u2043": "-",
  "\u00A0": " ",
  "\u200B": "",
  "\uFEFF": "",
  "\u2192": "->",
  "\u2190": "<-",
  "\u21D2": "=>",
  "\u00D7": "x",
  "\u00F7": "/",
  "\u2713": "",
  "\u2714": "",
  "\u2605": "*",
  "\u20AC": "EUR",
  "\u0153": "oe",
  "\u0152": "OE",
};

/**
 * Map text onto characters the WinAnsi standard fonts can always encode.
 * Printable ASCII and Latin-1 supplement (160–255) are kept; everything else is replaced by an
 * ASCII-safe equivalent or dropped.
 */
export function sanitizePdfText(text: string): string {
  let output = "";
  for (const character of text) {
    const replacement = REPLACEMENTS[character];
    if (replacement !== undefined) {
      output += replacement;
      continue;
    }
    const code = character.codePointAt(0) ?? 0;
    if (character === "\n" || character === "\r" || character === "\t") {
      output += " ";
    } else if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      output += character;
    }
    // Anything else (control codes, C1 range, non-WinAnsi unicode) is dropped.
  }
  return output.replace(/\s+/g, " ").trim();
}

function stripListMarker(text: string): string {
  return text.replace(/^\s*[-•·▪◦]\s+/, "");
}

/** Greedy word-wrap measured with the real font metrics; over-long words are hard-split. */
function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  firstLineWidth: number,
  restLineWidth: number,
): string[] {
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  const lines: string[] = [];
  let current = "";
  let maxWidth = firstLineWidth;

  const flush = () => {
    if (current.length > 0) lines.push(current);
    current = "";
    maxWidth = restLineWidth;
  };

  for (const word of words) {
    if (font.widthOfTextAtSize(word, size) > maxWidth && current.length === 0) {
      // Single word wider than a line: split it by characters that fit.
      let chunk = "";
      for (const character of word) {
        const candidate = chunk + character;
        if (chunk.length > 0 && font.widthOfTextAtSize(candidate, size) > maxWidth) {
          lines.push(chunk);
          maxWidth = restLineWidth;
          chunk = character;
        } else {
          chunk = candidate;
        }
      }
      current = chunk;
      continue;
    }
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      flush();
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        // Word alone still too wide for the fresh line: hard-split as above.
        let chunk = "";
        for (const character of word) {
          const next = chunk + character;
          if (chunk.length > 0 && font.widthOfTextAtSize(next, size) > maxWidth) {
            lines.push(chunk);
            maxWidth = restLineWidth;
            chunk = character;
          } else {
            chunk = next;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

export class PdfRenderer implements DocumentRenderer {
  readonly format = "pdf" as const;

  async render(request: RenderRequest): Promise<RenderResult> {
    const { document } = request;

    if (document.format !== "pdf") {
      throw new AppError("RENDER_FAILED", "This document is not PDF");
    }

    const allBlocks = document.sections.flatMap((section) => section.blocks);
    if (document.sections.length === 0 || allBlocks.length === 0) {
      throw new AppError("RENDER_FAILED", "This PDF document has no content to render");
    }
    // A manually assembled document may carry only empty blocks; nothing readable to draw.
    if (allBlocks.every((block) => sanitizePdfText(block.text).length === 0)) {
      throw new AppError("RENDER_FAILED", "This PDF document has no content to render");
    }

    const { appliedBlocks, skippedBlocks } = countRewrites(document, request.rewrites);

    let pdf: PDFDocument;
    let regular: PDFFont;
    let bold: PDFFont;
    try {
      pdf = await PDFDocument.create();
      regular = await pdf.embedFont(StandardFonts.Helvetica);
      bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    } catch (error) {
      throw new AppError("RENDER_FAILED", "The PDF could not be created", { cause: error });
    }

    let page: PDFPage = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let y = PAGE_HEIGHT - MARGIN;

    const ensureSpace = (needed: number): void => {
      if (y - needed < MARGIN) {
        page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
        y = PAGE_HEIGHT - MARGIN;
      }
    };

    const drawLine = (
      text: string,
      options: { font: PDFFont; size: number; leading: number; x: number },
    ): void => {
      ensureSpace(options.leading);
      y -= options.leading;
      page.drawText(text, { x: options.x, y, size: options.size, font: options.font });
    };

    try {
      for (const section of document.sections) {
        // PDF sections are synthetic pages ("Page N"); only render a title that carries
        // information the blocks themselves do not already carry.
        const title = section.title.trim();
        const titleIsPageMarker = /^page\s+\d+$/i.test(title);
        const titleIsBlock = section.blocks.some(
          (block) => block.text.trim().toLowerCase() === title.toLowerCase(),
        );
        if (title.length > 0 && !titleIsPageMarker && !titleIsBlock) {
          const headingText = sanitizePdfText(title);
          if (headingText.length > 0) {
            for (const line of wrapText(
              headingText,
              bold,
              HEADING_SIZE,
              CONTENT_WIDTH,
              CONTENT_WIDTH,
            )) {
              drawLine(line, {
                font: bold,
                size: HEADING_SIZE,
                leading: HEADING_LEADING,
                x: MARGIN,
              });
            }
            y -= GAP_AFTER_HEADING;
          }
        }

        for (const block of section.blocks) {
          const rewrite = request.rewrites[block.id];
          const applied =
            rewrite !== undefined &&
            rewrite !== block.text &&
            block.type !== "heading" &&
            !block.locked;
          const effective = sanitizePdfText(applied ? rewrite : block.text);
          if (effective.length === 0) continue;

          if (block.type === "heading") {
            for (const line of wrapText(
              effective,
              bold,
              HEADING_SIZE,
              CONTENT_WIDTH,
              CONTENT_WIDTH,
            )) {
              drawLine(line, {
                font: bold,
                size: HEADING_SIZE,
                leading: HEADING_LEADING,
                x: MARGIN,
              });
            }
            y -= GAP_AFTER_HEADING;
          } else if (block.type === "list-item") {
            const body = stripListMarker(effective);
            const bullet = "• ";
            const bulletWidth = regular.widthOfTextAtSize(bullet, BODY_SIZE);
            const lines = wrapText(
              body,
              regular,
              BODY_SIZE,
              CONTENT_WIDTH - bulletWidth,
              CONTENT_WIDTH - bulletWidth,
            );
            lines.forEach((line, index) => {
              const text = index === 0 ? `${bullet}${line}` : line;
              const x = index === 0 ? MARGIN : MARGIN + bulletWidth;
              drawLine(text, { font: regular, size: BODY_SIZE, leading: BODY_LEADING, x });
            });
            y -= GAP_AFTER_BLOCK;
          } else {
            for (const line of wrapText(
              effective,
              regular,
              BODY_SIZE,
              CONTENT_WIDTH,
              CONTENT_WIDTH,
            )) {
              drawLine(line, { font: regular, size: BODY_SIZE, leading: BODY_LEADING, x: MARGIN });
            }
            y -= GAP_AFTER_BLOCK;
          }
        }

        y -= GAP_AFTER_SECTION;
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("RENDER_FAILED", "The PDF could not be rendered", { cause: error });
    }

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await pdf.save());
    } catch (error) {
      throw new AppError("RENDER_FAILED", "The PDF could not be rendered", { cause: error });
    }

    return {
      bytes,
      format: "pdf",
      appliedBlocks,
      skippedBlocks,
    };
  }
}

function countRewrites(
  document: ParsedDocument,
  rewrites: Record<string, string>,
): { appliedBlocks: number; skippedBlocks: number } {
  let appliedBlocks = 0;
  let skippedBlocks = 0;

  for (const section of document.sections) {
    for (const block of section.blocks) {
      const next = rewrites[block.id];
      if (next === undefined) continue;
      // Headings keep their text and locked (identity/contact) blocks must never change:
      // both are refused and counted as skipped, exactly as the DOCX/LaTeX renderers
      // refuse headings (locked handling is the PDF renderer's additional guard).
      if (block.type === "heading" || block.locked) {
        skippedBlocks += 1;
        continue;
      }
      if (next !== block.text) appliedBlocks += 1;
    }
  }

  return { appliedBlocks, skippedBlocks };
}
