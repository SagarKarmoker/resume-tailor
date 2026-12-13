import { describe, expect, it } from "vitest";

import { createParsedDocument } from "@/domain/document/compose";
import {
  numericTokens,
  prepareRewrites,
  sanitizeRewrite,
  validateRewrites,
  violationsByBlock,
} from "@/domain/tailoring/claims";
import type { RawSection } from "@/domain/document/types";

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
 * TC-CLAIM-01 (R-42, ADR-0005): the no-fabrication guard is deterministic, so it is tested
 * with the exact strings a model would produce.
 */
describe("no-fabrication validator", () => {
  it("accepts a rewrite that only rephrases existing facts", () => {
    const report = validateRewrites(source(), {
      s1b1: "Cut end-to-end latency by 40% across 3 services",
    });

    expect(report.ok).toBe(true);
    expect(report.violations).toEqual([]);
    expect(report.checkedBlocks).toBe(1);
  });

  it("rejects an invented percentage", () => {
    const report = validateRewrites(source(), {
      s1b1: "Reduced latency by 65% across 3 services",
    });

    expect(report.ok).toBe(false);
    expect(report.violations[0]).toMatchObject({
      rule: "UNKNOWN_NUMBER",
      token: "65",
      blockId: "s1b1",
    });
  });

  it("accepts a number that appears elsewhere in the resume", () => {
    const report = validateRewrites(source(), {
      s1b1: "Reduced latency by 40% across 5 services",
    });

    expect(report.ok).toBe(true);
  });

  it("refuses to rewrite identity blocks", () => {
    const report = validateRewrites(source(), { s0b0: "jane.doe@newemployer.example" });

    expect(report.violations.some((violation) => violation.rule === "LOCKED_BLOCK")).toBe(true);
  });

  it("reports blocks that do not exist", () => {
    const report = validateRewrites(source(), { s9b9: "Anything at all" });

    expect(report.violations[0]?.rule).toBe("UNKNOWN_BLOCK");
  });

  it("rejects empty and oversized rewrites", () => {
    expect(validateRewrites(source(), { s1b1: "   " }).violations[0]?.rule).toBe("BLANK_TEXT");
    expect(validateRewrites(source(), { s1b1: "a".repeat(400) }).violations[0]?.rule).toBe(
      "OVERSIZED",
    );
  });

  it("rejects contact details introduced into a body block", () => {
    const report = validateRewrites(source(), {
      s1b1: "Reduced latency by 40% — reach me at jane@newmail.example",
    });

    expect(report.violations.some((violation) => violation.rule === "NEW_CONTACT")).toBe(true);
  });

  it("rejects invented credentials", () => {
    const report = validateRewrites(source(), {
      s2b0: "TypeScript, Node.js, MongoDB, AWS Certified",
    });

    expect(report.violations.some((violation) => violation.rule === "UNKNOWN_CREDENTIAL")).toBe(
      true,
    );
  });

  it("rejects skills the resume never evidences when a vocabulary is supplied", () => {
    const without = validateRewrites(source(), {
      s2b0: "TypeScript, Node.js, MongoDB, Kubernetes",
    });
    expect(without.violations.some((violation) => violation.rule === "UNKNOWN_SKILL")).toBe(false);

    const withVocabulary = validateRewrites(
      source(),
      { s2b0: "TypeScript, Node.js, MongoDB, Kubernetes" },
      { knownSkills: ["kubernetes", "typescript"] },
    );
    expect(withVocabulary.violations.some((violation) => violation.rule === "UNKNOWN_SKILL")).toBe(
      true,
    );
  });

  it("flags control characters before sanitising", () => {
    const report = validateRewrites(source(), { s1b1: "Reduced latency\u0007 by 40%" });
    expect(report.violations.some((violation) => violation.rule === "UNSAFE_TEXT")).toBe(true);
  });

  it("strips model formatting habits before writing", () => {
    expect(sanitizeRewrite("**Reduced** latency by 40%")).toBe("Reduced latency by 40%");
    expect(sanitizeRewrite("- Reduced latency")).toBe("Reduced latency");
    expect(sanitizeRewrite("1. Reduced latency")).toBe("Reduced latency");
    expect(prepareRewrites({ s1b1: "`40%`" })).toEqual({ s1b1: "40%" });
  });

  it("compares numbers by value, not by spelling", () => {
    const tokens = numericTokens("Saved 1,200 hours and $1,200.00 with 40% fewer errors");
    expect(tokens).toEqual(new Set(["1200", "40"]));
  });

  it("groups violations per block for the repair prompt", () => {
    const report = validateRewrites(source(), {
      s1b1: "Reduced latency by 65% across 99 services",
      s2b0: "TypeScript, Node.js, MongoDB, AWS Certified",
    });

    const grouped = violationsByBlock(report);
    expect(grouped.get("s1b1")?.length).toBeGreaterThanOrEqual(2);
    expect(grouped.get("s2b0")?.length).toBeGreaterThanOrEqual(1);
  });
});
