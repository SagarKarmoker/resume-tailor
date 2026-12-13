import { readdirSync, readFileSync, type Dirent } from "node:fs";
import { join } from "node:path";

import {
  PDFDocument,
  PDFDict,
  PDFName,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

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

/* ------------------------------------------------------------------ */
/* Source-font extraction (layout-faithful clone rendering, R-53)       */

/** Normalised font key: subset prefix and punctuation removed, lowercased. */
function normalizeFontKey(name: string): string {
  return name
    .replace(/^\/+/, "")
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

const FONT_WEIGHT_WORDS = [
  "boldoblique",
  "bolditalic",
  "semibold",
  "demibold",
  "extrabold",
  "medium",
  "regular",
  "italic",
  "oblique",
  "black",
  "heavy",
  "light",
  "bold",
  "roman",
  "book",
] as const;

function fontFlags(key: string): { bold: boolean; italic: boolean } {
  return {
    bold: /bold|black|heavy|semibold|demibold/.test(key),
    italic: /italic|oblique/.test(key),
  };
}

/** Family root with weight/style words stripped from the end, for variant lookup. */
function rootFontFamily(key: string): string {
  let root = key;
  for (;;) {
    const match = FONT_WEIGHT_WORDS.find(
      (word) => root.endsWith(word) && root.length > word.length,
    );
    if (match === undefined) return root;
    root = root.slice(0, -match.length);
  }
}

/** Font families present in the source PDF (BaseFont names only, no programs). */
interface SourceFontFamilies {
  /** Normalised BaseFont keys present in the source. */
  keys: Set<string>;
  /** Family root -> variant keys present ("regular" | "bold" | "italic" | "boldItalic"). */
  variants: Map<string, Set<string>>;
}

function variantKeyOf(key: string): string {
  const flags = fontFlags(key);
  return flags.bold && flags.italic
    ? "boldItalic"
    : flags.bold
      ? "bold"
      : flags.italic
        ? "italic"
        : "regular";
}

function extractSourceFontFamilies(sourcePdf: PDFDocument): SourceFontFamilies {
  const keys = new Set<string>();
  const variants = new Map<string, Set<string>>();
  for (const sourcePage of sourcePdf.getPages()) {
    const resourcesRef = sourcePage.node.Resources();
    if (resourcesRef === undefined) continue;
    const resources = sourcePdf.context.lookup(resourcesRef);
    if (!(resources instanceof PDFDict)) continue;
    const fontsRef = resources.get(PDFName.of("Font"));
    if (fontsRef === undefined) continue;
    const fonts = sourcePdf.context.lookup(fontsRef);
    if (!(fonts instanceof PDFDict)) continue;
    for (const [, ref] of fonts.entries()) {
      const fontDict = sourcePdf.context.lookup(ref);
      if (!(fontDict instanceof PDFDict)) continue;
      const baseFont = String(fontDict.get(PDFName.of("BaseFont")) ?? "");
      if (baseFont.length === 0) continue;
      const key = normalizeFontKey(baseFont);
      if (keys.has(key)) continue;
      keys.add(key);
      const root = rootFontFamily(key);
      const rootSet = variants.get(root) ?? new Set<string>();
      rootSet.add(variantKeyOf(key));
      variants.set(root, rootSet);
    }
  }
  return { keys, variants };
}

/**
 * Full system font programs matched by family. Re-embedding the source's extracted
 * subset programs corrupts glyph mapping (verified), so the clone renderer embeds
 * complete system files for the source families instead — metric-compatible aliases
 * cover the usual proprietary families. Absent files degrade to Helvetica variants.
 */
const FONT_ALIASES: Record<string, string> = {
  calibri: "carlito",
  cambria: "caladea",
  georgia: "gelasio",
  arial: "liberationsans",
  helvetica: "liberationsans",
  timesnewroman: "liberationserif",
  times: "liberationserif",
};

const SYSTEM_FONT_DIRS = [
  "/usr/share/fonts/truetype/liberation",
  "/usr/share/fonts/truetype/liberation2",
  "/usr/share/fonts/truetype/crosextra-carlito",
  "/usr/share/fonts/truetype/crosextra-caladea",
  "/usr/share/fonts/truetype/gelasio",
  "/usr/share/fonts/truetype/dejavu",
  "/usr/share/fonts/truetype/freefont",
  "/usr/share/fonts",
];

interface SystemFontIndex {
  /** Normalised font key (from file name) -> absolute path. */
  byKey: Map<string, string>;
  /** Family root -> variant key -> normalised font key. */
  variants: Map<string, Map<string, string>>;
}

let systemFontIndexCache: SystemFontIndex | undefined;

function systemFontIndex(): SystemFontIndex {
  if (systemFontIndexCache !== undefined) return systemFontIndexCache;
  const byKey = new Map<string, string>();
  const variants = new Map<string, Map<string, string>>();
  const walk = (dir: string, depth: number): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 2) walk(full, depth + 1);
      } else if (/\.(ttf|otf)$/i.test(entry.name)) {
        const key = normalizeFontKey(entry.name.replace(/\.(ttf|otf)$/i, ""));
        if (!byKey.has(key)) byKey.set(key, full);
        const root = rootFontFamily(key);
        const rootMap = variants.get(root) ?? new Map<string, string>();
        const variant = variantKeyOf(key);
        if (!rootMap.has(variant)) rootMap.set(variant, key);
        variants.set(root, rootMap);
      }
    }
  };
  for (const dir of SYSTEM_FONT_DIRS) walk(dir, 0);
  systemFontIndexCache = { byKey, variants };
  return systemFontIndexCache;
}

