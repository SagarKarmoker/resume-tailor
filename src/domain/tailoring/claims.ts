import { isContactText } from "@/domain/document/locked";
import {
  type DocumentBlock,
  type ParsedDocument,
  documentText,
  findBlock,
  normalizeText,
} from "@/domain/document/types";

/**
 * Deterministic no-fabrication guard (R-42, ADR-0005).
 *
 * The model proposes text; these rules decide whether that text may be written. They run
 * outside the model on purpose: a prompt can be talked out of an instruction, a numeric
 * set comparison cannot. Limits are documented in docs/02-architecture/ai-pipeline.md:
 * spelled-out numbers ("doubled"), unnamed entities and paraphrased credentials are not
 * caught here and remain the reviewer's responsibility.
 */
export type ClaimRule =
  | "UNKNOWN_BLOCK"
  | "LOCKED_BLOCK"
  | "BLANK_TEXT"
  | "UNSAFE_TEXT"
  | "OVERSIZED"
  | "UNKNOWN_NUMBER"
  | "NEW_CONTACT"
  | "UNKNOWN_CREDENTIAL"
  | "UNKNOWN_SKILL";

export interface ClaimViolation {
  rule: ClaimRule;
  blockId: string;
  detail: string;
  token?: string;
}

export interface ClaimReport {
  ok: boolean;
  violations: ClaimViolation[];
  checkedBlocks: number;
}

export interface ClaimOptions {
  /** Skill vocabulary to police, e.g. technologies named in the job description. */
  knownSkills?: readonly string[];
}

const CREDENTIALS = [
  "b.sc",
  "bsc",
  "m.sc",
  "msc",
  "b.tech",
  "m.tech",
  "mba",
  "phd",
  "ph.d",
  "aws certified",
  "azure certified",
  "gcp certified",
  "cka",
  "ckad",
  "pmp",
  "cissp",
  "cfa",
  "cpa",
  "scrum master",
  "six sigma",
] as const;

const NUMBER = /(?<![\w.])\d[\d,]*(?:\.\d+)?/g;
// eslint-disable-next-line no-control-regex -- unsafe characters are the thing being detected
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b(?:linkedin\.com|github\.com)\/\S+/gi;
const PHONE = /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d{3,4}[\s-]?\d{3,4}(?:[\s-]?\d{2,4})?/g;

/** Numbers are compared by value, so "1,200" and "1200" are the same claim. */
export function numericTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  for (const match of text.matchAll(NUMBER)) {
    const raw = match[0].replace(/,/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    tokens.add(String(value));
  }
  return tokens;
}

/**
 * Remove formatting the model likes to add (markdown, bullets, zero-width characters) and
 * collapse whitespace. Applied before validation so the validator judges what will be written.
 */
export function sanitizeRewrite(text: string): string {
  return normalizeText(
    text
      .replace(CONTROL, "")
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/__(.+?)__/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/^\s*[-*•·]\s+/gm, "")
      .replace(/^\s*\d+[.)]\s+/gm, ""),
  );
}

export function prepareRewrites(rewrites: Record<string, string>): Record<string, string> {
  const prepared: Record<string, string> = {};
  for (const [blockId, text] of Object.entries(rewrites)) {
    prepared[blockId] = sanitizeRewrite(text);
  }
  return prepared;
}

/** Maximum growth allowance per block; a rewrite is not the place for new sentences. */
export function maxRewriteLength(sourceLength: number): number {
  return Math.ceil(sourceLength * 1.6) + 60;
}

function introduced(pattern: RegExp, source: string, rewrite: string): string[] {
  const original = new Set((source.match(pattern) ?? []).map((token) => token.toLowerCase()));
  return (rewrite.match(pattern) ?? []).filter((token) => !original.has(token.toLowerCase()));
}

