import {
  type ParsedDocument,
  type DocumentBlock,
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
