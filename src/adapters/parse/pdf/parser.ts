import { getDocumentProxy } from "unpdf";

import { createParsedDocument } from "@/domain/document/compose";
import type {
  BlockType,
  ParseWarning,
  RawBlock,
  RawSection,
  TextHint,
} from "@/domain/document/types";
import type { DocumentParser, ParseInput } from "@/ports/document-parser";
import { AppError } from "@/lib/errors";

/**
 * PDF parser (R-13, R-53, R-56).
 *
 * PDF is a delivery format, not an editable one, so the document stays `fidelity: "low"`
 * and the UI discloses that output is rebuilt. But "rebuilt" should still look like the
 * original: this parser recovers layout from pdf.js text items — line positions, font
 * sizes, weight (from font family names) and alignment — into block hints, so the PDF
 * renderer can reproduce page size, margins, heading scale and centered titles instead
 * of drawing everything in one generic style. Columns, colours, images and exact fonts
 * are not recovered; text order follows the PDF content stream.
 */
const PARSER_NAME = "pdf-text";
const PARSER_VERSION = "1.1.0";

const HEADING_HINT =
  /^(summary|profile|experience|employment|education|skills|projects|certifications|awards|languages|interests|publications|volunteering|references)\b/i;
const BULLET_START = /^[-•·▪◦*]\s+/;

interface LayoutLine {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
}

function isBoldFamily(fontFamily: string): boolean {
  return /bold|black|heavy|semibold|demibold/i.test(fontFamily);
}

function isItalicFamily(fontFamily: string): boolean {
  return /italic|oblique/i.test(fontFamily);
}

/** Text item normalised from pdf.js page content (font weight resolved per item). */
interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
}

/** Join the items of one visual line left-to-right, inserting a space only on real gaps. */
function joinLineItems(items: PdfTextItem[]): string {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let output = "";
  let previous: PdfTextItem | undefined;
  for (const item of sorted) {
    if (previous !== undefined) {
      const gap = item.x - (previous.x + previous.width);
      if (
        gap > Math.max(1.5, previous.fontSize * 0.22) &&
        !output.endsWith(" ") &&
        !item.str.startsWith(" ")
      ) {
        output += " ";
      }
    }
    output += item.str;
    previous = item;
  }
  return output.replace(/\s+/g, " ").trim();
}

function groupLines(items: PdfTextItem[]): LayoutLine[] {
  const lines: LayoutLine[] = [];
  let current: PdfTextItem[] = [];
  let currentY = Number.NaN;

  const flush = (): void => {
    if (current.length === 0) return;
    const sorted = [...current].sort((a, b) => a.x - b.x);
    const text = joinLineItems(sorted);
    if (text.length > 0) {
      const dominant = sorted.reduce((a, b) => (b.fontSize > a.fontSize ? b : a), sorted[0]!);
      const left = Math.min(...sorted.map((item) => item.x));
      const right = Math.max(...sorted.map((item) => item.x + item.width));
      lines.push({
        text,
        x: left,
        y: currentY,
        width: right - left,
        fontSize: dominant.fontSize,
        bold: dominant.bold || isBoldFamily(dominant.fontFamily),
        italic: dominant.italic || isItalicFamily(dominant.fontFamily),
      });
    }
    current = [];
  };

  for (const item of items) {
    if (item.str.trim().length === 0) continue;
    if (current.length === 0) {
      current = [item];
      currentY = item.y;
      continue;
    }
    if (Math.abs(item.y - currentY) > Math.max(2, item.fontSize * 0.35)) {
      flush();
      current = [item];
      currentY = item.y;
    } else {
      current.push(item);
    }
  }
  flush();
  return lines;
}

/** Dominant body font size across the document (character-weighted mode, rounded). */
function dominantBodySize(pages: LayoutLine[][]): number {
  const weights = new Map<number, number>();
  for (const lines of pages) {
    for (const line of lines) {
      const size = Math.round(line.fontSize);
      if (size <= 0) continue;
      weights.set(size, (weights.get(size) ?? 0) + line.text.length);
    }
  }
  let best = 11;
  let bestWeight = -1;
  for (const [size, weight] of weights) {
    if (weight > bestWeight) {
      best = size;
      bestWeight = weight;
    }
  }
  return best;
}

function isHeadingLine(line: LayoutLine, bodySize: number): boolean {
  if (line.text.length > 80) return false;
  if (line.bold && line.fontSize >= bodySize * 1.18) return true;
  if (line.fontSize >= bodySize * 1.7) return true;
  return HEADING_HINT.test(line.text) && line.fontSize >= bodySize * 1.02;
}

function centeredHint(line: LayoutLine, pageWidth: number): boolean {
  if (pageWidth <= 0 || line.width >= pageWidth * 0.7) return false;
  const center = line.x + line.width / 2;
  return Math.abs(center - pageWidth / 2) < 36;
}

