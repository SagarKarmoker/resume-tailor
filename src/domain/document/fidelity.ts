import {
  type ParsedDocument,
  type DocumentBlock,
  documentText,
  hashText,
  normalizeText,
} from "@/domain/document/types";

/**
 * Round-trip fidelity check (R-51, R-55, R-56).
 *
 * After rendering, the produced bytes are parsed again and compared with the source parse.
 * A renderer that silently drops a section, reorders bullets, renames headings or touches an
 * identity block fails here and the run is marked `render_failed` rather than shipping a
 * damaged resume.
 */
export interface FidelityCheck {
  name: string;
  ok: boolean;
  weight: number;
  detail?: string;
  /**
   * Informational checks (e.g. PDF page count, R-55) are reported for transparency but never
   * fail the report or move the score.
   */
  informational?: boolean;
}

export interface FidelityReport {
  valid: boolean;
  score: number;
  checks: FidelityCheck[];
  failures: string[];
}

const WEIGHT = {
  format: 1,
  sections: 2,
  titles: 2,
  blockCounts: 3,
  blockTypes: 3,
  locked: 4,
  headings: 2,
} as const;

function equivalentText(left: string, right: string): boolean {
  return normalizeText(left).toLowerCase() === normalizeText(right).toLowerCase();
}

function structureOf(section: { blocks: DocumentBlock[] }): string {
  return section.blocks.map((block) => block.type).join(",");
}

export function compareFidelity(source: ParsedDocument, output: ParsedDocument): FidelityReport {
  const checks: FidelityCheck[] = [];

  checks.push({
    name: "format",
    ok: source.format === output.format,
    weight: WEIGHT.format,
    detail: `${source.format} → ${output.format}`,
  });

  checks.push({
    name: "section-count",
    ok: source.sections.length === output.sections.length,
    weight: WEIGHT.sections,
    detail: `${source.sections.length} → ${output.sections.length}`,
  });

  const titleMismatch = source.sections.find(
    (section, index) =>
      output.sections[index] === undefined ||
      !equivalentText(section.title, output.sections[index].title),
  );
  checks.push({
    name: "section-titles",
    ok: titleMismatch === undefined,
    weight: WEIGHT.titles,
    ...(titleMismatch ? { detail: `heading "${titleMismatch.title}" changed or disappeared` } : {}),
  });

  const countMismatch = source.sections.find(
    (section, index) =>
      output.sections[index] === undefined ||
      section.blocks.length !== output.sections[index].blocks.length,
  );
  checks.push({
    name: "block-counts",
    ok: countMismatch === undefined,
    weight: WEIGHT.blockCounts,
    ...(countMismatch
      ? {
          detail: `section "${countMismatch.title}" has ${countMismatch.blocks.length} blocks in the source`,
        }
      : {}),
  });

  const typeMismatch = source.sections.find(
    (section, index) =>
      output.sections[index] === undefined ||
      structureOf(section) !== structureOf(output.sections[index]),
  );
  checks.push({
    name: "block-types",
    ok: typeMismatch === undefined,
    weight: WEIGHT.blockTypes,
    ...(typeMismatch ? { detail: `block types differ in section "${typeMismatch.title}"` } : {}),
  });

  const lockedMismatch = source.sections
    .flatMap((section) => section.blocks)
    .filter((block) => block.locked)
    .find((block) => {
      const match = findById(output, block.id);
      return match === undefined || match.text !== block.text;
    });
  checks.push({
    name: "locked-text",
    ok: lockedMismatch === undefined,
    weight: WEIGHT.locked,
    ...(lockedMismatch ? { detail: `identity block ${lockedMismatch.id} was modified` } : {}),
  });

  const headingMismatch = source.sections.find(
    (section, index) =>
      output.sections[index] !== undefined &&
      structureOf(section) !== structureOf(output.sections[index]),
  );
  checks.push({
    name: "headings",
    ok: headingMismatch === undefined,
    weight: WEIGHT.headings,
    ...(headingMismatch
      ? { detail: `section "${headingMismatch.title}" lost its heading block` }
      : {}),
  });

  const totalWeight = checks.reduce((sum, check) => sum + check.weight, 0);
  const earned = checks.reduce((sum, check) => sum + (check.ok ? check.weight : 0), 0);
  const failures = checks.filter((check) => !check.ok).map((check) => check.name);

  return {
    valid: failures.length === 0,
    score: totalWeight === 0 ? 0 : Number((earned / totalWeight).toFixed(4)),
    checks,
    failures,
  };
}

function findById(document: ParsedDocument, blockId: string): DocumentBlock | undefined {
  for (const section of document.sections) {
    const found = section.blocks.find((block) => block.id === blockId);
    if (found) return found;
  }
  return undefined;
}

/** True when the text is unchanged; used by the diff view and the artifact audit trail. */
export function isUnchanged(block: DocumentBlock, previousText: string): boolean {
  return hashText(previousText) === block.textHash;
}

// ---------------------------------------------------------------------------
// PDF round trip (US-47, ADR-0004, MEDIUM disclosed fidelity)
// ---------------------------------------------------------------------------

/**
 * Why the strict comparator above cannot judge a re-rendered PDF: `compareFidelity` demands
 * identical section counts/titles, block counts and block types. Those invariants only hold for
 * in-place renderers (DOCX/LaTeX), where blocks keep their identity in the container. A PDF has
 * no editable structure — the parser synthesises one section per page (`Page N`) and splits
 * blocks on sentence punctuation, and the Option-A re-render (ADR-0004) reflows that text onto
 * fresh pages with word-wrap. Pagination, section boundaries and block segmentation therefore
 * legitimately change on every round trip, so a strict comparison would reject every correct
 * PDF render. `comparePdfFidelity` checks the disclosed MEDIUM guarantee instead: the format
 * matches, the output is non-empty, locked text survives, headings survive, and the expected
 * (rewritten where a rewrite was applied) non-locked text is present.
 */
