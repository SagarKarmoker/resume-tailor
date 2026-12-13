import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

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
const DEFAULT_PAGE_WIDTH = 595; // A4, pt (fallback when the source size is unreadable)
const DEFAULT_PAGE_HEIGHT = 842;
const FALLBACK_MARGIN = 50;
const FALLBACK_BODY_SIZE = 11;
const GAP_AFTER_SECTION = 10;
/** Near-black ink for all drawn text (colours are not recovered from PDF text items). */
const INK = rgb(0.07, 0.07, 0.07);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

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
    let oblique: PDFFont;
    let boldOblique: PDFFont;
    try {
      pdf = await PDFDocument.create();
      regular = await pdf.embedFont(StandardFonts.Helvetica);
      bold = await pdf.embedFont(StandardFonts.HelveticaBold);
      oblique = await pdf.embedFont(StandardFonts.HelveticaOblique);
      boldOblique = await pdf.embedFont(StandardFonts.HelveticaBoldOblique);
    } catch (error) {
      throw new AppError("RENDER_FAILED", "The PDF could not be created", { cause: error });
    }

    // Layout fidelity (R-53): reproduce the source page size, margins and per-block
    // typography recovered by the parser instead of forcing A4/11pt everywhere.
    let pageWidth = DEFAULT_PAGE_WIDTH;
    let pageHeight = DEFAULT_PAGE_HEIGHT;
    try {
      const sourcePdf = await PDFDocument.load(request.sourceBytes.slice(), {
        ignoreEncryption: true,
      });
      const size = sourcePdf.getPage(0).getSize();
      if (size.width > 0 && size.height > 0) {
        pageWidth = size.width;
        pageHeight = size.height;
      }
    } catch {
      // Fall through to A4 defaults; the source already parsed successfully upstream.
    }

    const hintedSizes = new Map<number, number>();
    let smallestX: number | undefined;
    for (const block of allBlocks) {
      const hintSize = block.hint.fontSizePt;
      if (hintSize !== undefined && hintSize > 0) {
        const rounded = Math.round(hintSize);
        hintedSizes.set(rounded, (hintedSizes.get(rounded) ?? 0) + block.text.length);
      }
      if (block.hint.xPt !== undefined && block.hint.align !== "center") {
        smallestX = smallestX === undefined ? block.hint.xPt : Math.min(smallestX, block.hint.xPt);
      }
    }
    let bodySize = FALLBACK_BODY_SIZE;
    let bestWeight = -1;
    for (const [size, weight] of hintedSizes) {
      if (weight > bestWeight) {
        bodySize = size;
        bestWeight = weight;
      }
    }
    const headingSize = clamp(Math.round(bodySize * 1.35 * 10) / 10, 11, 22);
    const margin = clamp(smallestX ?? FALLBACK_MARGIN, 28, 84);
    const topMargin = clamp(margin, 36, 72);
    const contentWidth = Math.max(200, pageWidth - margin * 2);

    const pickFont = (isBold: boolean, isItalic: boolean): PDFFont => {
      if (isBold && isItalic) return boldOblique;
      if (isBold) return bold;
      if (isItalic) return oblique;
      return regular;
    };

    let page: PDFPage = pdf.addPage([pageWidth, pageHeight]);
    let y = pageHeight - topMargin;

    const ensureSpace = (needed: number): void => {
      if (y - needed < margin) {
        page = pdf.addPage([pageWidth, pageHeight]);
        y = pageHeight - topMargin;
      }
    };

    const drawLine = (
      text: string,
      options: { font: PDFFont; size: number; leading: number; x: number },
    ): void => {
      ensureSpace(options.leading);
      y -= options.leading;
      page.drawText(text, {
        x: options.x,
        y,
        size: options.size,
        font: options.font,
        color: INK,
      });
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
              headingSize,
              contentWidth,
              contentWidth,
            )) {
              drawLine(line, {
                font: bold,
                size: headingSize,
                leading: headingSize * 1.25,
                x: margin,
              });
            }
            y -= headingSize * 0.5;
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

          const isHeading = block.type === "heading";
          const size = clamp(
            Math.round((block.hint.fontSizePt ?? (isHeading ? headingSize : bodySize)) * 10) / 10,
            7,
            40,
          );
          const font = pickFont(
            isHeading || (block.hint.bold ?? false),
            block.hint.italic ?? false,
          );
          const leading = Math.round(size * (isHeading ? 1.25 : 1.35) * 10) / 10;
          const centered = block.type !== "list-item" && block.hint.align === "center";
          const xFor = (line: string, indent = 0): number =>
            centered
              ? margin + Math.max(0, (contentWidth - font.widthOfTextAtSize(line, size)) / 2)
              : margin + indent;

          if (block.type === "list-item") {
            const body = stripListMarker(effective);
            const bullet = "• ";
            const builder = pickFont(block.hint.bold ?? false, block.hint.italic ?? false);
            const bulletWidth = builder.widthOfTextAtSize(bullet, size);
            const lines = wrapText(
              body,
              builder,
              size,
              contentWidth - bulletWidth,
              contentWidth - bulletWidth,
            );
            lines.forEach((line, index) => {
              const text = index === 0 ? `${bullet}${line}` : line;
              const x = index === 0 ? margin : margin + bulletWidth;
              drawLine(text, { font: builder, size, leading, x });
            });
            y -= size * 0.45;
          } else {
            for (const line of wrapText(effective, font, size, contentWidth, contentWidth)) {
              drawLine(line, { font, size, leading, x: xFor(line) });
            }
            y -= isHeading ? size * 0.5 : size * 0.45;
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
