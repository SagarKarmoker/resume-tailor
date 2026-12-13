import { describe, expect, it } from "vitest";

import { DocxParser, parseDocx } from "@/adapters/parse/docx/parser";
import { buildNotAZip, buildResumeDocx } from "../fixtures/docx";

/**
 * TC-PARSE-01 (R-11, R-50, R-51): DOCX is read from OOXML so the renderer can write back
 * into the same paragraphs and runs.
 */
describe("DOCX parser", () => {
  it("recovers sections, bullets, tables and identity blocks", async () => {
    const document = await parseDocx(await buildResumeDocx());

    expect(document.format).toBe("docx");
    expect(document.fidelity).toBe("high");

    const titles = document.sections.map((section) => section.title);
    expect(titles).toContain("Experience");
    expect(titles).toContain("Education");

    const blocks = document.sections.flatMap((section) => section.blocks);
    expect(blocks.some((block) => block.type === "list-item")).toBe(true);
    expect(blocks.some((block) => block.type === "table-cell")).toBe(true);
    expect(blocks.filter((block) => block.locked).length).toBeGreaterThan(0);
    expect(blocks.some((block) => block.text.includes("jane.doe@example.com"))).toBe(true);
  });

  it("gives every block a locator into document.xml", async () => {
    const document = await parseDocx(await buildResumeDocx());
    const blocks = document.sections.flatMap((section) => section.blocks);

    expect(blocks.every((block) => block.source.path === "word/document.xml")).toBe(true);
    expect(
      blocks.every((block) => typeof block.source.ref === "string" && block.source.ref.length > 0),
    ).toBe(true);
  });

  it("preserves run formatting hints", async () => {
    const document = await parseDocx(await buildResumeDocx());
    const name = document.sections
      .flatMap((section) => section.blocks)
      .find((block) => block.text.includes("JANE DOE"));

    expect(name?.hint.bold).toBe(true);
    expect(name?.hint.fontSizePt).toBe(16);
  });

  it("keeps ids stable across repeated parses of the same bytes", async () => {
    const bytes = await buildResumeDocx();
    const first = await parseDocx(bytes);
    const second = await parseDocx(bytes);

    expect(second.sections.map((section) => section.blocks.map((block) => block.id))).toEqual(
      first.sections.map((section) => section.blocks.map((block) => block.id)),
    );
    expect(second.sections.map((section) => section.blocks.map((block) => block.textHash))).toEqual(
      first.sections.map((section) => section.blocks.map((block) => block.textHash)),
    );
  });

  it("rejects a file that is not a DOCX archive", async () => {
    await expect(parseDocx(buildNotAZip())).rejects.toMatchObject({ code: "PARSE_FAILED" });
    await expect(
      new DocxParser().parse({
        filename: "resume.docx",
        mimeType: "application/docx",
        bytes: buildNotAZip(),
      }),
    ).rejects.toMatchObject({ code: "PARSE_FAILED" });
  });
});
