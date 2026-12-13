import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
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

  it("recovers layout hints: name size/centering and heading scale", async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([612, 792]);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const name = "JANE DOE";
    const nameWidth = bold.widthOfTextAtSize(name, 20);
    page.drawText(name, { x: (612 - nameWidth) / 2, y: 730, size: 20, font: bold });
    page.drawText("EXPERIENCE", { x: 50, y: 690, size: 13, font: bold, color: rgb(1, 0, 0) });
    page.drawText("Built services in TypeScript and Node.js.", {
      x: 50,
      y: 665,
      size: 10,
      font: regular,
    });

    const document = await parsePdf(await pdf.save());
    const blocks = document.sections.flatMap((section) => section.blocks);

    const nameBlock = blocks.find((block) => block.text === name);
    expect(nameBlock?.hint.fontSizePt).toBe(20);
    expect(nameBlock?.hint.align).toBe("center");
    expect(nameBlock?.hint.bold).toBe(true);

    const heading = blocks.find((block) => block.text === "EXPERIENCE");
    expect(heading?.type).toBe("heading");
    expect(heading?.hint.fontSizePt).toBe(13);
    expect(heading?.hint.colorHex).toBe("#ff0000");
    expect(heading?.hint.yPt).toBeGreaterThan(0);
  });

  it("fails cleanly on an unreadable PDF", async () => {
    await expect(parsePdf(buildBrokenPdf())).rejects.toMatchObject({ code: "PARSE_FAILED" });
  });
});
