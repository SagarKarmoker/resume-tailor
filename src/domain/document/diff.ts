import type { DocumentBlock, ParsedDocument } from "@/domain/document/types";

/**
 * Side-by-side comparison (R-60).
 *
 * Blocks keep their ids across a parse of the same structure, so the review screen pairs them
 * positionally and shows a word-level diff instead of two unrelated blobs of text. Anything a
 * renderer added or dropped is reported as `added`/`removed` rather than hidden, and a change to a
 * locked identity block is surfaced as a defect, not a normal edit.
 */
export type DiffStatus = "unchanged" | "changed" | "added" | "removed";

export interface DiffSegment {
  text: string;
  /** True for words added or removed on this side of the comparison. */
  changed: boolean;
}

export interface BlockDiff {
  id: string;
  type: DocumentBlock["type"];
  status: DiffStatus;
  /** Identity/contact block: a rewrite here violates R-43 and must be visible. */
  locked: boolean;
  before: DiffSegment[];
  after: DiffSegment[];
}

export interface SectionDiff {
  id: string;
  title: string;
  titleBefore: string;
  titleAfter: string;
  blocks: BlockDiff[];
}

export interface DiffStats {
  changedBlocks: number;
  addedBlocks: number;
  removedBlocks: number;
  unchangedBlocks: number;
}

export interface DocumentDiff {
  sections: SectionDiff[];
  stats: DiffStats;
}

/**
 * Word-level alignment is quadratic; a resume block never comes close to this, but a pathological
 * paragraph must not turn the review page into a CPU sink. Past the cap the block is reported as
 * wholly changed, which is still honest, just less granular.
 */
const MAX_DIFF_TOKENS = 300;

type EditKind = "same" | "removed" | "added";

interface Edit {
  kind: EditKind;
  text: string;
}

function tokenize(text: string): string[] {
  return text.match(/\S+|\s+/g) ?? [];
}

function pushEdit(edits: Edit[], kind: EditKind, text: string): void {
  const last = edits[edits.length - 1];
  if (last !== undefined && last.kind === kind) {
    last.text += text;
    return;
  }
  edits.push({ kind, text });
}

function editsOf(source: string[], target: string[]): Edit[] {
  const rows = source.length + 1;
  const cols = target.length + 1;
  // Suffix LCS table: table[i][j] = alignment length of source[i..] and target[j..].
  const table = new Uint32Array(rows * cols);
  const at = (i: number, j: number): number => table[i * cols + j] ?? 0;

  for (let i = source.length - 1; i >= 0; i -= 1) {
    for (let j = target.length - 1; j >= 0; j -= 1) {
      table[i * cols + j] =
        source[i] === target[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }

  const edits: Edit[] = [];
  let i = 0;
  let j = 0;

  while (i < source.length && j < target.length) {
    const sourceToken = source[i] ?? "";
    const targetToken = target[j] ?? "";

    if (sourceToken === targetToken) {
      pushEdit(edits, "same", sourceToken);
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      pushEdit(edits, "removed", sourceToken);
      i += 1;
    } else {
      pushEdit(edits, "added", targetToken);
      j += 1;
    }
  }
  while (i < source.length) {
    pushEdit(edits, "removed", source[i] ?? "");
    i += 1;
  }
  while (j < target.length) {
    pushEdit(edits, "added", target[j] ?? "");
    j += 1;
  }

  return edits;
}

function segmentsOf(edits: Edit[], side: "before" | "after"): DiffSegment[] {
  const marked: EditKind = side === "before" ? "removed" : "added";
  const segments: DiffSegment[] = [];

  for (const edit of edits) {
    if (edit.kind !== "same" && edit.kind !== marked) continue;

    const changed = edit.kind === marked;
    const last = segments[segments.length - 1];
    if (last !== undefined && last.changed === changed) {
      last.text += edit.text;
      continue;
    }
    segments.push({ text: edit.text, changed });
  }

  return segments;
}

/** Word-level diff; both sides are returned so the review screen can render two panes. */
export function diffWords(
  before: string,
  after: string,
): { before: DiffSegment[]; after: DiffSegment[] } {
  if (before === after) {
    return {
      before: [{ text: before, changed: false }],
      after: [{ text: after, changed: false }],
    };
  }

  const source = tokenize(before);
  const target = tokenize(after);

  if (source.length > MAX_DIFF_TOKENS || target.length > MAX_DIFF_TOKENS) {
    return {
      before: [{ text: before, changed: true }],
      after: [{ text: after, changed: true }],
    };
  }

  const edits = editsOf(source, target);
  return { before: segmentsOf(edits, "before"), after: segmentsOf(edits, "after") };
}

function whole(text: string, changed: boolean): DiffSegment[] {
  return text.length === 0 ? [] : [{ text, changed }];
}

function diffBlock(source?: DocumentBlock, target?: DocumentBlock): BlockDiff | undefined {
  if (source === undefined && target === undefined) return undefined;

  if (source === undefined && target !== undefined) {
    return {
      id: target.id,
      type: target.type,
      status: "added",
      locked: target.locked,
      before: [],
      after: whole(target.text, true),
    };
  }

  if (source !== undefined && target === undefined) {
    return {
      id: source.id,
      type: source.type,
      status: "removed",
      locked: source.locked,
      before: whole(source.text, true),
      after: [],
    };
  }

  if (source === undefined || target === undefined) return undefined;

  if (source.text === target.text) {
    return {
      id: target.id,
      type: target.type,
      status: "unchanged",
      locked: target.locked,
      before: whole(source.text, false),
      after: whole(target.text, false),
    };
  }

  const words = diffWords(source.text, target.text);
  return {
    id: target.id,
    type: target.type,
    status: "changed",
    locked: source.locked || target.locked,
    before: words.before,
    after: words.after,
  };
}

/**
 * Compare the document the user uploaded with the document that was generated from it.
 *
 * Section and block order come from the generated document; anything the source had and the
 * output lost is inserted in place so a dropped block cannot pass as "nothing changed".
 */
export function diffDocuments(source: ParsedDocument, target: ParsedDocument): DocumentDiff {
  const sections: SectionDiff[] = [];
  const stats: DiffStats = {
    changedBlocks: 0,
    addedBlocks: 0,
    removedBlocks: 0,
    unchangedBlocks: 0,
  };

  const sectionCount = Math.max(source.sections.length, target.sections.length);

  for (let index = 0; index < sectionCount; index += 1) {
    const sourceSection = source.sections[index];
    const targetSection = target.sections[index];
    if (sourceSection === undefined && targetSection === undefined) continue;

    const blockCount = Math.max(
      sourceSection?.blocks.length ?? 0,
      targetSection?.blocks.length ?? 0,
    );
    const blocks: BlockDiff[] = [];

    for (let position = 0; position < blockCount; position += 1) {
      const block = diffBlock(sourceSection?.blocks[position], targetSection?.blocks[position]);
      if (block === undefined) continue;

      if (block.status === "added") stats.addedBlocks += 1;
      else if (block.status === "removed") stats.removedBlocks += 1;
      else if (block.status === "changed") stats.changedBlocks += 1;
      else stats.unchangedBlocks += 1;

      blocks.push(block);
    }

    sections.push({
      id: targetSection?.id ?? sourceSection?.id ?? `s${index}`,
      title: targetSection?.title ?? sourceSection?.title ?? `Section ${index + 1}`,
      titleBefore: sourceSection?.title ?? "",
      titleAfter: targetSection?.title ?? "",
      blocks,
    });
  }

  return { sections, stats };
}
