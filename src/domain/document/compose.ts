import { detectLockedBlock } from "@/domain/document/locked";
import {
  type DocumentFormat,
  type DocumentSection,
  type FidelityClass,
  type ParseWarning,
  type ParsedDocument,
  type RawSection,
  hashText,
  normalizeText,
} from "@/domain/document/types";

/**
 * Single place where ids, hashes and lock flags are assigned, so every parser produces
 * structurally identical documents and the fidelity comparator can trust the shape.
 */
export function createParsedDocument(input: {
  format: DocumentFormat;
  fidelity: FidelityClass;
  sections: RawSection[];
  bytes: number;
  parser: string;
  parserVersion: string;
  preamble?: string;
  postamble?: string;
  warnings?: ParseWarning[];
}): ParsedDocument {
  const warnings = [...(input.warnings ?? [])];
  const sections: DocumentSection[] = [];

  input.sections.forEach((rawSection, sectionIndex) => {
    const sectionId = `s${sectionIndex}`;
    const title = normalizeText(rawSection.title) || `Section ${sectionIndex + 1}`;
    const blocks: DocumentSection["blocks"] = [];

    rawSection.blocks.forEach((rawBlock) => {
      const text = normalizeText(rawBlock.text);
      if (text.length === 0) return;

      const index = blocks.length;
      blocks.push({
        id: `${sectionId}b${index}`,
        type: rawBlock.type,
        text,
        source: { path: rawBlock.path, ...(rawBlock.ref ? { ref: rawBlock.ref } : {}) },
        hint: { ...rawBlock.hint },
        locked: detectLockedBlock({
          type: rawBlock.type,
          text,
          sectionTitle: title,
          hint: rawBlock.hint,
        }),
        textHash: hashText(text),
      });
    });

    if (blocks.length === 0) {
      warnings.push({
        code: "EMPTY_SECTION",
        message: `Section "${title}" produced no editable blocks and was dropped`,
      });
      return;
    }

    sections.push({ id: sectionId, title, blocks });
  });

  if (sections.length === 0) {
    warnings.push({
      code: "NO_EDITABLE_CONTENT",
      message: "The document produced no editable blocks",
    });
  }

  // Content before the first heading is the identity block of the resume, whatever the
  // parser's default title was.
  const first = sections[0];
  if (
    first !== undefined &&
    (first.title === "Resume" || first.title === "Header") &&
    first.blocks.every((block) => block.locked)
  ) {
    first.title = "Contact";
  }

  return {
    format: input.format,
    fidelity: input.fidelity,
    sections,
    ...(input.preamble !== undefined ? { preamble: input.preamble } : {}),
    ...(input.postamble !== undefined ? { postamble: input.postamble } : {}),
    metadata: {
      bytes: input.bytes,
      parser: input.parser,
      parserVersion: input.parserVersion,
      sectionCount: sections.length,
      blockCount: sections.reduce((total, section) => total + section.blocks.length, 0),
      warnings,
    },
  };
}

/** New document with blocks replaced by id. Unknown ids are ignored here; validation reports them. */
export function withRewrites(
  document: ParsedDocument,
  rewrites: Record<string, string>,
): ParsedDocument {
  return {
    ...document,
    sections: document.sections.map((section) => ({
      ...section,
      blocks: section.blocks.map((block) => {
        const next = rewrites[block.id];
        if (next === undefined || next === block.text) return block;
        const text = normalizeText(next);
        return { ...block, text, textHash: hashText(text) };
      }),
    })),
  };
}
