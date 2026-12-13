import type { ParsedDocument } from "@/domain/document/types";
import type { DocumentRenderer, RenderRequest, RenderResult } from "@/ports/document-renderer";
import { AppError } from "@/lib/errors";

/**
 * LaTeX renderer (ADR-0009, R-54).
 *
 * Line-addressed: the parser recorded `L<start>-<end>` for every block, so the renderer replaces
 * exactly those lines and leaves the preamble, packages, macros, spacing and postamble byte-for-byte
 * intact. Text is escaped, because a rewritten bullet containing `%` or `&` must not become LaTeX.
 */
const RANGE = /^L(\d+)-(\d+)$/;

const ESCAPES: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "%": "\\%",
  "&": "\\&",
  _: "\\_",
  "#": "\\#",
  $: "\\$",
  "{": "\\{",
  "}": "\\}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

export function escapeLatex(text: string): string {
  return text.replace(/[\\%&_#${}~^]/g, (character) => ESCAPES[character] ?? character);
}

function indentOf(line: string): string {
  return /^\s*/.exec(line)?.[0] ?? "";
}

export class LatexRenderer implements DocumentRenderer {
  readonly format = "latex" as const;

  async render(request: RenderRequest): Promise<RenderResult> {
    const { document } = request;

    if (document.format !== "latex") {
      throw new AppError("RENDER_FAILED", "This document is not LaTeX");
    }
    if (document.fidelity !== "high") {
      throw new AppError(
        "RENDER_FAILED",
        "This LaTeX document contains constructs that cannot be edited safely",
        { details: { warnings: document.metadata.warnings.map((warning) => warning.code) } },
      );
    }

    const source = new TextDecoder("utf-8").decode(request.sourceBytes);
    const trailingNewline = source.endsWith("\n");
    const lines = source.split("\n");
    if (trailingNewline) lines.pop();

    const edits = collectEdits(document, request.rewrites);

    // Apply bottom-up so earlier line numbers stay valid.
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      if (edit.start < 1 || edit.end > lines.length || edit.start > edit.end) {
        throw new AppError("RENDER_FAILED", "A block locator does not match the source file", {
          details: { blockId: edit.blockId, ref: edit.ref },
        });
      }
      const original = lines[edit.start - 1] ?? "";
      const replacement =
        edit.type === "list-item"
          ? `${indentOf(original)}\\item ${escapeLatex(edit.text)}`
          : `${indentOf(original)}${escapeLatex(edit.text)}`;
      lines.splice(edit.start - 1, edit.end - edit.start + 1, replacement);
    }

    const rendered = lines.join("\n") + (trailingNewline ? "\n" : "");

    return {
      bytes: new TextEncoder().encode(rendered),
      format: "latex",
      appliedBlocks: edits.length,
      skippedBlocks: countSkipped(document, request.rewrites),
    };
  }
}

interface Edit {
  blockId: string;
  ref: string;
  start: number;
  end: number;
  type: string;
  text: string;
}

function collectEdits(document: ParsedDocument, rewrites: Record<string, string>): Edit[] {
  const edits: Edit[] = [];

  for (const section of document.sections) {
    for (const block of section.blocks) {
      const next = rewrites[block.id];
      if (next === undefined || next === block.text) continue;
      // Headings carry section names: changing one would break the structural round trip.
      if (block.type === "heading") continue;

      const match = RANGE.exec(block.source.ref ?? "");
      if (match === null) {
        throw new AppError("RENDER_FAILED", "A block has no line locator", {
          details: { blockId: block.id },
        });
      }

      edits.push({
        blockId: block.id,
        ref: block.source.ref ?? "",
        start: Number(match[1]),
        end: Number(match[2]),
        type: block.type,
        text: next,
      });
    }
  }

  return edits;
}

function countSkipped(document: ParsedDocument, rewrites: Record<string, string>): number {
  return document.sections
    .flatMap((section) => section.blocks)
    .filter((block) => rewrites[block.id] !== undefined && block.type === "heading").length;
}