const PDF_WEIGHT = {
  format: 1,
  nonEmpty: 2,
  locked: 4,
  rewritten: 3,
  headings: 2,
} as const;

// Mirrors the renderer's WinAnsi sanitisation (adapters/render/pdf/renderer.ts) so a smart quote
// in the source matches the ASCII quote the renderer actually drew. Kept in the domain as pure
// string mapping; the domain must not import the pdf-lib adapter.
const PDF_TEXT_REPLACEMENTS: Record<string, string> = {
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
 * Normalise for PDF containment: apply the same unicode equivalents the renderer draws, then
 * drop all whitespace. Dropping whitespace makes the check immune to word-wrap line breaks and
 * to the parser re-joining wrapped lines, which is exactly the reflow a re-render introduces.
 */
function normalizeForPdfContainment(text: string): string {
  let output = "";
  for (const character of text) {
    const replacement = PDF_TEXT_REPLACEMENTS[character];
    if (replacement !== undefined) {
      output += replacement;
      continue;
    }
    const code = character.codePointAt(0) ?? 0;
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      output += character;
    }
  }
  return output.toLowerCase().replace(/\s+/g, "");
}

function pdfContains(haystack: string, needle: string): boolean {
  const normalizedNeedle = normalizeForPdfContainment(needle);
  return normalizedNeedle.length > 0 && haystack.includes(normalizedNeedle);
}

/**
 * MEDIUM-fidelity round-trip check for a re-rendered PDF (ADR-0004).
 *
 * `source` is the document the render was asked to produce from. When `rewrites` are supplied
 * they define the expected text: a rewrite only counts as expected for a non-locked,
 * non-heading block (the renderer refuses heading and locked rewrites, so the original text is
 * expected there). When `rewrites` is omitted, `source` itself is the expectation — pass
 * `withRewrites(source, rewrites)` to check that rewritten text survived. Either way, locked
 * text, heading text and every expected non-locked block text must be contained in the output
 * document text; section/block counts and types are deliberately not compared (see above).
 */
export function comparePdfFidelity(
  source: ParsedDocument,
  output: ParsedDocument,
  rewrites?: Record<string, string>,
): FidelityReport {
  const checks: FidelityCheck[] = [];
  const outputText = normalizeForPdfContainment(documentText(output));
  const blocks = source.sections.flatMap((section) => section.blocks);

  checks.push({
    name: "format",
    ok: source.format === output.format,
    weight: PDF_WEIGHT.format,
    detail: `${source.format} → ${output.format}`,
  });

  const outputBlockCount = output.sections.reduce(
    (total, section) => total + section.blocks.length,
    0,
  );
  checks.push({
    name: "non-empty",
    ok: outputBlockCount > 0 && outputText.length > 0,
    weight: PDF_WEIGHT.nonEmpty,
    detail: `${outputBlockCount} blocks`,
  });

  const lockedBlocks = blocks.filter((block) => block.locked);
  const lockedMismatch = lockedBlocks.find((block) => !pdfContains(outputText, block.text));
  checks.push({
    name: "locked-text",
    ok: lockedMismatch === undefined,
    weight: PDF_WEIGHT.locked,
    ...(lockedMismatch
      ? { detail: `identity block ${lockedMismatch.id} did not survive the PDF round trip` }
      : {}),
  });

  const expectedText = (block: DocumentBlock): string => {
    if (rewrites === undefined || block.locked || block.type === "heading") return block.text;
    const next = rewrites[block.id];
    return next !== undefined && next !== block.text ? next : block.text;
  };
  const rewrittenBlocks = blocks.filter((block) => !block.locked && block.type !== "heading");
  const rewrittenMismatch = rewrittenBlocks.find(
    (block) => !pdfContains(outputText, expectedText(block)),
  );
  checks.push({
    name: "rewritten-text",
    ok: rewrittenMismatch === undefined,
    weight: PDF_WEIGHT.rewritten,
    ...(rewrittenMismatch
      ? {
          detail: `expected text of block ${rewrittenMismatch.id} did not survive the PDF round trip`,
        }
      : {}),
  });

  const headingBlocks = blocks.filter((block) => block.type === "heading");
  const headingMismatch = headingBlocks.find((block) => !pdfContains(outputText, block.text));
  checks.push({
    name: "headings",
    ok: headingMismatch === undefined,
    weight: PDF_WEIGHT.headings,
    ...(headingMismatch
      ? { detail: `heading "${headingMismatch.text}" did not survive the PDF round trip` }
      : {}),
  });

  // Page count is reported, never judged (R-55): a reflowed PDF legitimately repaginates, so
  // `source.sections` (one synthetic section per page) vs `output.sections` carries no signal
  // about dropped content — the containment checks above already cover that.
  checks.push({
    name: "page-count",
    ok: true,
    informational: true,
    weight: 0,
    detail: `${source.sections.length} -> ${output.sections.length} pages`,
  });

  const scored = checks.filter((check) => !check.informational);
  const totalWeight = scored.reduce((sum, check) => sum + check.weight, 0);
  const earned = scored.reduce((sum, check) => sum + (check.ok ? check.weight : 0), 0);
  const failures = scored.filter((check) => !check.ok).map((check) => check.name);

  return {
    valid: failures.length === 0,
    score: totalWeight === 0 ? 0 : Number((earned / totalWeight).toFixed(4)),
    checks,
    failures,
  };
}
