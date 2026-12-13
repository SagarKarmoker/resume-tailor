import { allBlocks, type ParsedDocument } from "@/domain/document/types";
import { analyzeCoverage, type RunAnalysis } from "@/domain/tailoring/coverage";
import type { Requirements } from "@/domain/tailoring/change-plan";

/**
 * Deterministic ATS format checks.
 *
 * Pure mapping from a parsed document (and, optionally, extracted job
 * requirements) to weighted checks. A `warn` earns half its weight; the score
 * normalises earned weight over the total weight of the checks that ran, so
 * adding the job-description coverage check changes the denominator.
 */
export type AtsCheckStatus = "pass" | "warn" | "fail";

export type AtsVerdict = "Excellent" | "Good" | "Fair" | "Needs work";

export interface AtsCheck {
  id: string;
  label: string;
  status: AtsCheckStatus;
  detail: string;
  /** Internal scoring weight; stripped from the public report. */
  weight: number;
}

export type AtsCheckResult = Omit<AtsCheck, "weight">;

export interface AtsFormatAnalysis {
  score: number;
  verdict: AtsVerdict;
  checks: AtsCheck[];
}

export interface AtsAnalysis {
  score: number;
  verdict: AtsVerdict;
  checks: AtsCheckResult[];
  coverage: RunAnalysis | null;
}

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE_RE = /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d{3,4}[\s-]?\d{3,4}(?:[\s-]?\d{2,4})?/;
const DATE_RE = /\b(?:19|20)\d{2}\b/;

const COVERAGE_WEIGHT = 20;
const MAX_GAPS_IN_DETAIL = 6;

function scoreChecks(checks: AtsCheck[]): { score: number; verdict: AtsVerdict } {
  const total = checks.reduce((sum, check) => sum + check.weight, 0);
  if (total === 0) return { score: 0, verdict: "Needs work" };
  const earned = checks.reduce((sum, check) => {
    if (check.status === "pass") return sum + check.weight;
    if (check.status === "warn") return sum + check.weight / 2;
    return sum;
  }, 0);
  const score = Math.round((100 * earned) / total);
  const verdict: AtsVerdict =
    score >= 85 ? "Excellent" : score >= 70 ? "Good" : score >= 50 ? "Fair" : "Needs work";
  return { score, verdict };
}

function hasPhone(blocks: { text: string }[]): boolean {
  // Fresh global regex per call so match iteration never carries lastIndex over.
  const phoneRe = new RegExp(PHONE_RE.source, "g");
  for (const block of blocks) {
    for (const match of block.text.matchAll(phoneRe)) {
      const digits = match[0].replace(/\D/g, "");
      if (digits.length >= 9 && digits.length <= 15) return true;
    }
  }
  return false;
}

function countWords(blocks: { text: string }[]): number {
  return blocks.reduce(
    (total, block) => total + block.text.split(/\s+/).filter((word) => word.length > 0).length,
    0,
  );
}

interface HeadingSpec {
  id: string;
  label: string;
  weight: number;
  pattern: RegExp;
  fallback: RegExp;
  passDetail: string;
  warnDetail: string;
  failDetail: string;
}

function headingCheck(document: ParsedDocument, spec: HeadingSpec): AtsCheck {
  const blocks = allBlocks(document);
  // A standard heading is a section title, a heading-typed block, or a lone
  // heading line (a short standalone line, as flattened PDF text produces).
  // Body copy merely containing the keyword is the warn fallback below, so the
  // line rule stays narrow: at most four words on the line.
  const hasHeadingLine = blocks.some((block) =>
    block.text.split("\n").some((line) => {
      const words = line
        .trim()
        .split(/\s+/)
        .filter((word) => word.length > 0);
      return words.length >= 1 && words.length <= 4 && spec.pattern.test(line);
    }),
  );
  const hasHeading =
    document.sections.some((section) => spec.pattern.test(section.title)) ||
    blocks.some((block) => block.type === "heading" && spec.pattern.test(block.text)) ||
    hasHeadingLine;
  if (hasHeading) {
    return {
      id: spec.id,
      label: spec.label,
      status: "pass",
      detail: spec.passDetail,
      weight: spec.weight,
    };
  }
  if (blocks.some((block) => spec.fallback.test(block.text))) {
    return {
      id: spec.id,
      label: spec.label,
      status: "warn",
      detail: spec.warnDetail,
      weight: spec.weight,
    };
  }
  return {
    id: spec.id,
    label: spec.label,
    status: "fail",
    detail: spec.failDetail,
    weight: spec.weight,
  };
}

