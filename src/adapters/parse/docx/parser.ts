import { strFromU8, unzipSync } from "fflate";

import { createParsedDocument } from "@/domain/document/compose";
import type { BlockType, ParseWarning, RawBlock, RawSection } from "@/domain/document/types";
import type { DocumentParser, ParseInput } from "@/ports/document-parser";
import { AppError } from "@/lib/errors";

import {
  attr,
  childrenOf,
  entries,
  findDescendants,
  hasTag,
  parseXml,
  textOf,
  type Wrapper,
} from "@/adapters/parse/docx/ooxml";

/**
 * DOCX parser (R-12, R-50, R-51).
 *
 * Reads OOXML directly instead of flattening through an HTML converter, because the renderer
 * has to write back into the same paragraph and run structure (ADR-0003). Every block keeps a
 * `word/document.xml` locator so an edit can be found again without guessing.
 */
const PARSER_NAME = "ooxml-paragraphs";
const PARSER_VERSION = "1.0.0";
const DOCUMENT_PATH = "word/document.xml";

const SKIP_TEXT = new Set(["w:del", "w:delText", "w:instrText", "w:pPr", "w:rPr", "w:sectPr"]);

interface StyleInfo {
  name?: string;
  heading: boolean;
  /** 1 = opens a resume section; 2+ = sub-heading inside a section. */
  level?: number;
}

interface ParagraphInfo {
  text: string;
  styleName?: string;
  heading: boolean;
  headingLevel?: number;
  listLevel?: number;
  bold?: boolean;
  italic?: boolean;
  fontSizePt?: number;
}

function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(bytes);
  } catch {
    throw new AppError("PARSE_FAILED", "The file is not a readable DOCX archive");
  }

  const entriesByName = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(zip)) {
    entriesByName.set(name.toLowerCase(), data);
  }
  return entriesByName;
}

function loadStyles(xml: string | undefined): Map<string, StyleInfo> {
  const styles = new Map<string, StyleInfo>();
  if (xml === undefined) return styles;

  for (const root of parseXml(xml)) {
    if (!hasTag(root, "w:styles")) continue;
    for (const style of childrenOf(root, "w:style")) {
      const styleId = attr(style, "w:styleId");
      if (styleId === undefined) continue;

      const name = attr(childrenOf(style, "w:name")[0], "w:val");
      const outline = attr(childrenOf(childrenOf(style, "w:pPr")[0], "w:outlineLvl")[0], "w:val");

      const fromName = name !== undefined ? /^heading\s*(\d)/i.exec(name) : null;
      const fromId = /^heading\s*(\d)/i.exec(styleId);
      const level =
        fromName !== null
          ? Number(fromName[1])
          : fromId !== null
            ? Number(fromId[1])
            : outline !== undefined && Number.isFinite(Number(outline))
              ? Number(outline) + 1
              : /^title$/i.test(styleId)
                ? 1
                : undefined;

      styles.set(styleId, {
        ...(name !== undefined ? { name } : {}),
        heading: level !== undefined,
        ...(level !== undefined ? { level } : {}),
      });
    }
  }

  return styles;
}

function paragraphText(paragraph: Wrapper): string {
  let output = "";
  for (const { tag, node } of entries(paragraph)) {
    if (SKIP_TEXT.has(tag)) continue;
    if (tag === "w:tab") {
      output += " ";
      continue;
    }
    if (tag === "w:br" || tag === "w:cr") {
      output += "\n";
      continue;
    }
    if (tag === "w:t") {
      output += textOf(node);
      continue;
    }
    output += paragraphText(node);
  }
  const direct = paragraph["#text"];
  if (typeof direct === "string") output += direct;
  return output;
}

function readBooleanProperty(runProperties: Wrapper, tag: string): boolean | undefined {
  const node = childrenOf(runProperties, tag)[0];
  if (node === undefined) return undefined;
  const value = attr(node, "w:val");
  if (value === undefined) return true;
  return value !== "0" && value !== "false";
}

