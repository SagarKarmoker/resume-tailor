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
const BULLET_START = /^[-•·▪◦●*]\s+/;

interface LayoutLine {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  fontFamily: string;
  colorHex?: string;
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
  colorHex?: string;
}

// pdf.js operator codes (OPS) used for fill-colour recovery.
const OPS_SET_FILL_GRAY = 57;
const OPS_SET_FILL_RGB = 59;
const OPS_SET_FILL_CMYK = 61;
const OPS_SHOW_TEXT = 44;
const OPS_SHOW_SPACED_TEXT = 45;

function toHexChannel(value: number): string {
  return Math.round(Math.min(1, Math.max(0, value)) * 255)
    .toString(16)
    .padStart(2, "0");
}

function rgbHex(r: number, g: number, b: number): string {
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

/**
 * Fill colours in show order from the operator list. Aligned to text items by the
 * caller only when the counts match exactly; otherwise colours are discarded for
 * the page (a misaligned colour would paint lines the wrong colour).
 */
function fillColorsByShowIndex(operatorList: {
  fnArray: number[];
  argsArray: unknown[];
}): string[] {
  let current = "#000000";
  const colors: string[] = [];
  for (let index = 0; index < operatorList.fnArray.length; index += 1) {
    const fn = operatorList.fnArray[index];
    const args = operatorList.argsArray[index] as unknown[] | undefined;
    // pdf.js normalises colour ops to CSS hex strings in the operator list
    // (e.g. "#ff0000"); raw numeric args are the fallback for other sources.
    const hexArg = (value: unknown): string | undefined =>
      typeof value === "string" && value.startsWith("#") ? value.toLowerCase() : undefined;
    if (fn === OPS_SET_FILL_RGB && args !== undefined) {
      current =
        hexArg(args[0]) ?? rgbHex(Number(args[0] ?? 0), Number(args[1] ?? 0), Number(args[2] ?? 0));
    } else if (fn === OPS_SET_FILL_GRAY && args !== undefined) {
      const g = Number(args[0] ?? 0);
      current = hexArg(args[0]) ?? rgbHex(g, g, g);
    } else if (fn === OPS_SET_FILL_CMYK && args !== undefined) {
      const c = Number(args[0] ?? 0);
      const m = Number(args[1] ?? 0);
      const y = Number(args[2] ?? 0);
      const k = Number(args[3] ?? 0);
      current = hexArg(args[0]) ?? rgbHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
    } else if (fn === OPS_SHOW_TEXT || fn === OPS_SHOW_SPACED_TEXT) {
      const first = args?.[0];
      const hasText =
        first instanceof Uint8Array
          ? first.length > 0
          : Array.isArray(first)
            ? first.length > 0
            : typeof first === "string"
              ? first.length > 0
              : false;
      if (hasText) colors.push(current);
    }
  }
  return colors;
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
        fontFamily: dominant.fontFamily,
        ...(dominant.colorHex !== undefined ? { colorHex: dominant.colorHex } : {}),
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
  // Many producers (e.g. LibreOffice from DOCX) render section headings at body
  // size/weight; the heading word itself is then the only reliable signal.
  return HEADING_HINT.test(line.text) && line.text.length <= 40 && !/[.!?]$/.test(line.text.trim());
}

/** A short all-name-shaped first line: no contact data, at most five words. */
function isNameLike(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 40) return false;
  if (/@/.test(trimmed) || /\d/.test(trimmed)) return false;
  return trimmed.split(/\s+/).length <= 5;
}

function centeredHint(line: LayoutLine, pageWidth: number): boolean {
  if (pageWidth <= 0 || line.width >= pageWidth * 0.7) return false;
  const center = line.x + line.width / 2;
  return Math.abs(center - pageWidth / 2) < 36;
}

function blocksFromLines(lines: LayoutLine[], pageWidth: number, bodySize: number): RawBlock[] {
  // Some producers emit the bullet glyph as its own text line above the item text;
  // fold it into the following line so the item stays one block.
  const mergedLines: LayoutLine[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const next = lines[index + 1];
    if (/^[-•·▪◦●*]+$/.test(line.text) && next !== undefined && !/^[-•·▪◦●*]+$/.test(next.text)) {
      mergedLines.push({ ...next, text: `${line.text} ${next.text}`, x: line.x });
      index += 1;
    } else {
      mergedLines.push(line);
    }
  }
  lines = mergedLines;

  const blocks: RawBlock[] = [];
  let pending: LayoutLine[] = [];
  let pendingType: BlockType = "paragraph";

  const makeHint = (first: LayoutLine, group: LayoutLine[]): TextHint => ({
    // The first line of the document is the candidate name: tagging it "contact"
    // makes the identity lock rules freeze it (locked.ts checks styleName).
    styleName:
      blocks.length === 0 && group[0] === lines[0] && isNameLike(first.text)
        ? "contact"
        : "pdf-text",
    fontSizePt: Math.round(first.fontSize * 10) / 10,
    bold: first.bold,
    italic: first.italic,
    xPt: Math.round(first.x),
    yPt: Math.round(first.y),
    fontFamily: first.fontFamily,
    ...(first.colorHex !== undefined ? { colorHex: first.colorHex } : {}),
    leadingPt:
      group.length > 1
        ? Math.round((first.y - group[1]!.y) * 10) / 10
        : Math.round(first.fontSize * 1.35 * 10) / 10,
    heightPt: Math.round((first.y - group[group.length - 1]!.y + first.fontSize) * 10) / 10,
    ...(centeredHint(first, pageWidth) ? { align: "center" as const } : {}),
  });

  const flush = (): void => {
    if (pending.length === 0) return;
    const hint: TextHint = makeHint(pending[0]!, pending);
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
        hint: makeHint(line, [line]),
      });
      continue;
    }

    const bullet = BULLET_START.test(line.text);
    const previous = pending[pending.length - 1];
    const continues =
      previous !== undefined &&
      !bullet &&
      Math.abs(line.fontSize - firstSize(pending)) <= 0.6 &&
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
      const operatorList = await pdfPage.getOperatorList().catch(() => undefined);
      const commonObjs = (
        pdfPage as unknown as {
          commonObjs?: {
            get(id: string): { bold?: boolean; italic?: boolean; name?: unknown } | undefined;
          };
        }
      ).commonObjs;
      const textContent = await pdfPage.getTextContent();
      const styles = textContent.styles as Record<string, { fontFamily?: string }>;
      const showColors = operatorList !== undefined ? fillColorsByShowIndex(operatorList) : [];
      const nonEmptyCount = textContent.items.filter(
        (raw) => "str" in raw && raw.str.trim().length > 0,
      ).length;
      const colorsAligned = showColors.length === nonEmptyCount;
      const items: PdfTextItem[] = [];
      let showIndex = 0;
      for (const raw of textContent.items) {
        if (!("str" in raw)) continue;
        const font = commonObjs?.get(raw.fontName);
        const fontName = typeof font?.name === "string" ? font.name : undefined;
        const colorHex =
          colorsAligned && raw.str.trim().length > 0 ? showColors[showIndex] : undefined;
        if (raw.str.trim().length > 0) showIndex += 1;
        items.push({
          str: raw.str,
          x: raw.transform[4] ?? 0,
          y: raw.transform[5] ?? 0,
          width: raw.width,
          fontSize: Math.hypot(raw.transform[2] ?? 0, raw.transform[3] ?? 0),
          fontFamily: fontName ?? styles[raw.fontName]?.fontFamily ?? "",
          bold: font?.bold ?? false,
          italic: font?.italic ?? false,
          ...(colorHex !== undefined ? { colorHex } : {}),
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