export function analyzeAtsFormat(document: ParsedDocument): AtsFormatAnalysis {
  const blocks = allBlocks(document);
  const blockTotal = blocks.length;

  const bulletCount = blocks.filter((block) => block.type === "list-item").length;
  const wordCount = countWords(blocks);
  const hasEmail = blocks.some((block) => EMAIL_RE.test(block.text));
  const hasPhoneNumber = hasPhone(blocks);
  const hasDates = blocks.some((block) => DATE_RE.test(block.text));
  const hasPdfTextWarning =
    document.format === "pdf" &&
    document.metadata.warnings.some((warning) => warning.code === "PDF_TEXT_ONLY");

  const checks: AtsCheck[] = [
    {
      id: "parseable",
      label: "Readable text",
      status: blockTotal > 0 ? "pass" : "fail",
      detail:
        blockTotal > 0 ? `${blockTotal} blocks of text recovered` : "No blocks of text recovered",
      weight: 10,
    },
    {
      id: "email",
      label: "Email address",
      status: hasEmail ? "pass" : "fail",
      detail: hasEmail ? "Email address found in text" : "No email address found in the text layer",
      weight: 12,
    },
    {
      id: "phone",
      label: "Phone number",
      status: hasPhoneNumber ? "pass" : "fail",
      detail: hasPhoneNumber
        ? "Phone number found in text"
        : "No phone number found in the text layer",
      weight: 8,
    },
    headingCheck(document, {
      id: "experience-heading",
      label: "Experience heading",
      weight: 12,
      pattern: /experience|employment|work history/i,
      fallback: /\bexperience\b/i,
      passDetail: "Experience heading found",
      warnDetail: "No standard Experience heading found",
      failDetail: "No Experience heading found",
    }),
    headingCheck(document, {
      id: "skills-heading",
      label: "Skills heading",
      weight: 10,
      pattern: /skills|technologies|tech stack/i,
      fallback: /\b(?:skills?|technologies|tech stack)\b/i,
      passDetail: "Skills heading found",
      warnDetail: "No standard Skills heading found",
      failDetail: "No Skills heading found",
    }),
    headingCheck(document, {
      id: "education-heading",
      label: "Education heading",
      weight: 8,
      pattern: /education/i,
      fallback: /\beducation\b/i,
      passDetail: "Education heading found",
      warnDetail: "No standard Education heading found",
      failDetail: "No Education heading found",
    }),
    {
      id: "bullets",
      label: "Bullet points",
      status: bulletCount >= 3 ? "pass" : bulletCount >= 1 ? "warn" : "fail",
      detail:
        bulletCount >= 3
          ? `${bulletCount} bullet points found`
          : bulletCount >= 1
            ? `Only ${bulletCount} bullet points found`
            : "No bullet points found",
      weight: 10,
    },
    {
      id: "dates",
      label: "Dates",
      status: hasDates ? "pass" : "fail",
      detail: hasDates ? "Dates found in text" : "No dates found — add years to roles",
      weight: 8,
    },
    {
      id: "word-count",
      label: "Word count",
      status: wordCount >= 300 && wordCount <= 1200 ? "pass" : "warn",
      detail:
        wordCount < 300
          ? `Only ${wordCount} words — thin; add evidenced detail`
          : wordCount > 1200
            ? `${wordCount} words — consider trimming`
            : `${wordCount} words — a typical readable range`,
      weight: 8,
    },
    {
      id: "format-safety",
      label: "Format safety",
      status: hasPdfTextWarning ? "warn" : "pass",
      detail: hasPdfTextWarning
        ? "PDF text was flattened in reading order — columns/tables may confuse parsers"
        : document.format === "pdf"
          ? "PDF parsed without flattened-text warnings"
          : "Editable source format; parsers read it directly",
      weight: 8,
    },
  ];

  const { score, verdict } = scoreChecks(checks);
  return { checks, score, verdict };
}

function coverageCheck(coverage: RunAnalysis): AtsCheck {
  const pct = coverage.coveragePct;
  const status: AtsCheckStatus = pct >= 70 ? "pass" : pct >= 40 ? "warn" : "fail";
  const base = `${coverage.coveredCount} of ${coverage.totalCount} must-have terms evidenced (${pct}%).`;
  const detail =
    coverage.gaps.length > 0
      ? `${base} Missing: ${coverage.gaps.slice(0, MAX_GAPS_IN_DETAIL).join(", ")}`
      : base;
  return {
    id: "coverage",
    label: "Job description coverage",
    status,
    detail,
    weight: COVERAGE_WEIGHT,
  };
}

function toPublicChecks(checks: AtsCheck[]): AtsCheckResult[] {
  return checks.map((check) => ({
    id: check.id,
    label: check.label,
    status: check.status,
    detail: check.detail,
  }));
}

export function analyzeAts(document: ParsedDocument, requirements?: Requirements): AtsAnalysis {
  const format = analyzeAtsFormat(document);

  if (requirements === undefined) {
    return {
      score: format.score,
      verdict: format.verdict,
      checks: toPublicChecks(format.checks),
      coverage: null,
    };
  }

  const coverage = analyzeCoverage(document, requirements);
  const checks = [...format.checks, coverageCheck(coverage)];
  const { score, verdict } = scoreChecks(checks);
  return { score, verdict, checks: toPublicChecks(checks), coverage };
}
