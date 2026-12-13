import { createParsedDocument } from "@/domain/document/compose";
import type { ParseWarning, RawBlock, RawSection } from "@/domain/document/types";
import type { DocumentParser, ParseInput } from "@/ports/document-parser";
import { AppError } from "@/lib/errors";

/**
 * LaTeX parser (R-14, R-54, ADR-0009).
 *
 * The contract is narrow on purpose: the preamble is captured byte-for-byte and never
 * regenerated, and only the constructs we can rewrite are modelled. Anything else becomes a
 * warning so the editor can refuse to touch it instead of quietly corrupting it.
 */
const PARSER_NAME = "latex-lines";
const PARSER_VERSION = "1.0.0";

const SECTION_COMMAND = /^\s*\\(section|subsection|subsubsection)\*?\s*\{/;
const LIST_BEGIN = /^\s*\\begin\s*\{(itemize|enumerate)\}/;
const LIST_END = /^\s*\\end\s*\{(itemize|enumerate)\}/;
const ITEM = /^\s*\\item\b\s*(?:\[[^\]]*\])?/;

const UNSUPPORTED = [
  {
    pattern:
      /\\(?:begin\s*\{(?:tabular|tabularx|longtable|minipage|tikzpicture|wrapfigure|verbatim)\})/,
    code: "LATEX_UNSUPPORTED_ENV",
  },
  { pattern: /\\includegraphics/, code: "LATEX_IMAGE" },
  { pattern: /\\(?:multicolumn|multirow)\b/, code: "LATEX_TABLE_MARKUP" },
  { pattern: /\\newcommand\b/, code: "LATEX_MACRO" },
] as const;

function stripComment(line: string): string {
  let output = "";
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "\\") {
      output += char + (line[index + 1] ?? "");
      index += 1;
      continue;
    }
    if (char === "%") break;
    output += char;
  }
  return output;
}

function readBraced(text: string, openIndex: number): string | undefined {
  if (text[openIndex] !== "{") return undefined;
  let depth = 0;
  for (let index = openIndex; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(openIndex + 1, index);
    }
  }
  return undefined;
}

/** Turn the small subset of LaTeX we model into readable text. */
export function latexToText(input: string): string {
  let text = input;

  // \href{url}{label} and \url{...} keep the human-readable part only.
  text = text.replace(/\\href\s*\{[^}]*\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, "$1");
  text = text.replace(/\\url\s*\{([^}]*)\}/g, "$1");

  // Inline font commands: unwrap repeatedly to handle nesting.
  const formatting =
    /\\(?:textbf|textit|emph|underline|texttt|textsc|textrm|textsf|textnormal|textsl)\s*\{([^{}]*)\}/;
  for (let pass = 0; pass < 6 && formatting.test(text); pass += 1) {
    text = text.replace(new RegExp(formatting.source, "g"), "$1");
  }

  text = text
    .replace(/\\\\/g, "\n")
    .replace(/\\newline\b/g, "\n")
    .replace(/\\%/g, "%")
    .replace(/\\&/g, "&")
    .replace(/\\_/g, "_")
    .replace(/\\#/g, "#")
    .replace(/\\\$/g, "$")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/\\textbackslash\b/g, "\\")
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, "")
    .replace(/\{([^{}]*)\}/g, "$1")
    .replace(/~/g, " ")
    .replace(/---/g, "—")
    .replace(/--/g, "–");

  return text;
}

function pushUnique(warnings: ParseWarning[], warning: ParseWarning): void {
  if (!warnings.some((existing) => existing.code === warning.code)) warnings.push(warning);
}

