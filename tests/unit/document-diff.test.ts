import { describe, expect, it } from "vitest";

import { createParsedDocument } from "@/domain/document/compose";
import { diffDocuments, diffWords } from "@/domain/document/diff";

/**
 * TC-VER-04 (R-58, R-60): the review screen must show original and tailored text per block, mark
 * what changed word by word, and never hide a block the renderer added or dropped.
 */
type FixtureBlock = { type?: "paragraph" | "heading" | "list-item"; text: string };

function documentWith(sections: { title: string; blocks: FixtureBlock[] }[]) {
  return createParsedDocument({
    format: "latex",
    fidelity: "high",
    bytes: 100,
    parser: "test",
    parserVersion: "1.0.0",
    sections: sections.map((section) => ({
      title: section.title,
      blocks: section.blocks.map((block) => ({
        type: block.type ?? "paragraph",
        text: block.text,
        path: "test",
      })),
    })),
  });
}

describe("word diff", () => {
  it("marks removed and added words while keeping shared ones unmarked", () => {
    const result = diffWords("Reduced latency by 40 percent", "Cut latency by 40%");

    const removed = result.before
      .filter((segment) => segment.changed)
      .map((segment) => segment.text)
      .join("")
      .trim();
    const added = result.after
      .filter((segment) => segment.changed)
      .map((segment) => segment.text)
      .join("")
      .trim();

    expect(removed).toContain("Reduced");
    expect(removed).toContain("percent");
    expect(removed).not.toContain("latency");
    expect(added).toContain("Cut");
    expect(added).toContain("40%");
    expect(added).not.toContain("latency");
    expect(
      result.before.some((segment) => !segment.changed && segment.text.includes("latency")),
    ).toBe(true);
    expect(
      result.after.some((segment) => !segment.changed && segment.text.includes("latency")),
    ).toBe(true);
  });

  it("reconstructs both sides without losing characters", () => {
    const before = "Led a team of 5 engineers through a billing migration";
    const after = "Led 5 engineers through a payments migration";
    const result = diffWords(before, after);

    expect(result.before.map((segment) => segment.text).join("")).toBe(before);
    expect(result.after.map((segment) => segment.text).join("")).toBe(after);
  });

  it("reports an identical text as a single unchanged segment", () => {
    const result = diffWords("Same text", "Same text");
    expect(result.before).toEqual([{ text: "Same text", changed: false }]);
    expect(result.after).toEqual([{ text: "Same text", changed: false }]);
  });

  it("degrades to a whole-block change past the token cap instead of hanging", () => {
    const long = Array.from({ length: 400 }, (_, index) => `w${index}`).join(" ");
    const result = diffWords(long, `${long} extra`);

    expect(result.before).toEqual([{ text: long, changed: true }]);
    expect(result.after[0]?.changed).toBe(true);
  });
});

describe("document diff", () => {
  it("counts unchanged, changed, added and removed blocks", () => {
    const source = documentWith([
      {
        title: "Experience",
        blocks: [
          { text: "Acme Corp — Senior Engineer, 2021–2024." },
          { text: "Reduced latency by 40%." },
        ],
      },
      { title: "Education", blocks: [{ text: "BSc Computer Science, 2016." }] },
    ]);
    const target = documentWith([
      {
        title: "Experience",
        blocks: [
          { text: "Acme Corp — Senior Engineer, 2021–2024." },
          { text: "Cut latency by 40%." },
        ],
      },
      { title: "Education", blocks: [] },
    ]);

    const diff = diffDocuments(source, target);

    expect(diff.stats).toEqual({
      changedBlocks: 1,
      addedBlocks: 0,
      removedBlocks: 1,
      unchangedBlocks: 1,
    });
    expect(diff.sections[0]?.blocks[1]?.status).toBe("changed");
    expect(diff.sections[1]?.blocks[0]?.status).toBe("removed");
  });

  it("keeps the paired position so a changed bullet is compared with its own original", () => {
    const source = documentWith([
      {
        title: "Experience",
        blocks: [{ text: "Reduced latency by 40%" }, { text: "Led 5 engineers" }],
      },
    ]);
    const target = documentWith([
      {
        title: "Experience",
        blocks: [{ text: "Cut latency by 40%" }, { text: "Led 5 engineers" }],
      },
    ]);

    const diff = diffDocuments(source, target);

    expect(diff.sections[0]?.blocks[0]?.before.map((segment) => segment.text).join("")).toBe(
      "Reduced latency by 40%",
    );
    expect(diff.sections[0]?.blocks[0]?.after.map((segment) => segment.text).join("")).toBe(
      "Cut latency by 40%",
    );
    expect(diff.sections[0]?.blocks[1]?.status).toBe("unchanged");
  });

  it("shows a block the output gained as added, with nothing on the original side", () => {
    const source = documentWith([
      { title: "Experience", blocks: [{ text: "Reduced latency by 40%" }] },
    ]);
    const target = documentWith([
      {
        title: "Experience",
        blocks: [{ text: "Reduced latency by 40%" }, { text: "Mentored 3 interns" }],
      },
    ]);

    const diff = diffDocuments(source, target);
    const added = diff.sections[0]?.blocks[1];

    expect(added?.status).toBe("added");
    expect(added?.before).toEqual([]);
    expect(added?.after).toEqual([{ text: "Mentored 3 interns", changed: true }]);
  });

  it("surfaces a changed identity block as locked", () => {
    const source = documentWith([
      { title: "Contact", blocks: [{ text: "Jane Doe" }, { text: "jane.doe@example.com" }] },
    ]);
    const target = documentWith([
      { title: "Contact", blocks: [{ text: "Jane Doe Roboto" }, { text: "jane.doe@example.com" }] },
    ]);

    const diff = diffDocuments(source, target);
    const block = diff.sections[0]?.blocks[0];

    expect(block?.status).toBe("changed");
    expect(block?.locked).toBe(true);
  });

  it("keeps a section title change visible", () => {
    const source = documentWith([
      { title: "Experience", blocks: [{ text: "Reduced latency" }] },
      { title: "Education", blocks: [{ text: "BSc" }] },
    ]);
    const target = documentWith([
      { title: "Work history", blocks: [{ text: "Reduced latency" }] },
      { title: "Education", blocks: [{ text: "BSc" }] },
    ]);

    const diff = diffDocuments(source, target);
    expect(diff.sections[0]?.titleAfter).toBe("Work history");
    expect(diff.sections[0]?.titleBefore).toBe("Experience");
  });
});
