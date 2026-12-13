import { describe, expect, it } from "vitest";

import { LatexRenderer, escapeLatex } from "@/adapters/render/latex/renderer";
import { parseLatex } from "@/adapters/parse/latex/parser";
import { renderValidated } from "@/application/render/render-validated";
import { RESUME_TEX, RESUME_TEX_WITH_TABLE } from "../fixtures/latex";

/**
 * TC-TEX-01 / TC-VER-01 (R-54, R-56): edits land in the right place, the preamble is untouched,
 * and the file is read back and compared before it could be downloaded.
 */
const bytes = new TextEncoder().encode(RESUME_TEX);
const document = parseLatex(RESUME_TEX);

function blockIdByText(needle: string): string {
  const block = document.sections
    .flatMap((section) => section.blocks)
    .find((candidate) => candidate.text.includes(needle));
  if (block === undefined) throw new Error(`No block contains "${needle}"`);
  return block.id;
}

const BULLET = blockIdByText("Reduced latency");
const EXPERIENCE_HEADING = blockIdByText("Experience");

function textOf(result: Uint8Array): string {
  return new TextDecoder().decode(result);
}

describe("LaTeX renderer", () => {
  it("replaces only the edited blocks and keeps the preamble byte-for-byte", async () => {
    const renderer = new LatexRenderer();
    const result = await renderer.render({
      document,
      sourceBytes: bytes,
      rewrites: {
        [BULLET]: "Cut end-to-end latency by 40% across 3 services",
      },
    });

    const rendered = textOf(result.bytes);
    expect(result.appliedBlocks).toBe(1);
    expect(rendered).toContain("Cut end-to-end latency by 40\\% across 3 services");
    expect(rendered).not.toContain("Reduced latency by 40\\%");

    const sourcePreamble = RESUME_TEX.slice(0, RESUME_TEX.indexOf("\\begin{document}"));
    expect(rendered.startsWith(sourcePreamble)).toBe(true);
    expect(rendered.trimEnd().endsWith("\\end{document}")).toBe(true);
    expect(rendered).toContain("\\section{Experience}");
    expect(rendered).toContain("\\newcommand{\\role}");
  });

  it("escapes characters that would otherwise become LaTeX syntax", async () => {
    const renderer = new LatexRenderer();
    const result = await renderer.render({
      document,
      sourceBytes: bytes,
      rewrites: { [BULLET]: "Improved R&D coverage by 100% with $0 cost and a_b" },
    });

    const rendered = textOf(result.bytes);
    expect(rendered).toContain("R\\&D coverage by 100\\% with \\$0 cost and a\\_b");
    expect(escapeLatex("%")).toBe("\\%");
  });

  it("refuses to rewrite headings", async () => {
    const renderer = new LatexRenderer();
    const result = await renderer.render({
      document,
      sourceBytes: bytes,
      rewrites: { [EXPERIENCE_HEADING]: "Work History" },
    });

    expect(result.appliedBlocks).toBe(0);
    expect(result.skippedBlocks).toBe(1);
    expect(textOf(result.bytes)).toContain("\\section{Experience}");
  });

  it("refuses a document with constructs it cannot edit", async () => {
    const renderer = new LatexRenderer();
    const risky = parseLatex(RESUME_TEX_WITH_TABLE);

    await expect(
      renderer.render({
        document: risky,
        sourceBytes: new TextEncoder().encode(RESUME_TEX_WITH_TABLE),
        rewrites: {},
      }),
    ).rejects.toMatchObject({ code: "RENDER_FAILED" });
  });

  it("passes the round-trip gate after a real edit", async () => {
    const { result, fidelity } = await renderValidated(
      {
        renderer: new LatexRenderer(),
        reparse: async (renderedBytes) => parseLatex(textOf(renderedBytes)),
      },
      {
        document,
        sourceBytes: bytes,
        rewrites: { [BULLET]: "Cut latency by 40% across 3 services" },
      },
    );

    expect(fidelity.valid).toBe(true);
    expect(fidelity.failures).toEqual([]);

    const reparsed = parseLatex(textOf(result.bytes));
    expect(reparsed.sections.map((section) => section.title)).toEqual(
      document.sections.map((section) => section.title),
    );
    expect(reparsed.preamble).toBe(document.preamble);
    expect(
      reparsed.sections.flatMap((section) => section.blocks).find((block) => block.id === BULLET)
        ?.text,
    ).toContain("Cut latency by 40%");
  });

  it("fails the gate when a renderer tampers with structure", async () => {
    const broken = {
      format: "latex" as const,
      async render() {
        return {
          bytes: new TextEncoder().encode(
            "\\documentclass{article}\\begin{document}\\end{document}",
          ),
          format: "latex" as const,
          appliedBlocks: 0,
          skippedBlocks: 0,
        };
      },
    };

    await expect(
      renderValidated(
        { renderer: broken, reparse: async (rendered) => parseLatex(textOf(rendered)) },
        { document, sourceBytes: bytes, rewrites: {} },
      ),
    ).rejects.toMatchObject({ code: "RENDER_FAILED" });
  });
});