function readParagraph(paragraph: Wrapper, styles: Map<string, StyleInfo>): ParagraphInfo {
  const properties = childrenOf(paragraph, "w:pPr")[0];
  const styleId = attr(childrenOf(properties, "w:pStyle")[0], "w:val");
  const style = styleId !== undefined ? styles.get(styleId) : undefined;

  const numbering = childrenOf(properties, "w:numPr")[0];
  const level = attr(childrenOf(numbering, "w:ilvl")[0], "w:val");

  const runs = findDescendants(paragraph, "w:r");
  const firstRunProperties = runs
    .map((run) => childrenOf(run, "w:rPr")[0])
    .find((node) => node !== undefined);
  const halfPoints = attr(childrenOf(firstRunProperties, "w:sz")[0], "w:val");

  const text = paragraphText(paragraph);
  const size = halfPoints !== undefined ? Number(halfPoints) / 2 : undefined;
  const trimmed = text.trim();
  const heading =
    style?.heading === true ||
    (styleId !== undefined && /^heading\s*\d/i.test(styleId)) ||
    (size !== undefined &&
      Number.isFinite(size) &&
      size >= 13 &&
      trimmed.length > 0 &&
      trimmed.length <= 70);

  return {
    text,
    ...(style?.name !== undefined ? { styleName: style.name } : {}),
    heading,
    ...(heading ? { headingLevel: style?.level ?? 1 } : {}),
    ...(level !== undefined ? { listLevel: Math.max(0, Number(level)) } : {}),
    ...(firstRunProperties !== undefined
      ? {
          bold: readBooleanProperty(firstRunProperties, "w:b"),
          italic: readBooleanProperty(firstRunProperties, "w:i"),
        }
      : {}),
    ...(size !== undefined && Number.isFinite(size) ? { fontSizePt: size } : {}),
  };
}

function hintOf(info: ParagraphInfo): RawBlock["hint"] {
  return {
    ...(info.styleName !== undefined ? { styleName: info.styleName } : {}),
    ...(info.fontSizePt !== undefined ? { fontSizePt: info.fontSizePt } : {}),
    ...(info.bold !== undefined ? { bold: info.bold } : {}),
    ...(info.italic !== undefined ? { italic: info.italic } : {}),
    ...(info.listLevel !== undefined ? { listLevel: info.listLevel } : {}),
  };
}

