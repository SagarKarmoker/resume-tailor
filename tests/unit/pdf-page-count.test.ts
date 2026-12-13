import { describe, expect, it } from "vitest";

import { createParsedDocument } from "@/domain/document/compose";
import { comparePdfFidelity } from "@/domain/document/fidelity";
import type { RawSection } from "@/domain/document/types";

/**
 * TC-FID-02 (R-55): PDF pagination legitimately changes on re-render, so the page count is
 * reported as an informational check — present in the report, excluded from failures/score.
 */
function buildPage(title: string, text: string): RawSection {
  return {
    title,
    blocks: [{ type: "paragraph", text, path: "pdf", ref: title }],
  };
}

function build(sections: RawSection[]) {
  return createParsedDocument({
    format: "pdf",
    fidelity: "medium",
    sections,
    bytes: 2_048,
    parser: "test",
    parserVersion: "1",
  });
}

describe("comparePdfFidelity page-count reporting", () => {
  it("reports the page-count change as informational, excluded from failures and score", () => {
    const source = build([
      buildPage("Page 1", "Jane Doe built TypeScript services"),
      buildPage("Page 2", "Led a team of five engineers"),
    ]);
    const output = build([buildPage("Page 1", "Jane Doe built TypeScript services")]);

    // The second page's text is gone, so the report fails on content containment — but the
    // page-count check itself must not be among the failures or move the score.
    const report = comparePdfFidelity(source, output);

    const pageCount = report.checks.find((check) => check.name === "page-count");
    expect(pageCount).toEqual({
      name: "page-count",
      ok: true,
      informational: true,
      weight: 0,
      detail: "2 -> 1 pages",
    });
    expect(report.failures).not.toContain("page-count");
  });

  it("keeps the report valid and score at 1 when only pagination changed", () => {
    const source = build([
      buildPage("Page 1", "Jane Doe built TypeScript services"),
      buildPage("Page 2", "Led a team of five engineers"),
    ]);
    const output = build([
      buildPage("Page 1", "Jane Doe built TypeScript services Led a team of five engineers"),
    ]);

    const report = comparePdfFidelity(source, output);

    expect(report.valid).toBe(true);
    expect(report.score).toBe(1);
    expect(report.failures).toEqual([]);
    expect(report.checks.find((check) => check.name === "page-count")?.detail).toBe("2 -> 1 pages");
  });
});
