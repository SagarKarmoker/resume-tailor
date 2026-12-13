import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { createParsedDocument } from "@/domain/document/compose";
import { compareFidelity } from "@/domain/document/fidelity";
import { parseDocx } from "@/adapters/parse/docx/parser";
import {
  DocxRenderer,
  findParagraphSpans,
  replaceParagraphText,
} from "@/adapters/render/docx/renderer";
import { renderValidated } from "@/application/render/render-validated";
import { buildResumeDocx } from "../fixtures/docx";

/**
 * TC-DOCX-01 / TC-DOCX-02 (R-52, R-56): edits land in the right paragraph, everything else in the
 * package survives, and the file passes the round-trip gate.
 */
const sourceBytes = await buildResumeDocx();
const source = await parseDocx(sourceBytes);

function findAll(needle: string) {
  return source.sections
    .flatMap((section) => section.blocks)
    .filter((block) => block.text.includes(needle));
}

const bullet = findAll("Reduced latency")[0];
const education = findAll("BSc Computer Science")[0];
const heading = source.sections
  .flatMap((section) => section.blocks)
  .find((block) => block.type === "heading");

describe("DOCX renderer", () => {
  it("rewrites only the addressed paragraph and keeps the package intact", async () => {
    expect(bullet).toBeDefined();

    const before = unzipSync(sourceBytes);
    const result = await new DocxRenderer().render({
      document: source,
      sourceBytes,
      rewrites: { [bullet!.id]: "Cut latency by 40% across 3 services" },
    });

    const after = unzipSync(result.bytes);
    expect(result.appliedBlocks).toBe(1);

    // Unrelated parts of the package are byte-identical.
    for (const part of ["word/styles.xml", "word/numbering.xml", "word/settings.xml"]) {
      if (before[part] === undefined) continue;
      expect(Buffer.from(after[part]!).equals(Buffer.from(before[part]!))).toBe(true);
    }
    expect(
      Buffer.from(after["word/document.xml"]!).equals(Buffer.from(before["word/document.xml"]!)),
    ).toBe(false);

    const reparsed = await parseDocx(result.bytes);
    const reparsedBullet = reparsed.sections
      .flatMap((section) => section.blocks)
      .find((block) => block.id === bullet!.id);
    expect(reparsedBullet?.text).toBe("Cut latency by 40% across 3 services");
    expect(reparsedBullet?.type).toBe("list-item");

    // Structure is intact: same sections, same block counts, same types.
    const fidelity = compareFidelity(source, reparsed);
    expect(fidelity.valid).toBe(true);
  });

  it("escapes XML characters instead of breaking the document", async () => {
    const result = await new DocxRenderer().render({
      document: source,
      sourceBytes,
      rewrites: { [education!.id]: "BSc Computer Science & Mathematics <hons>" },
    });

    const reparsed = await parseDocx(result.bytes);
    const block = reparsed.sections
      .flatMap((section) => section.blocks)
      .find((item) => item.id === education!.id);
    expect(block?.text).toBe("BSc Computer Science & Mathematics <hons>");
  });

  it("refuses to rename headings", async () => {
    expect(heading).toBeDefined();
    const result = await new DocxRenderer().render({
      document: source,
      sourceBytes,
      rewrites: { [heading!.id]: "Work History" },
    });

    expect(result.appliedBlocks).toBe(0);
    expect(result.skippedBlocks).toBe(1);
    const reparsed = await parseDocx(result.bytes);
    expect(reparsed.sections.some((section) => section.title === heading!.text)).toBe(true);
  });

  it("refuses a document with structures it cannot address", async () => {
    const risky = createParsedDocument({
      format: "docx",
      fidelity: "medium",
      sections: [
        {
          title: "Resume",
          blocks: [{ type: "paragraph", text: "Hello", path: "word/document.xml", ref: "p0" }],
        },
      ],
      bytes: 10,
      parser: "test",
      parserVersion: "1",
    });

    await expect(
      new DocxRenderer().render({ document: risky, sourceBytes, rewrites: {} }),
    ).rejects.toMatchObject({ code: "RENDER_FAILED" });
  });

  it("rejects a locator that points outside the document", async () => {
    const broken = createParsedDocument({
      format: "docx",
      fidelity: "high",
      sections: [
        {
          title: "Resume",
          blocks: [
            { type: "paragraph", text: "Hello there", path: "word/document.xml", ref: "p999" },
          ],
        },
      ],
      bytes: 10,
      parser: "test",
      parserVersion: "1",
    });

    await expect(
      new DocxRenderer().render({
        document: broken,
        sourceBytes,
        rewrites: { s0b0: "Changed" },
      }),
    ).rejects.toMatchObject({ code: "RENDER_FAILED" });
  });

  it("passes the round-trip gate", async () => {
    const { fidelity } = await renderValidated(
      { renderer: new DocxRenderer(), reparse: (bytes) => parseDocx(bytes) },
      {
        document: source,
        sourceBytes,
        rewrites: { [bullet!.id]: "Cut latency by 40% across 3 services" },
      },
    );

    expect(fidelity.valid).toBe(true);
    expect(fidelity.score).toBe(1);
  });

  it("finds paragraph spans in document order, skipping nested paragraphs", () => {
    const xml =
      "<w:body><w:p><w:r><w:t>a</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body>";
    const spans = findParagraphSpans(xml);
    expect(spans).toHaveLength(2);

    const paragraphs = source.sections
      .flatMap((section) => section.blocks)
      .map((block) => block.source.ref);
    expect(paragraphs.every((ref) => /^p\d+$/.test(ref ?? ""))).toBe(true);
  });

  it("keeps paragraph properties when replacing text", () => {
    const paragraph =
      '<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Old</w:t></w:r><w:r><w:t> text</w:t></w:r></w:p>';
    const replaced = replaceParagraphText(paragraph, "New & safer");

    expect(replaced).toContain('<w:pStyle w:val="ListParagraph"/>');
    expect(replaced).toContain("<w:numPr>");
    expect(replaced).toContain("<w:rPr><w:b/></w:rPr>");
    expect(replaced).toContain("New &amp; safer");
    expect(replaced).not.toContain("Old");
  });
});