const colorCache = new Map<string, RGB>();
function parseColorHex(hex: string | undefined): RGB {
  if (hex === undefined || !/^#[0-9a-f]{6}$/i.test(hex)) return INK;
  const cached = colorCache.get(hex);
  if (cached !== undefined) return cached;
  const value = Number.parseInt(hex.slice(1), 16);
  const color = rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
  colorCache.set(hex, color);
  return color;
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
  "\u25CF": "-",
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
  return text.replace(/^\s*[-•·▪◦●]\s+/, "");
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

    // Layout fidelity (R-53): reproduce the source page sizes, margins, fonts and
    // per-block typography/positions recovered by the parser instead of forcing
    // A4/11pt everywhere. Sections are original pages: each starts a fresh page at
    // its original size, blocks draw at hinted coordinates, and rewritten blocks
    // push/pull following content by their height delta (reflow shift).
    const pageSizes: { width: number; height: number }[] = [];
    let sourceFamilies: SourceFontFamilies = { keys: new Set(), variants: new Map() };
    try {
      const sourcePdf = await PDFDocument.load(request.sourceBytes.slice(), {
        ignoreEncryption: true,
      });
      for (const sourcePage of sourcePdf.getPages()) {
        const size = sourcePage.getSize();
        if (size.width > 0 && size.height > 0) {
          pageSizes.push({ width: size.width, height: size.height });
        }
      }
      sourceFamilies = extractSourceFontFamilies(sourcePdf);
    } catch {
      // Fall through to A4/Helvetica defaults; the source already parsed upstream.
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

    const pickFont = (isBold: boolean, isItalic: boolean): PDFFont => {
      if (isBold && isItalic) return boldOblique;
      if (isBold) return bold;
      if (isItalic) return oblique;
      return regular;
    };

    // Resolve each block to a concrete PDFFont before drawing: a full system font
    // file for the hinted/source family (metric-compatible aliases applied), else
    // Helvetica variants. Subset programs extracted from the source are NOT reused
    // (re-subsetting them corrupts glyph mapping — verified empirically).
    const fonts = systemFontIndex();
    let fontkitRegistered = false;
    const embedCache = new Map<string, PDFFont | null>();
    const embedPath = async (path: string): Promise<PDFFont | null> => {
      const cached = embedCache.get(path);
      if (cached !== undefined) return cached;
      try {
        if (!fontkitRegistered) {
          pdf.registerFontkit(fontkit as never);
          fontkitRegistered = true;
        }
        const embedded = await pdf.embedFont(readFileSync(path));
        embedCache.set(path, embedded);
        return embedded;
      } catch {
        embedCache.set(path, null);
        return null;
      }
    };
    const variantKeyFor = (isBold: boolean, isItalic: boolean): string =>
      isBold && isItalic ? "boldItalic" : isBold ? "bold" : isItalic ? "italic" : "regular";
    const dominantRoot = [...sourceFamilies.variants.entries()].find(([, variants]) =>
      variants.has("regular"),
    )?.[0];

    const resolveBlockFont = async (
      hintFamily: string | undefined,
      wantBold: boolean,
      wantItalic: boolean,
    ): Promise<PDFFont> => {
      const fallback = pickFont(wantBold, wantItalic);
      if (fonts.byKey.size === 0) return fallback;
      const normalized = hintFamily !== undefined ? normalizeFontKey(hintFamily) : "";
      const generic =
        normalized.length === 0 ||
        normalized === "sansserif" ||
        normalized === "serif" ||
        normalized === "monospace" ||
        normalized.includes("fallback");
      const tryRoot = async (root: string): Promise<PDFFont | null> => {
        const wanted = variantKeyFor(wantBold, wantItalic);
        const chain = [wanted, wantItalic ? "italic" : "regular", "regular"];
        for (const candidateRoot of [root, FONT_ALIASES[root] ?? root]) {
          const variants = fonts.variants.get(candidateRoot);
          if (variants === undefined) continue;
          for (const candidate of chain) {
            const key = variants.get(candidate);
            if (key === undefined) continue;
            const path = fonts.byKey.get(key);
            if (path === undefined) continue;
            const embedded = await embedPath(path);
            if (embedded !== null) return embedded;
          }
        }
        return null;
      };
      if (!generic) {
        const exactPath = fonts.byKey.get(normalized);
        if (exactPath !== undefined) {
          const embedded = await embedPath(exactPath);
          if (embedded !== null) return embedded;
        }
        const byRoot = await tryRoot(rootFontFamily(normalized));
        if (byRoot !== null) return byRoot;
      }
      if (dominantRoot !== undefined) {
        const byDominant = await tryRoot(dominantRoot);
        if (byDominant !== null) return byDominant;
      }
      return fallback;
    };

    const blockFonts = new Map<string, PDFFont>();
    for (const block of allBlocks) {
      blockFonts.set(
        block.id,
        await resolveBlockFont(
          block.hint.fontFamily,
          // Display-size lines (names) are bold by design even when the parser
          // could not recover weight (standard/embedded fonts without flags).
          block.type === "heading" ||
            (block.hint.bold ?? false) ||
            (block.hint.fontSizePt !== undefined && block.hint.fontSizePt >= bodySize * 1.4),
          block.hint.italic ?? false,
        ),
      );
    }

    let page: PDFPage | undefined;
    let pageWidth = DEFAULT_PAGE_WIDTH;
    let pageHeight = DEFAULT_PAGE_HEIGHT;
    let y = 0;
    let overflowed = false;

    const startPage = (sectionIndex: number): void => {
      const size = pageSizes[sectionIndex] ??
        pageSizes[pageSizes.length - 1] ?? {
          width: DEFAULT_PAGE_WIDTH,
          height: DEFAULT_PAGE_HEIGHT,
        };
      pageWidth = size.width;
      pageHeight = size.height;
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - topMargin;
      overflowed = false;
    };

    const ensureSpace = (needed: number): void => {
      if (page !== undefined && y - needed < margin) {
        page = pdf.addPage([pageWidth, pageHeight]);
        y = pageHeight - topMargin;
        overflowed = true;
      }
    };

    const drawLine = (
      text: string,
      options: { font: PDFFont; size: number; leading: number; x: number; color?: RGB },
    ): void => {
      ensureSpace(options.leading);
      y -= options.leading;
      page!.drawText(text, {
        x: options.x,
        y,
        size: options.size,
        font: options.font,
        color: options.color ?? INK,
      });
    };

    try {
      for (let sectionIndex = 0; sectionIndex < document.sections.length; sectionIndex += 1) {
        const section = document.sections[sectionIndex]!;
        // Each parser section is an original page: start a fresh page at its size.
        startPage(sectionIndex);
        const contentWidth = Math.max(200, pageWidth - margin * 2);
        let shift = 0;
        let lastBaseline = y;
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
          const font =
            blockFonts.get(block.id) ??
            pickFont(isHeading || (block.hint.bold ?? false), block.hint.italic ?? false);
          const leading =
            block.hint.leadingPt !== undefined && block.hint.leadingPt > 0
              ? block.hint.leadingPt
              : Math.round(size * (isHeading ? 1.25 : 1.35) * 10) / 10;
          const color = parseColorHex(block.hint.colorHex);
          const centered = block.type !== "list-item" && block.hint.align === "center";
          const blockX = clamp(block.hint.xPt ?? margin, margin * 0.5, pageWidth - margin - 60);
          // Centered blocks wrap across the full content width, not from their x hint.
          const wrapWidth = Math.max(
            120,
            centered ? pageWidth - margin * 2 : pageWidth - margin - blockX,
          );
          const gapAfter = isHeading ? size * 0.5 : size * 0.45;

          // Position-faithful placement: hinted blocks redraw at their original
          // baseline (+ accumulated reflow shift from rewrites above them), clamped
          // so a grown block pushes following content down instead of overlapping.
          if (block.hint.yPt !== undefined && !overflowed) {
            const desired = block.hint.yPt + shift;
            const firstBaseline = Math.min(desired, lastBaseline - leading * 0.9);
            y = firstBaseline + leading;
          }
          const overflowedBefore = overflowed;

          if (block.type === "list-item") {
            const body = stripListMarker(effective);
            const bullet = "• ";
            const bulletWidth = font.widthOfTextAtSize(bullet, size);
            const lines = wrapText(
              body,
              font,
              size,
              wrapWidth - bulletWidth,
              wrapWidth - bulletWidth,
            );
            lines.forEach((line, index) => {
              const text = index === 0 ? `${bullet}${line}` : line;
              const x = index === 0 ? blockX : blockX + bulletWidth;
              drawLine(text, { font, size, leading, x, color });
            });
          } else {
            for (const line of wrapText(effective, font, size, wrapWidth, wrapWidth)) {
              const x = centered
                ? margin +
                  Math.max(0, (pageWidth - margin * 2 - font.widthOfTextAtSize(line, size)) / 2)
                : blockX;
              drawLine(line, { font, size, leading, x, color });
            }
          }

          if (!overflowedBefore && !overflowed && block.hint.yPt !== undefined) {
            // Absolute assignment (not +=): for an unchanged block this reproduces the
            // incoming shift exactly; accumulating would double-count it every block.
            const originalLastBaseline =
              block.hint.yPt - ((block.hint.heightPt ?? size) - (block.hint.fontSizePt ?? size));
            shift = y - originalLastBaseline;
          }
          lastBaseline = y;
          y -= gapAfter;
        }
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
