import { describe, expect, it } from "vitest";

import { createParsedDocument } from "@/domain/document/compose";
import { analyzeCoverage } from "@/domain/tailoring/coverage";
import type { RawSection } from "@/domain/document/types";

/**
 * TC-AN-01 (R-31–R-33, US-40/41): coverage maps each requirement to the blocks evidencing it,
 * counting accepted rewrites as evidence, and ranks uncovered must-haves as the gaps.
 */
const SECTIONS: RawSection[] = [
  {
    title: "Contact",
    blocks: [{ type: "paragraph", text: "jane.doe@example.com", path: "x", ref: "p0" }],
  },
  {
    title: "Experience",
    blocks: [
      { type: "heading", text: "Experience", path: "x", ref: "p1" },
      {
        type: "list-item",
        text: "Built services in TypeScript and Node.js",
        path: "x",
        ref: "p2",
      },
      { type: "list-item", text: "Cut latency by 40%", path: "x", ref: "p3" },
    ],
  },
  {
    title: "Skills",
    blocks: [
      { type: "heading", text: "Kubernetes", path: "x", ref: "p4" },
      { type: "paragraph", text: "Docker and CI pipelines", path: "x", ref: "p5" },
    ],
  },
];

function build() {
  return createParsedDocument({
    format: "docx",
    fidelity: "high",
    sections: SECTIONS,
    bytes: 512,
    parser: "test",
    parserVersion: "1",
  });
}

describe("analyzeCoverage", () => {
  it("marks terms covered by the original text, with evidence block ids", () => {
    const analysis = analyzeCoverage(build(), {
      must: ["TypeScript", "kubernetes"],
      nice: ["Docker"],
    });

    expect(analysis.coverage).toEqual([
      { term: "TypeScript", tier: "must", covered: true, blockIds: ["s1b1"] },
      // Headings count as evidence even though they are not editable.
      { term: "kubernetes", tier: "must", covered: true, blockIds: ["s2b0"] },
      { term: "Docker", tier: "nice", covered: true, blockIds: ["s2b1"] },
    ]);
    expect(analysis.gaps).toEqual([]);
  });

  it("marks a term covered via an accepted rewrite of a block", () => {
    const document = build();
    const bulletId = document.sections[1]!.blocks[2]!.id;

    const analysis = analyzeCoverage(
      document,
      { must: ["GraphQL"], nice: [] },
      { [bulletId]: "Cut latency by 40% and shipped GraphQL APIs" },
    );

    expect(analysis.coverage[0]).toEqual({
      term: "GraphQL",
      tier: "must",
      covered: true,
      blockIds: [bulletId],
    });

    // Without the rewrite the same term is a gap.
    const without = analyzeCoverage(document, { must: ["GraphQL"], nice: [] });
    expect(without.coverage[0]?.covered).toBe(false);
    expect(without.gaps).toEqual(["GraphQL"]);
  });

  it("ranks gaps as uncovered must terms only, never nice-to-haves", () => {
    const analysis = analyzeCoverage(build(), {
      must: ["Rust", "TypeScript", "Go"],
      nice: ["Rust", "Python"],
    });

    expect(analysis.gaps).toEqual(["Rust", "Go"]);
    expect(analysis.coverage.find((entry) => entry.term === "Python")).toMatchObject({
      tier: "nice",
      covered: false,
    });
  });

  it("dedupes terms case-insensitively, preserving first casing and tier", () => {
    const analysis = analyzeCoverage(build(), {
      must: ["TypeScript", "typescript", "  TypeScript  "],
      nice: ["TYPESCRIPT", "Docker", "docker"],
    });

    expect(analysis.requirements).toEqual({ must: ["TypeScript"], nice: ["Docker"] });
    expect(analysis.totalCount).toBe(2);
    expect(analysis.coverage.map((entry) => entry.tier)).toEqual(["must", "nice"]);
  });

  it("normalises case and whitespace on both terms and block text", () => {
    const analysis = analyzeCoverage(build(), {
      must: ["  node.JS   "],
      nice: ["cut   latency"],
    });

    expect(analysis.coverage[0]).toMatchObject({ term: "node.JS", covered: true });
    expect(analysis.coverage[1]?.covered).toBe(true);
  });

  it("computes coverage percentage to one decimal", () => {
    const analysis = analyzeCoverage(build(), {
      must: ["TypeScript", "Docker"],
      nice: ["Rust"],
    });

    expect(analysis.coveredCount).toBe(2);
    expect(analysis.totalCount).toBe(3);
    expect(analysis.coveragePct).toBe(66.7);
  });

  it("reports 0% with no requirements instead of dividing by zero", () => {
    const analysis = analyzeCoverage(build(), { must: [], nice: [] });

    expect(analysis).toMatchObject({ coveredCount: 0, totalCount: 0, coveragePct: 0, gaps: [] });
    expect(analysis.coverage).toEqual([]);
  });

  it("matches multi-word terms by word set when the exact phrase is absent", () => {
    const sections: RawSection[] = [
      {
        title: "Experience",
        blocks: [
          {
            type: "paragraph",
            text: "Senior backend engineer with 7 years of experience in APIs",
            path: "x",
          },
          { type: "list-item", text: "Terraform basics and Docker", path: "x" },
        ],
      },
    ];
    const document = createParsedDocument({
      format: "docx",
      fidelity: "high",
      sections,
      bytes: 256,
      parser: "test",
      parserVersion: "1",
    });

    const analysis = analyzeCoverage(document, {
      must: ["backend experience", "infrastructure as code"],
      nice: [],
    });

    // Both words present in one block, though not as the exact phrase.
    expect(analysis.coverage[0]).toMatchObject({ term: "backend experience", covered: true });
    // "infrastructure" appears nowhere, so the word-set fallback stays honest.
    expect(analysis.coverage[1]).toMatchObject({ term: "infrastructure as code", covered: false });
    expect(analysis.gaps).toEqual(["infrastructure as code"]);
  });

  it("stems long term words by prefix (migrations evidenced by migrating)", () => {
    const sections: RawSection[] = [
      {
        title: "Experience",
        blocks: [
          {
            type: "list-item",
            text: "Led migrating the claims service to three services",
            path: "x",
          },
        ],
      },
    ];
    const document = createParsedDocument({
      format: "docx",
      fidelity: "high",
      sections,
      bytes: 256,
      parser: "test",
      parserVersion: "1",
    });

    const analysis = analyzeCoverage(document, { must: ["migrations"], nice: [] });

    expect(analysis.coverage[0]).toMatchObject({ term: "migrations", covered: true });
  });

  it("caps evidence block ids at five", () => {
    const sections: RawSection[] = [
      {
        title: "Experience",
        blocks: Array.from({ length: 7 }, (_, index) => ({
          type: "list-item" as const,
          text: `Shipped TypeScript service ${index}`,
          path: "x",
        })),
      },
    ];
    const document = createParsedDocument({
      format: "docx",
      fidelity: "high",
      sections,
      bytes: 512,
      parser: "test",
      parserVersion: "1",
    });

    const analysis = analyzeCoverage(document, { must: ["TypeScript"], nice: [] });

    expect(analysis.coverage[0]?.blockIds).toHaveLength(5);
  });
});
