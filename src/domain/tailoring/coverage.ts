import type { ParsedDocument } from "@/domain/document/types";
import type { Requirements } from "@/domain/tailoring/change-plan";

/**
 * Requirement coverage analysis (R-30–R-33, US-40/41).
 *
 * Pure mapping from the extracted requirements to resume evidence: a term is covered when its
 * normalised form appears in any block's effective text (the rewrite for that block, when one
 * was accepted, otherwise the original text), or when every significant word of the term
 * appears in the block (word-set match — "backend experience" is evidenced by a block that
 * says "backend engineer … experience", even without the exact phrase). Headings and locked
 * blocks count as evidence — coverage is about whether the resume *shows* the term, not
 * whether the block could be edited. Uncovered must-have terms are the gaps (R-32).
 */
export interface CoverageEntry {
  term: string;
  tier: "must" | "nice";
  covered: boolean;
  blockIds: string[];
}

export interface RunAnalysis {
  requirements: Requirements;
  coverage: CoverageEntry[];
  coveredCount: number;
  totalCount: number;
  /** 0..100 with one decimal; 0 when there are no requirements to cover. */
  coveragePct: number;
  /** Uncovered must-have terms, in requirement order (R-32 gap ranking). */
  gaps: string[];
}

const MAX_BLOCK_IDS = 5;

function normalizeTerm(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Display form of a term: whitespace collapsed, original casing kept. */
function displayTerm(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

const STOPWORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "as",
  "of",
  "in",
  "on",
  "to",
  "a",
  "an",
  "or",
  "at",
  "by",
]);

function wordSet(text: string): Set<string> {
  return new Set(text.split(/[^a-z0-9+#.]+/).filter((word) => word.length > 0));
}

/** Significant words of a normalised term, for the word-set fallback match. */
function termWords(normalizedTerm: string): string[] {
  return normalizedTerm
    .split(/[^a-z0-9+#.]+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

/**
 * Lite stemming for the word-set match: long term words also match block words sharing
 * a 6-character prefix, so "migrations" is evidenced by "migrating"/"migration" text
 * without a full stemmer in the domain.
 */
function wordMatches(termWord: string, blockWords: Set<string>): boolean {
  if (blockWords.has(termWord)) return true;
  if (termWord.length < 7) return false;
  const prefix = termWord.slice(0, 6);
  for (const word of blockWords) {
    if (word.startsWith(prefix)) return true;
  }
  return false;
}

export function analyzeCoverage(
  document: ParsedDocument,
  requirements: Requirements,
  rewrites: Record<string, string> = {},
): RunAnalysis {
  const blocks = document.sections.flatMap((section) => section.blocks);
  const effectiveTexts = blocks.map((block) => normalizeTerm(rewrites[block.id] ?? block.text));
  const blockWordSets = effectiveTexts.map((text) => wordSet(text));

  const seen = new Set<string>();
  const coverage: CoverageEntry[] = [];
  const deduped: Requirements = { must: [], nice: [] };

  for (const tier of ["must", "nice"] as const) {
    for (const rawTerm of requirements[tier]) {
      const display = displayTerm(rawTerm);
      if (display.length === 0) continue;
      const normalized = normalizeTerm(display);
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      deduped[tier].push(display);

      const words = termWords(normalized);
      const blockIds: string[] = [];
      for (let index = 0; index < blocks.length && blockIds.length < MAX_BLOCK_IDS; index += 1) {
        const phraseMatches = effectiveTexts[index]!.includes(normalized);
        const wordSetMatches =
          words.length > 0 && words.every((word) => wordMatches(word, blockWordSets[index]!));
        if (phraseMatches || wordSetMatches) {
          blockIds.push(blocks[index]!.id);
        }
      }
      coverage.push({ term: display, tier, covered: blockIds.length > 0, blockIds });
    }
  }

  const coveredCount = coverage.filter((entry) => entry.covered).length;
  const totalCount = coverage.length;

  return {
    requirements: deduped,
    coverage,
    coveredCount,
    totalCount,
    coveragePct: totalCount === 0 ? 0 : Number(((coveredCount / totalCount) * 100).toFixed(1)),
    gaps: coverage
      .filter((entry) => entry.tier === "must" && !entry.covered)
      .map((entry) => entry.term),
  };
}
