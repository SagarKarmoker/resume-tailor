import type { ParsedDocument } from "@/domain/document/types";
import type { Requirements } from "@/domain/tailoring/change-plan";
import type { ClaimViolation } from "@/domain/tailoring/claims";

/**
 * Prompt contracts (R-40, R-45).
 *
 * Rules that must hold regardless of model quality are repeated here *and* enforced
 * deterministically afterwards: the prompt is an instruction, the validator is the guarantee.
 */
export const PROMPT_VERSION = "tailoring-2026-12-13.1";

export const ANALYSIS_SYSTEM = `You extract hiring requirements from a job description.
Return ONLY a JSON object: {"must": string[], "nice": string[]}.
- "must": requirements stated as required, 1-4 words each, technology or skill names verbatim.
- "nice": preferred, bonus or "nice to have" items.
- No sentences, no duplicates, no candidate advice, at most 20 items per list.
- If the text contains no requirements, return empty arrays.`;

export function analysisUser(jobDescription: string): string {
  return `JOB DESCRIPTION\n"""\n${jobDescription.slice(0, 12_000)}\n"""`;
}

export const REWRITE_SYSTEM = `You tailor resume bullet points to a target job without inventing anything.
Return ONLY JSON: {"rewrites":[{"blockId":string,"text":string,"rationale":string}]}.

Hard rules:
1. Use only blockIds from the supplied list. Never invent ids.
2. Never add facts, numbers, percentages, dates, employers, titles, degrees or certifications that
   are not already present in the supplied text. Reuse existing numbers exactly.
3. Never add contact details (email, phone, links).
4. Keep each rewrite within about 40% of the original length, as one sentence fragment, plain text.
5. Omit blocks that should stay unchanged. Every rewrite needs a short rationale.
6. Emphasise what the job asks for using the candidate's own evidence; do not claim missing skills.
7. Locked blocks are listed for context only and must never appear in the output.`;

export function rewriteUser(
  document: ParsedDocument,
  requirements: Requirements,
  options: { maxBlocks?: number } = {},
): string {
  const limit = options.maxBlocks ?? 40;
  const lines: string[] = [];
  let included = 0;

  for (const section of document.sections) {
    for (const block of section.blocks) {
      if (block.locked) continue;
      if (included >= limit) break;
      lines.push(`${block.id} | ${section.title} | ${block.type} | ${block.text}`);
      included += 1;
    }
  }

  const locked = document.sections
    .flatMap((section) => section.blocks)
    .filter((block) => block.locked)
    .map((block) => `${block.id}: ${block.text}`);

  return [
    `TARGET REQUIREMENTS (must): ${requirements.must.join(", ") || "none stated"}`,
    `TARGET REQUIREMENTS (nice): ${requirements.nice.join(", ") || "none stated"}`,
    "",
    "EDITABLE BLOCKS (blockId | section | type | text)",
    ...lines,
    "",
    "LOCKED BLOCKS (context only)",
    ...(locked.length > 0 ? locked : ["none"]),
  ].join("\n");
}

export function repairUser(
  document: ParsedDocument,
  requirements: Requirements,
  violations: ClaimViolation[],
  previousResponse: string,
): string {
  const problems = violations
    .map((violation) => `- ${violation.blockId}: ${violation.rule} — ${violation.detail}`)
    .join("\n");

  return [
    rewriteUser(document, requirements),
    "",
    "YOUR PREVIOUS OUTPUT",
    previousResponse.slice(0, 8_000),
    "",
    "REJECTED BY THE FACT CHECKER",
    problems,
    "",
    "Return a corrected JSON object using the same schema. Remove the offending claims instead of rephrasing them.",
  ].join("\n");
}
