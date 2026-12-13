import { describe, expect, it } from "vitest";

import { createParsedDocument } from "@/domain/document/compose";
import type { RawSection } from "@/domain/document/types";
import { FakeLlmGateway } from "@/adapters/llm/fake";
import { runTailoring } from "@/pipelines/tailoring/graph";

/**
 * TC-GEN-01/02/04 (R-42, R-43): the graph proposes, the validator decides, and a run that cannot
 * pass the fact checks fails instead of returning unchecked text.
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

describe("tailoring graph", () => {
  it("returns a plan when the rewrite preserves every fact", async () => {
    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : plan("Cut latency by 40% across 3 services"),
    );

    const result = await runTailoring(deps(gateway), {
      document: document(),
      jobDescription: "We need TypeScript and Kubernetes.",
    });

    expect(result.plan.rewrites).toHaveLength(1);
    expect(result.plan.rewrites[0]).toMatchObject({
      blockId: "s1b1",
      text: "Cut latency by 40% across 3 services",
    });
    expect(result.requirements.must).toEqual(["TypeScript"]);
    expect(result.repairPasses).toBe(0);
    expect(result.usage.totalTokens).toBeGreaterThan(0);
    expect(gateway.calls).toHaveLength(2);
  });

  it("sends violations back to the model and accepts the repaired plan", async () => {
    let rewrites = 0;
    const gateway = new FakeLlmGateway((request) => {
      if (request.messages[0]?.content.includes("extract hiring requirements")) return ANALYSIS;
      rewrites += 1;
      return rewrites === 1
        ? plan("Cut latency by 65% across 3 services")
        : plan("Cut latency by 40%");
    });

    const result = await runTailoring(deps(gateway), {
      document: document(),
      jobDescription: "We need TypeScript.",
    });

    expect(result.repairPasses).toBe(1);
    expect(result.plan.rewrites[0]?.text).toBe("Cut latency by 40%");
    expect(gateway.calls).toHaveLength(3);

    const repairPrompt = gateway.calls[2]?.messages[1]?.content ?? "";
    expect(repairPrompt).toContain("UNKNOWN_NUMBER");
    expect(repairPrompt).toContain("65");
  });

  it("fails the run after the repair budget is spent", async () => {
    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : plan("Cut latency by 65% across 3 services"),
    );

    await expect(
      runTailoring(deps(gateway), {
        document: document(),
        jobDescription: "We need TypeScript.",
      }),
    ).rejects.toMatchObject({ code: "MODEL_OUTPUT_INVALID" });

    // analyze + propose + two repairs, then reject.
    expect(gateway.calls).toHaveLength(4);
  });

  it("rejects invented skills that the resume never evidences", async () => {
    let rewrites = 0;
    const gateway = new FakeLlmGateway((request) => {
      if (request.messages[0]?.content.includes("extract hiring requirements")) return ANALYSIS;
      rewrites += 1;
      return rewrites === 1
        ? plan("Cut latency by 40% with Kubernetes")
        : plan("Cut latency by 40% across 3 services");
    });

    const result = await runTailoring(deps(gateway), {
      document: document(),
      jobDescription: "We need TypeScript and Kubernetes.",
    });

    expect(result.repairPasses).toBe(1);
    expect(gateway.calls[2]?.messages[1]?.content).toContain("UNKNOWN_SKILL");
  });

  it("rejects malformed model JSON without retrying forever", async () => {
    const gateway = new FakeLlmGateway(() => "Sure! Here is the plan: not json");

    await expect(
      runTailoring(deps(gateway), {
        document: document(),
        jobDescription: "We need TypeScript.",
      }),
    ).rejects.toMatchObject({ code: "MODEL_OUTPUT_INVALID" });

    expect(gateway.calls).toHaveLength(1);
  });

  it("requires a job description", async () => {
    const gateway = new FakeLlmGateway(() => ANALYSIS);
    await expect(
      runTailoring(deps(gateway), { document: document(), jobDescription: "   " }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(gateway.calls).toHaveLength(0);
  });
});
