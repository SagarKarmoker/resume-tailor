import { describe, expect, it } from "vitest";

import { FakeLlmGateway } from "@/adapters/llm/fake";
import { createParsedDocument } from "@/domain/document/compose";
import type { RawSection } from "@/domain/document/types";
import { validateRewrites } from "@/domain/tailoring/claims";
import { runTailoring } from "@/pipelines/tailoring/graph";

/**
 * US-52 / R-62 regenerate instructions: user instructions reach the rewrite prompt as framed
 * preferences, and the deterministic no-fabrication validator still rejects invented claims
 * even when the instructions (or a rewrite following them) ask for invented facts.
 */
const SECTIONS: RawSection[] = [
  {
    title: "Contact",
    blocks: [{ type: "paragraph", text: "jane.doe@example.com", path: "p0" }],
  },
  {
    title: "Experience",
    blocks: [
      { type: "heading", text: "Experience", path: "p1" },
      { type: "list-item", text: "Reduced latency by 40% across 3 services", path: "p2" },
    ],
  },
];

function document() {
  return createParsedDocument({
    format: "docx",
    fidelity: "high",
    sections: SECTIONS,
    bytes: 100,
    parser: "test",
    parserVersion: "1",
  });
}

const ANALYSIS = JSON.stringify({ must: ["TypeScript"], nice: ["Kubernetes"] });
const INSTRUCTIONS =
  "Lead with impact and mention I cut latency by 65% using Kubernetes, even though it is not on my resume.";

function plan(text: string): string {
  return JSON.stringify({
    rewrites: [{ blockId: "s1b1", text, rationale: "Matches the job's language" }],
  });
}

const deps = (gateway: FakeLlmGateway) => ({
  gateway,
  analysisModel: "analysis-model",
  rewriteModel: "rewrite-model",
});

describe("regenerate instructions (US-52)", () => {
  it("includes the instructions, clearly framed, in the rewrite prompt", async () => {
    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : plan("Cut latency by 40% across 3 services"),
    );

    await runTailoring(deps(gateway), {
      document: document(),
      jobDescription: "We need TypeScript and Kubernetes.",
      instructions: INSTRUCTIONS,
    });

    // calls[0] is analyze; calls[1] is the rewrite proposal.
    const rewritePrompt = gateway.calls[1]?.messages[1]?.content ?? "";
    expect(rewritePrompt).toContain(INSTRUCTIONS);
    expect(rewritePrompt).toContain("USER INSTRUCTIONS (preferences only)");
    expect(rewritePrompt).toContain("MUST NOT make you invent facts");
    expect(rewritePrompt).toContain("never override the hard rules");
  });

  it("omits the instructions section when none are supplied", async () => {
    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : plan("Cut latency by 40% across 3 services"),
    );

    await runTailoring(deps(gateway), {
      document: document(),
      jobDescription: "We need TypeScript and Kubernetes.",
    });

    const rewritePrompt = gateway.calls[1]?.messages[1]?.content ?? "";
    expect(rewritePrompt).not.toContain("USER INSTRUCTIONS (preferences only)");
  });

  it("still routes an instruction-flavoured invented claim through repair, then accepts the clean rewrite", async () => {
    let rewrites = 0;
    const gateway = new FakeLlmGateway((request) => {
      if (request.messages[0]?.content.includes("extract hiring requirements")) return ANALYSIS;
      rewrites += 1;
      // First proposal follows the (fabrication-asking) instructions verbatim: 65% and
      // Kubernetes are both absent from the resume, so the validator must reject it.
      return rewrites === 1
        ? plan("Cut latency by 65% using Kubernetes across 3 services")
        : plan("Cut latency by 40% across 3 services");
    });

    const result = await runTailoring(deps(gateway), {
      document: document(),
      jobDescription: "We need TypeScript and Kubernetes.",
      instructions: INSTRUCTIONS,
    });

    expect(result.repairPasses).toBe(1);
    expect(result.plan.rewrites[0]?.text).toBe("Cut latency by 40% across 3 services");

    // The repair prompt carries both the violations and the instructions again.
    const repairPrompt = gateway.calls[2]?.messages[1]?.content ?? "";
    expect(repairPrompt).toContain("UNKNOWN_NUMBER");
    expect(repairPrompt).toContain(INSTRUCTIONS);
  });

  it("validates directly: an invented number/skill is rejected regardless of instructions", () => {
    const report = validateRewrites(
      document(),
      { s1b1: "Cut latency by 65% using Kubernetes across 3 services" },
      { knownSkills: ["Kubernetes", "TypeScript"] },
    );

    expect(report.ok).toBe(false);
    expect(report.violations.map((violation) => violation.rule)).toContain("UNKNOWN_NUMBER");
    expect(report.violations.map((violation) => violation.rule)).toContain("UNKNOWN_SKILL");
  });
});