function blocksFromLines(lines: LayoutLine[], pageWidth: number, bodySize: number): RawBlock[] {
  const blocks: RawBlock[] = [];
  let pending: LayoutLine[] = [];
  let pendingType: BlockType = "paragraph";

  const flush = (): void => {
    if (pending.length === 0) return;
    const first = pending[0]!;
    const hint: TextHint = {
      styleName: "pdf-text",
      fontSizePt: Math.round(first.fontSize * 10) / 10,
      bold: first.bold,
      italic: first.italic,
      xPt: Math.round(first.x),
      ...(centeredHint(first, pageWidth) ? { align: "center" as const } : {}),
    };
    blocks.push({
      type: pendingType,
      text: pending.map((line) => line.text).join(" "),
      path: "",
      hint,
    });
    pending = [];
  };

  for (const line of lines) {
    if (isHeadingLine(line, bodySize)) {
      flush();
      blocks.push({
        type: "heading",
        text: line.text,
        path: "",
        hint: {
          styleName: "pdf-text",
          fontSizePt: Math.round(line.fontSize * 10) / 10,
          bold: line.bold,
          italic: line.italic,
          xPt: Math.round(line.x),
          ...(centeredHint(line, pageWidth) ? { align: "center" as const } : {}),
        },
      });
      continue;
    }

    const bullet = BULLET_START.test(line.text);
    const previous = pending[pending.length - 1];
    const continues =
      previous !== undefined &&
      !bullet &&
      Math.abs(line.fontSize - firstSize(pending)) <= 1.2 &&
      previous.y - line.y <= Math.max(previous.fontSize, line.fontSize) * 1.9;

    if (!continues) {
      flush();
      pending = [line];
      pendingType = bullet ? "list-item" : "paragraph";
    } else {
      pending.push(line);
    }
  }
  flush();
  return blocks;
}

function firstSize(lines: LayoutLine[]): number {
  return lines[0]?.fontSize ?? 11;
}

export async function parsePdf(
  bytes: Uint8Array,
): Promise<ReturnType<typeof createParsedDocument>> {
  let sections: RawSection[];
  try {
    // pdf.js transfers the ArrayBuffer to its worker, DETACHING the caller's buffer.
    // Hand it copies so the caller's bytes stay usable (upload stores the original after
    // parsing; the run pipeline stores rendered bytes after the round-trip re-parse).
    const proxy = await getDocumentProxy(bytes.slice());

    const pageLines: LayoutLine[][] = [];
    const pageWidths: number[] = [];
    for (let pageNumber = 1; pageNumber <= proxy.numPages; pageNumber += 1) {
      const pdfPage = await proxy.getPage(pageNumber);
      const viewport = pdfPage.getViewport({ scale: 1 });
      pageWidths.push(viewport.width);
      // Loading the operator list populates pdf.js font objects, which carry real
      // bold/italic flags even when family names are generic ("sans-serif" for the
      // standard 14 fonts). Fall back to family-name matching when unavailable.
      await pdfPage.getOperatorList().catch(() => undefined);
      const commonObjs = (
        pdfPage as unknown as {
          commonObjs?: { get(id: string): { bold?: boolean; italic?: boolean } | undefined };
        }
      ).commonObjs;
      const textContent = await pdfPage.getTextContent();
      const styles = textContent.styles as Record<string, { fontFamily?: string }>;
      const items: PdfTextItem[] = [];
      for (const raw of textContent.items) {
        if (!("str" in raw)) continue;
        const font = commonObjs?.get(raw.fontName);
        items.push({
          str: raw.str,
          x: raw.transform[4] ?? 0,
          y: raw.transform[5] ?? 0,
          width: raw.width,
          fontSize: Math.hypot(raw.transform[2] ?? 0, raw.transform[3] ?? 0),
          fontFamily: styles[raw.fontName]?.fontFamily ?? "",
          bold: font?.bold ?? false,
          italic: font?.italic ?? false,
        });
      }
      pageLines.push(groupLines(items));
    }
    if (pageLines.every((lines) => lines.length === 0)) {
      throw new Error("empty");
    }

    const bodySize = dominantBodySize(pageLines);
    sections = pageLines
      .map((lines, pageIndex) => ({
        title: `Page ${pageIndex + 1}`,
        blocks: blocksFromLines(lines, pageWidths[pageIndex] ?? 0, bodySize).map((block) => ({
          ...block,
          path: `page${pageIndex + 1}`,
        })),
      }))
      .filter((section) => section.blocks.length > 0);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const message = error instanceof Error ? error.message : "";
    if (message === "empty") {
      throw new AppError(
        "PARSE_FAILED",
        "No selectable text was found. Scanned PDFs need OCR, which is out of scope for the MVP.",
      );
    }
    throw new AppError(
      "PARSE_FAILED",
      "The PDF could not be read. Encrypted PDFs are not supported.",
      {
        cause: error,
      },
    );
  }

  const warnings: ParseWarning[] = [
    {
      code: "PDF_NO_STYLE_INFO",
      message:
        "Fonts and colours are approximated from layout (sizes, weight, alignment) and re-rendered; the rebuilt PDF is not a byte-faithful copy",
    },
    {
      code: "PDF_TEXT_ONLY",
      message: "Columns, tables and text boxes are flattened in reading order",
    },
  ];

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
