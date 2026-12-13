import { describe, expect, it } from "vitest";

import { createParsedDocument } from "@/domain/document/compose";
import { parseChangePlan } from "@/domain/tailoring/change-plan";
import { changedBlocks, validateRewrites, violationsByBlock } from "@/domain/tailoring/claims";
import { findBlock, type RawSection } from "@/domain/document/types";

const SECTIONS: RawSection[] = [
  {
    title: "Contact",
    blocks: [
      { type: "paragraph", text: "jane.doe@example.com", path: "p0" },
      { type: "paragraph", text: "+1 555 010 2030", path: "p1" },
      { type: "paragraph", text: "linkedin.com/in/janedoe", path: "p2" },
    ],
  },
  {
    title: "Experience",
    blocks: [
      { type: "heading", text: "Experience", path: "p3" },
      { type: "list-item", text: "Reduced latency by 40% across 3 services", path: "p4" },
      {
        type: "list-item",
        text: "Led a team of 5 engineers through a billing migration",
        path: "p5",
      },
    ],
  },
  {
    title: "Skills",
    blocks: [{ type: "paragraph", text: "TypeScript, Node.js, MongoDB", path: "p6" }],
  },
];

function source() {
  return createParsedDocument({
    format: "docx",
    fidelity: "high",
    sections: SECTIONS,
    bytes: 100,
    parser: "test",
    parserVersion: "1",
  });
}

/**
 * R-34 / TC-AN-02 citation assertion: every rewrite in a plan must cite a block that exists in
 * the source document. The two layers have different semantics, and both are pinned here:
 * `parseChangePlan` (change-plan.ts) checks only the plan's shape — it has no document to check
 * against, so a bogus block id parses fine; `validateRewrites` (claims.ts) is the gate that
 * rejects it with UNKNOWN_BLOCK, which is what stops the tailoring graph from writing it.
 */
describe("change-plan block citations (R-34)", () => {
  it("accepts a plan whose rewrites all cite existing blocks", () => {
    const document = source();
    const plan = parseChangePlan(
      JSON.stringify({
        rewrites: [
          {
            blockId: "s1b1",
            text: "Cut end-to-end latency by 40% across 3 services",
            rationale: "Aligns with the target role",
          },
          {
            blockId: "s2b0",
            text: "TypeScript, Node.js and MongoDB",
            rationale: "Matches the target stack",
          },
        ],
      }),
    );

    for (const change of plan.rewrites) {
      expect(findBlock(document, change.blockId), change.blockId).toBeDefined();
    }

    const report = validateRewrites(
      document,
      Object.fromEntries(plan.rewrites.map((change) => [change.blockId, change.text])),
    );

    expect(report.ok).toBe(true);
    expect(report.violations).toEqual([]);
    expect(report.checkedBlocks).toBe(plan.rewrites.length);
  });

  it("parses a bogus block id at the plan layer but rejects it at the citation gate", () => {
    const plan = parseChangePlan(
      JSON.stringify({
        rewrites: [{ blockId: "s9b9", text: "Anything at all", rationale: "Invented citation" }],
      }),
    );

    // Shape-only parsing does not normalize the bogus citation away...
    expect(plan.rewrites).toHaveLength(1);
    expect(plan.rewrites[0]?.blockId).toBe("s9b9");

    // ...the claims gate rejects it, and that rejection is what the graph repairs/fails on.
    const report = validateRewrites(
      source(),
      Object.fromEntries(plan.rewrites.map((change) => [change.blockId, change.text])),
    );

    expect(report.ok).toBe(false);
    expect(report.checkedBlocks).toBe(1);
    expect(report.violations).toEqual([
      expect.objectContaining({ rule: "UNKNOWN_BLOCK", blockId: "s9b9" }),
    ]);
    expect(violationsByBlock(report).get("s9b9")).toHaveLength(1);
  });

  it("rejects only the bogus citation when a plan mixes valid and invented block ids", () => {
    const document = source();
    const plan = parseChangePlan(
      JSON.stringify({
        rewrites: [
          {
            blockId: "s1b1",
            text: "Cut end-to-end latency by 40% across 3 services",
            rationale: "Aligns with the target role",
          },
          { blockId: "s7b3", text: "Invented block", rationale: "No such block" },
        ],
      }),
    );

    const report = validateRewrites(
      document,
      Object.fromEntries(plan.rewrites.map((change) => [change.blockId, change.text])),
    );

    expect(report.ok).toBe(false);
    expect(report.violations).toEqual([
      expect.objectContaining({ rule: "UNKNOWN_BLOCK", blockId: "s7b3" }),
    ]);
  });

  it("normalizes a plan that cites the same block twice to the first rewrite", () => {
    const plan = parseChangePlan(
      JSON.stringify({
        rewrites: [
          { blockId: "s1b1", text: "First rewrite", rationale: "Kept" },
          { blockId: "s1b1", text: "Second rewrite", rationale: "Dropped as a duplicate" },
        ],
      }),
    );

    expect(plan.rewrites).toEqual([{ blockId: "s1b1", text: "First rewrite", rationale: "Kept" }]);
  });

  it("drops bogus citations in changedBlocks instead of dereferencing them", () => {
    const document = source();

    expect(
      changedBlocks(document, { s1b1: "Cut latency by 40%", s9b9: "Anything at all" }).map(
        (block) => block.id,
      ),
    ).toEqual(["s1b1"]);
  });

  it("accepts a fenced plan whose citations resolve, and an empty plan", () => {
    const document = source();
    const fenced = parseChangePlan(
      "```json\n" +
        JSON.stringify({
          rewrites: [
            {
              blockId: "s1b2",
              text: "Led 5 engineers through a billing migration",
              rationale: "Same fact, tighter wording",
            },
          ],
        }) +
        "\n```",
    );
    const fencedReport = validateRewrites(
      document,
      Object.fromEntries(fenced.rewrites.map((change) => [change.blockId, change.text])),
    );
    expect(fencedReport.ok).toBe(true);

    const empty = parseChangePlan(JSON.stringify({ rewrites: [] }));
    expect(empty.rewrites).toEqual([]);
    expect(validateRewrites(document, {})).toMatchObject({ ok: true, checkedBlocks: 0 });
  });
});
