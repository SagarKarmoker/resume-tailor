import { describe, expect, it } from "vitest";

import { createParsedDocument, withRewrites } from "@/domain/document/compose";
import { compareFidelity } from "@/domain/document/fidelity";
import type { RawSection } from "@/domain/document/types";

const SECTIONS: RawSection[] = [
  {
    title: "Contact",
    blocks: [
      { type: "paragraph", text: "jane.doe@example.com", path: "word/document.xml", ref: "p0" },
      { type: "paragraph", text: "+1 555 010 2030", path: "word/document.xml", ref: "p1" },
    ],
  },
  {
    title: "Experience",
    blocks: [
      { type: "heading", text: "Experience", path: "word/document.xml", ref: "p2" },
      {
        type: "list-item",
        text: "Reduced latency by 40% across 3 services",
        path: "word/document.xml",
        ref: "p3",
      },
      {
        type: "list-item",
        text: "Led a team of 5 engineers",
        path: "word/document.xml",
        ref: "p4",
      },
    ],
  },
];

function build(sections: RawSection[] = SECTIONS) {
  return createParsedDocument({
    format: "docx",
    fidelity: "high",
    sections,
    bytes: 1_024,
    parser: "test",
    parserVersion: "1",
  });
}

/**
 * TC-FID-01 (R-51, R-55): the round-trip guard must accept text edits and reject structural
 * damage. This is the check that keeps a broken renderer from shipping a mangled resume.
 */
describe("fidelity comparison", () => {
  it("accepts identical structure with rewritten bullet text", () => {
    const source = build();
    const output = withRewrites(source, { s1b1: "Cut latency by 40% across 3 services" });

    const report = compareFidelity(source, output);
    expect(report.valid).toBe(true);
    expect(report.score).toBe(1);
    expect(report.failures).toEqual([]);
  });

  it("rejects a dropped section", () => {
    const report = compareFidelity(build(), build([SECTIONS[0]!]));

    expect(report.valid).toBe(false);
    expect(report.failures).toContain("section-count");
  });

  it("rejects a renamed heading", () => {
    const renamed: RawSection[] = [
      SECTIONS[0]!,
      {
        ...SECTIONS[1]!,
        title: "Work History",
        blocks: [
          { type: "heading", text: "Work History", path: "x" },
          ...SECTIONS[1]!.blocks.slice(1),
        ],
      },
    ];
    const report = compareFidelity(build(), build(renamed));

    expect(report.valid).toBe(false);
    expect(report.failures).toContain("section-titles");
  });

  it("rejects an inserted or removed block", () => {
    const trimmed: RawSection[] = [
      SECTIONS[0]!,
      { ...SECTIONS[1]!, blocks: SECTIONS[1]!.blocks.slice(0, 2) },
    ];

    expect(compareFidelity(build(), build(trimmed)).failures).toContain("block-counts");
  });

  it("rejects a modified identity block", () => {
    const tampered: RawSection[] = [
      {
        ...SECTIONS[0]!,
        blocks: [
          {
            type: "paragraph",
            text: "jane.doe@evil.example",
            path: "word/document.xml",
            ref: "p0",
          },
          SECTIONS[0]!.blocks[1]!,
        ],
      },
      SECTIONS[1]!,
    ];

    const report = compareFidelity(build(), build(tampered));
    expect(report.valid).toBe(false);
    expect(report.failures).toContain("locked-text");
  });

  it("rejects a changed block type sequence", () => {
    const altered: RawSection[] = [
      SECTIONS[0]!,
      {
        ...SECTIONS[1]!,
        blocks: [
          SECTIONS[1]!.blocks[0]!,
          { ...SECTIONS[1]!.blocks[1]!, type: "paragraph" },
          SECTIONS[1]!.blocks[2]!,
        ],
      },
    ];

    expect(compareFidelity(build(), build(altered)).failures).toContain("block-types");
  });

  it("scores partial damage below one", () => {
    const report = compareFidelity(
      build(),
      build([{ ...SECTIONS[0]!, title: "Identity" }, SECTIONS[1]!]),
    );

    expect(report.valid).toBe(false);
    expect(report.score).toBeGreaterThan(0);
    expect(report.score).toBeLessThan(1);
  });
});