export function parseLatex(source: string): ReturnType<typeof createParsedDocument> {
  const normalized = source.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const warnings: ParseWarning[] = [];

  const beginIndex = lines.findIndex((line) => /\\begin\s*\{document\}/.test(line));
  const preamble = beginIndex >= 0 ? lines.slice(0, beginIndex + 1).join("\n") : undefined;
  const endIndex =
    beginIndex >= 0
      ? lines.findIndex((line, index) => index > beginIndex && /\\end\s*\{document\}/.test(line))
      : -1;
  const postamble = endIndex >= 0 ? lines.slice(endIndex).join("\n") : undefined;

  const bodyStart = beginIndex >= 0 ? beginIndex + 1 : 0;
  const bodyEnd = endIndex >= 0 ? endIndex : lines.length;

  if (beginIndex < 0) {
    warnings.push({
      code: "LATEX_NO_DOCUMENT_ENV",
      message: "No \\begin{document} found; the whole file was treated as the body",
    });
  }

  let unsupported = false;
  const sections: RawSection[] = [];
  let current: RawSection = { title: "Resume", blocks: [] };
  let inList = false;
  let listLevel = 0;
  let listItem: { text: string; startLine: number; endLine: number } | undefined;
  let paragraph: { lines: string[]; startLine: number; endLine: number } | undefined;

  const flushParagraph = (): void => {
    if (paragraph === undefined) return;
    const text = latexToText(paragraph.lines.join(" ")).trim();
    if (text.length > 0) {
      current.blocks.push({
        type: "paragraph",
        text,
        path: "document.tex",
        ref: `L${paragraph.startLine}-${paragraph.endLine}`,
        hint: { styleName: "paragraph" },
      });
    }
    paragraph = undefined;
  };

  const flushListItem = (): void => {
    if (listItem === undefined) return;
    const text = latexToText(listItem.text).trim();
    if (text.length > 0) {
      current.blocks.push({
        type: "list-item",
        text,
        path: "document.tex",
        ref: `L${listItem.startLine}-${listItem.endLine}`,
        hint: { styleName: inList ? "item" : "paragraph", listLevel: Math.max(0, listLevel - 1) },
      });
    }
    listItem = undefined;
  };

  const startSection = (title: string, lineNumber: number, command: string): void => {
    if (current.blocks.length > 0 || sections.length > 0) sections.push(current);
    const heading: RawBlock = {
      type: "heading",
      text: title,
      path: "document.tex",
      ref: `L${lineNumber}`,
      hint: { styleName: command },
    };
    current = { title, blocks: [heading] };
  };

  for (let index = bodyStart; index < bodyEnd; index += 1) {
    const lineNumber = index + 1;
    const raw = lines[index] ?? "";
    const line = stripComment(raw);
    const trimmed = line.trim();

    for (const rule of UNSUPPORTED) {
      if (rule.pattern.test(line)) {
        unsupported = true;
        pushUnique(warnings, {
          code: rule.code,
          message: "Construct is preserved verbatim and cannot be edited in the app",
        });
      }
    }

    if (trimmed.length === 0) {
      if (inList) flushListItem();
      else flushParagraph();
      continue;
    }

    const sectionMatch = SECTION_COMMAND.exec(line);
    if (sectionMatch) {
      const open = line.indexOf("{", line.indexOf(sectionMatch[1] ?? "section"));
      const title = readBraced(line, open);
      if (title !== undefined) {
        flushListItem();
        flushParagraph();
        startSection(
          latexToText(title).trim() || "Untitled section",
          lineNumber,
          sectionMatch[1] ?? "section",
        );
        continue;
      }
    }

    if (LIST_BEGIN.test(line)) {
      flushParagraph();
      flushListItem();
      inList = true;
      listLevel += 1;
      continue;
    }

    if (LIST_END.test(line)) {
      flushListItem();
      listLevel = Math.max(0, listLevel - 1);
      inList = listLevel > 0;
      continue;
    }

    // Any other environment marker (center, quote, itemize handled above) is structural:
    // the marker line carries no text, the lines inside it do.
    if (/^\s*\\(?:begin|end)\s*\{/.test(line)) {
      flushParagraph();
      continue;
    }

    if (inList && ITEM.test(line)) {
      flushListItem();
      listItem = {
        text: line.replace(ITEM, "").trim(),
        startLine: lineNumber,
        endLine: lineNumber,
      };
      continue;
    }

    if (inList) {
      if (listItem === undefined)
        listItem = { text: "", startLine: lineNumber, endLine: lineNumber };
      listItem.text = `${listItem.text} ${trimmed}`.trim();
      listItem.endLine = lineNumber;
      continue;
    }

    if (paragraph === undefined)
      paragraph = { lines: [trimmed], startLine: lineNumber, endLine: lineNumber };
    else {
      paragraph.lines.push(trimmed);
      paragraph.endLine = lineNumber;
    }
  }

  flushListItem();
  flushParagraph();
  if (current.blocks.length > 0) sections.push(current);

  return createParsedDocument({
    format: "latex",
    fidelity: unsupported || beginIndex < 0 ? "medium" : "high",
    sections,
    bytes: new TextEncoder().encode(normalized).byteLength,
    parser: PARSER_NAME,
    parserVersion: PARSER_VERSION,
    ...(preamble !== undefined ? { preamble } : {}),
    ...(postamble !== undefined ? { postamble } : {}),
    warnings,
  });
}

export class LatexParser implements DocumentParser {
  readonly format = "latex" as const;
  readonly name = PARSER_NAME;
  readonly version = PARSER_VERSION;

  async parse(input: ParseInput) {
    const source = new TextDecoder("utf-8").decode(input.bytes);
    if (source.trim().length === 0) {
      throw new AppError("PARSE_FAILED", "The LaTeX file is empty");
    }
    return parseLatex(source);
  }
}
