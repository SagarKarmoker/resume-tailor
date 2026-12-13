import { describe, expect, it } from "vitest";

import { parsePdf } from "@/adapters/parse/pdf/parser";
import { buildBrokenPdf, buildResumePdf } from "../fixtures/pdf";

/**
 * TC-PARSE-03 (R-12, R-56): PDF text is recoverable, styling is not, and the parser says so
 * instead of pretending the output will look the same.
 */
describe("PDF parser", () => {
  it("extracts text and labels the result as low fidelity", async () => {
    const document = await parsePdf(await buildResumePdf());

    expect(document.format).toBe("pdf");
    expect(document.fidelity).toBe("low");
    expect(document.sections[0]?.title).toBe("Page 1");

    const text = document.sections.flatMap((section) => section.blocks.map((block) => block.text));
    expect(text.join(" ")).toContain("JANE DOE");
    expect(text.join(" ")).toContain("Acme Corp");
  });

  it("warns that styling and layout cannot be inspected", async () => {
    const document = await parsePdf(await buildResumePdf());
    const codes = document.metadata.warnings.map((warning) => warning.code);

    expect(codes).toContain("PDF_NO_STYLE_INFO");
    expect(codes).toContain("PDF_TEXT_ONLY");
    expect(document.metadata.parser).toBe("pdf-text");
  });

  it("fails cleanly on an unreadable PDF", async () => {
    await expect(parsePdf(buildBrokenPdf())).rejects.toMatchObject({ code: "PARSE_FAILED" });
  });
});