export function validateRewrites(
  source: ParsedDocument,
  rewrites: Record<string, string>,
  options: ClaimOptions = {},
): ClaimReport {
  const violations: ClaimViolation[] = [];
  const documentNumeric = numericTokens(documentText(source));
  const documentLower = documentText(source).toLowerCase();
  const skills = (options.knownSkills ?? []).map((skill) => skill.toLowerCase()).filter(Boolean);

  for (const [blockId, rawText] of Object.entries(rewrites)) {
    const block = findBlock(source, blockId);
    if (block === undefined) {
      violations.push({
        rule: "UNKNOWN_BLOCK",
        blockId,
        detail: "The model referenced a block that does not exist in this document",
      });
      continue;
    }

    if (CONTROL.test(rawText)) {
      violations.push({
        rule: "UNSAFE_TEXT",
        blockId,
        detail: "Rewritten text contains control characters",
      });
    }

    const text = sanitizeRewrite(rawText);

    if (text.length === 0) {
      violations.push({ rule: "BLANK_TEXT", blockId, detail: "Rewritten text is empty" });
      continue;
    }

    if (text === normalizeText(block.text)) continue;

    if (block.locked) {
      violations.push({
        rule: "LOCKED_BLOCK",
        blockId,
        detail: "Identity and contact blocks cannot be rewritten",
      });
      continue;
    }

    const allowance = maxRewriteLength(block.text.length);
    if (text.length > allowance) {
      violations.push({
        rule: "OVERSIZED",
        blockId,
        detail: `Rewrite is ${text.length} characters; the limit for this block is ${allowance}`,
      });
    }

    for (const token of numericTokens(text)) {
      if (!documentNumeric.has(token)) {
        violations.push({
          rule: "UNKNOWN_NUMBER",
          blockId,
          token,
          detail: `Number "${token}" does not appear anywhere in the original resume`,
        });
      }
    }

    for (const address of introduced(EMAIL, documentText(source), text)) {
      violations.push({
        rule: "NEW_CONTACT",
        blockId,
        token: address,
        detail: "Rewritten text introduces a new email address",
      });
    }
    for (const link of introduced(LINK, documentText(source), text)) {
      violations.push({
        rule: "NEW_CONTACT",
        blockId,
        token: link,
        detail: "Rewritten text introduces a new link",
      });
    }
    for (const phone of introduced(PHONE, documentText(source), text)) {
      if (phone.replace(/\D/g, "").length >= 9) {
        violations.push({
          rule: "NEW_CONTACT",
          blockId,
          token: phone,
          detail: "Rewritten text introduces a new phone number",
        });
      }
    }

    const lower = text.toLowerCase();
    for (const credential of CREDENTIALS) {
      if (lower.includes(credential) && !documentLower.includes(credential)) {
        violations.push({
          rule: "UNKNOWN_CREDENTIAL",
          blockId,
          token: credential,
          detail: `Credential "${credential}" is not present in the original resume`,
        });
      }
    }

    for (const skill of skills) {
      if (lower.includes(skill) && !documentLower.includes(skill)) {
        violations.push({
          rule: "UNKNOWN_SKILL",
          blockId,
          token: skill,
          detail: `Skill "${skill}" is claimed but never appears in the original resume`,
        });
      }
    }

    // Defence in depth: contact text must not appear in an unlocked block either.
    if (isContactText(text) && !isContactText(block.text)) {
      violations.push({
        rule: "NEW_CONTACT",
        blockId,
        detail: "Rewritten text introduces contact details",
      });
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    checkedBlocks: Object.keys(rewrites).length,
  };
}

/** Compact, prompt-safe description of what must be repaired. */
export function describeViolations(report: ClaimReport): string {
  return report.violations
    .map((violation) => `- ${violation.blockId}: ${violation.rule} — ${violation.detail}`)
    .join("\n");
}

export function violationsByBlock(report: ClaimReport): Map<string, ClaimViolation[]> {
  const grouped = new Map<string, ClaimViolation[]>();
  for (const violation of report.violations) {
    const list = grouped.get(violation.blockId) ?? [];
    list.push(violation);
    grouped.set(violation.blockId, list);
  }
  return grouped;
}

export function changedBlocks(
  source: ParsedDocument,
  rewrites: Record<string, string>,
): DocumentBlock[] {
  return Object.keys(rewrites)
    .map((blockId) => findBlock(source, blockId))
    .filter((block): block is DocumentBlock => block !== undefined);
}
