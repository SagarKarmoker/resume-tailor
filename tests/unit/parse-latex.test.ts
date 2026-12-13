import { describe, expect, it } from "vitest";

import { LatexParser, latexToText, parseLatex } from "@/adapters/parse/latex/parser";
import { RESUME_TEX, RESUME_TEX_WITH_TABLE, TEX_BYTES } from "../fixtures/latex";

/**
 * TC-PARSE-02 (R-13, R-57): LaTeX is parsed by line structure, the preamble is preserved
 * verbatim, and constructs we cannot rewrite are flagged instead of mangled.
 */
describe("LaTeX parser", () => {
  it("builds sections and list items in document order", () => {
    const document = parseLatex(RESUME_TEX);
    const titles = document.sections.map((section) => section.title);

    expect(titles).toContain("Experience");
    expect(titles).toContain("Education");
    expect(titles).toContain("Skills");
    expect(document.format).toBe("latex");
    expect(document.fidelity).toBe("high");
  });

  it("keeps the preamble byte-for-byte so the original design survives", () => {
    const document = parseLatex(RESUME_TEX);

    expect(document.preamble).toContain("\\documentclass[11pt]{article}");
    expect(document.preamble).toContain("\\newcommand{\\role}");
    expect(document.preamble?.endsWith("\\begin{document}")).toBe(true);
    expect(document.postamble).toBe("\\end{document}\n");
  });

  it("marks list items with their level and unwraps inline formatting", () => {
    const experience = parseLatex(RESUME_TEX).sections.find(
      (section) => section.title === "Experience",
    );
    expect(experience).toBeDefined();

    const items = experience?.blocks.filter((block) => block.type === "list-item") ?? [];
    expect(items).toHaveLength(2);
    expect(items[0]?.hint.listLevel).toBe(0);
    expect(items[0]?.text).toContain("40%");
    expect(items[0]?.text).toContain("Reduced latency");
  });

  it("locks the identity block", () => {
    const document = parseLatex(RESUME_TEX);
    const locked = document.sections[0]?.blocks.filter((block) => block.locked) ?? [];

    expect(document.sections[0]?.title).toBe("Contact");
    expect(locked.length).toBeGreaterThan(0);
    expect(locked.some((block) => block.text.includes("jane.doe@example.com"))).toBe(true);
  });

  it("degrades fidelity and warns when a table cannot be edited", () => {
    const document = parseLatex(RESUME_TEX_WITH_TABLE);
    const codes = document.metadata.warnings.map((warning) => warning.code);

    expect(document.fidelity).toBe("medium");
    expect(codes).toContain("LATEX_UNSUPPORTED_ENV");
  });

  it("reports a missing document environment instead of inventing one", () => {
    const document = parseLatex("\\section{Experience}\nDid a thing.\n");
    expect(document.metadata.warnings.map((warning) => warning.code)).toContain(
      "LATEX_NO_DOCUMENT_ENV",
    );
    expect(document.fidelity).toBe("medium");
  });

  it("handles escapes, dashes and bullets without leaking markup", () => {
    expect(latexToText("Reduced latency by 40\\% across 3 services")).toBe(
      "Reduced latency by 40% across 3 services",
    );
    expect(latexToText("2021--2024")).toBe("2021–2024");
    expect(latexToText("\\textbf{Acme} \\emph{Corp}")).toBe("Acme Corp");
    expect(latexToText("jane@x.com \\textbullet{} +1 555")).toBe("jane@x.com  +1 555");
  });

  it("rejects an empty file through the adapter", async () => {
    const parser = new LatexParser();
    await expect(
      parser.parse({
        filename: "resume.tex",
        mimeType: "application/x-tex",
        bytes: new Uint8Array(),
      }),
    ).rejects.toMatchObject({ code: "PARSE_FAILED" });
  });

  it("parses bytes through the adapter", async () => {
    const parser = new LatexParser();
    const document = await parser.parse({
      filename: "resume.tex",
      mimeType: "application/x-tex",
      bytes: TEX_BYTES,
    });
    expect(document.metadata.blockCount).toBeGreaterThan(5);
  });
});