export async function parseDocx(
  bytes: Uint8Array,
): Promise<ReturnType<typeof createParsedDocument>> {
  const archive = readZip(bytes);
  const documentBytes = archive.get(DOCUMENT_PATH);
  if (documentBytes === undefined) {
    throw new AppError("PARSE_FAILED", "The DOCX archive has no word/document.xml");
  }

  const stylesXml = archive.get("word/styles.xml");
  const styles = loadStyles(stylesXml !== undefined ? strFromU8(stylesXml) : undefined);

  const roots = parseXml(strFromU8(documentBytes));
  const documentRoot = roots.find((root) => hasTag(root, "w:document"));
  const body = documentRoot !== undefined ? childrenOf(documentRoot, "w:body")[0] : undefined;
  if (body === undefined) {
    throw new AppError("PARSE_FAILED", "The DOCX document has no body");
  }

  const warnings: ParseWarning[] = [];
  const seen = new Set<string>();
  const warn = (warning: ParseWarning): void => {
    if (seen.has(warning.code)) return;
    seen.add(warning.code);
    warnings.push(warning);
  };

  const sections: RawSection[] = [];
  let current: RawSection = { title: "Resume", blocks: [] };
  let paragraphIndex = 0;
  let tableIndex = 0;

  const push = (block: RawBlock, opensSection: boolean): void => {
    if (!opensSection) {
      current.blocks.push(block);
      return;
    }

    // The first heading names the section it opens; a later one closes the previous section.
    if (current.blocks.length === 0) {
      current.title = block.text;
      current.blocks.push(block);
      return;
    }

    sections.push(current);
    current = { title: block.text, blocks: [block] };
  };

  const handleParagraph = (paragraph: Wrapper, path: string): void => {
    const info = readParagraph(paragraph, styles);
    if (info.text.trim().length === 0) return;

    if (hasTag(paragraph, "w:drawing") || findDescendants(paragraph, "w:drawing").length > 0) {
      warn({
        code: "DOCX_DRAWING_PRESERVED",
        message: "Images are preserved as-is and are not editable",
        path: DOCUMENT_PATH,
      });
    }
    if (findDescendants(paragraph, "w:txbxContent").length > 0) {
      warn({
        code: "DOCX_TEXTBOX_PRESERVED",
        message: "Text boxes are preserved as-is; their text is not editable",
        path: DOCUMENT_PATH,
      });
    }

    const type: BlockType = info.heading
      ? "heading"
      : info.listLevel !== undefined || /^\s*[-•·▪◦]\s+/.test(info.text)
        ? "list-item"
        : "paragraph";

    push(
      {
        type,
        text: info.text,
        path: DOCUMENT_PATH,
        ref: path,
        hint: hintOf(info),
      },
      type === "heading" && (info.headingLevel ?? 1) <= 1,
    );
  };

  const handleTable = (table: Wrapper, tableNumber: number): void => {
    findDescendants(table, "w:tr").forEach((row, rowIndex) => {
      childrenOf(row, "w:tc").forEach((cell, cellIndex) => {
        findDescendants(cell, "w:p").forEach((paragraph, cellParagraphIndex) => {
          const info = readParagraph(paragraph, styles);
          if (info.text.trim().length === 0) return;
          push(
            {
              type: "table-cell",
              text: info.text,
              path: DOCUMENT_PATH,
              ref: `tbl${tableNumber}tr${rowIndex}tc${cellIndex}p${cellParagraphIndex}`,
              hint: hintOf(info),
            },
            false,
          );
        });
      });
    });
  };

  const walk = (container: Wrapper): void => {
    for (const { tag, node } of entries(container)) {
      if (tag === "w:p") {
        handleParagraph(node, `p${paragraphIndex}`);
        paragraphIndex += 1;
      } else if (tag === "w:tbl") {
        handleTable(node, tableIndex);
        tableIndex += 1;
      } else if (tag === "w:sdt") {
        warn({
          code: "DOCX_CONTENT_CONTROL_UNWRAPPED",
          message: "Content controls were read as plain paragraphs",
          path: DOCUMENT_PATH,
        });
        const content = childrenOf(node, "w:sdtContent")[0];
        if (content !== undefined) walk(content);
      }
    }
  };

  walk(body);
  if (current.blocks.length > 0) sections.push(current);

  for (const name of archive.keys()) {
    if (/^word\/header\d*\.xml$/.test(name) || /^word\/footer\d*\.xml$/.test(name)) {
      warn({
        code: "DOCX_HEADER_FOOTER_PRESERVED",
        message: "Headers and footers are preserved and cannot be edited",
      });
    }
    if (/^word\/(footnotes|endnotes|comments)\.xml$/.test(name)) {
      warn({
        code: "DOCX_ANNOTATIONS_PRESERVED",
        message: "Footnotes, endnotes and comments are preserved as-is",
      });
    }
  }

  const lossy = warnings.some(
    (warning) =>
      warning.code === "DOCX_TEXTBOX_PRESERVED" ||
      warning.code === "DOCX_CONTENT_CONTROL_UNWRAPPED",
  );

  return createParsedDocument({
    format: "docx",
    fidelity: lossy ? "medium" : "high",
    sections,
    bytes: bytes.byteLength,
    parser: PARSER_NAME,
    parserVersion: PARSER_VERSION,
    warnings,
  });
}

export class DocxParser implements DocumentParser {
  readonly format = "docx" as const;
  readonly name = PARSER_NAME;
  readonly version = PARSER_VERSION;

  async parse(input: ParseInput) {
    return parseDocx(input.bytes);
  }
}
