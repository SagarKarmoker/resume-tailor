import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { PdfParser, parsePdf } from "@/adapters/parse/pdf/parser";
import { PdfRenderer, sanitizePdfText } from "@/adapters/render/pdf/renderer";
import { createRenderer, hasRenderer } from "@/adapters/render";
import { renderValidated } from "@/application/render/render-validated";
import { createParsedDocument } from "@/domain/document/compose";
import { comparePdfFidelity } from "@/domain/document/fidelity";
import { documentText, type ParsedDocument } from "@/domain/document/types";
import { buildResumePdf } from "../fixtures/pdf";

/**
 * TC-PDF-01 (US-47, R-50/R-53/R-56, ADR-0004): a parsed PDF is re-rendered as a clean PDF,
 * rewrites land by block id, identity text and headings survive, and the MEDIUM-fidelity
 * round-trip gate accepts the result even though pagination may shift.
 */
const parser = new PdfParser();
const sourceBytes = await buildResumePdf();
const document = await parsePdf(sourceBytes);

function reparse(bytes: Uint8Array): Promise<ParsedDocument> {
  return parser.parse({ filename: "rendered.pdf", mimeType: "application/pdf", bytes });
}

function collapsed(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function blockByText(source: ParsedDocument, needle: string) {
  const block = source.sections
    .flatMap((section) => section.blocks)
    .find((candidate) => candidate.text.includes(needle));
  if (block === undefined) throw new Error(`No block contains "${needle}"`);
  return block;
}

const BULLET = blockByText(document, "Reduced latency");
const LOCKED = document.sections.flatMap((section) => section.blocks).find((block) => block.locked);

/** Deterministic synthetic PDF document: one heading, one list item, one locked contact line. */
function syntheticPdf() {
  return createParsedDocument({
    format: "pdf",
    fidelity: "low",
    sections: [
      {
        title: "Page 1",
        blocks: [
          { type: "heading", text: "Experience", path: "page1" },
          { type: "list-item", text: "Built fast APIs", path: "page1" },
          { type: "paragraph", text: "jane.doe@example.com", path: "page1" },
        ],
      },
    ],
    bytes: sourceBytes.byteLength,
    parser: "pdf-text",
    parserVersion: "1.0.0",
  });
}

describe("PDF renderer", () => {
  it("renders a parsed PDF fixture and applies a rewrite by block id", async () => {
    const result = await new PdfRenderer().render({
      document,
      sourceBytes,
      rewrites: { [BULLET.id]: "Cut latency by 40 percent across the platform." },
    });

    expect(result.format).toBe("pdf");
    expect(result.appliedBlocks).toBe(1);
    expect(new TextDecoder().decode(result.bytes.slice(0, 5))).toBe("%PDF-");

    const reparsed = await reparse(result.bytes);
    const outputText = collapsed(documentText(reparsed));
    expect(outputText).toContain("cut latency by 40 percent across the platform.");
    expect(outputText).not.toContain("reduced latency by 40 percent");
  });

  it("keeps locked identity text unchanged in the re-rendered PDF", async () => {
    expect(LOCKED).toBeDefined();

    const result = await new PdfRenderer().render({
      document,
      sourceBytes,
      rewrites: { [LOCKED!.id]: "jane.doe@evil.example" },
    });

    expect(result.appliedBlocks).toBe(0);
    expect(result.skippedBlocks).toBe(1);

    const reparsed = await reparse(result.bytes);
    const outputText = collapsed(documentText(reparsed));
    expect(outputText).toContain(collapsed(LOCKED!.text));
    expect(outputText).not.toContain("jane.doe@evil.example");
  });

  it("refuses heading and locked rewrites while applying list-item rewrites", async () => {
    const synthetic = syntheticPdf();
    const heading = blockByText(synthetic, "Experience");
    const listItem = blockByText(synthetic, "Built fast APIs");
    const contact = blockByText(synthetic, "jane.doe@example.com");
    expect(contact.locked).toBe(true);

    const result = await new PdfRenderer().render({
      document: synthetic,
      sourceBytes,
      rewrites: {
        [heading.id]: "Work History",
        [listItem.id]: "Shipped fast APIs for 3 services.",
        [contact.id]: "jane.doe@evil.example",
      },
    });

    expect(result.appliedBlocks).toBe(1);
    expect(result.skippedBlocks).toBe(2);

    const reparsed = await reparse(result.bytes);
    const outputText = collapsed(documentText(reparsed));
    expect(outputText).toContain("shipped fast apis for 3 services.");
    expect(outputText).toContain("experience");
    expect(outputText).toContain("jane.doe@example.com");
    expect(outputText).not.toContain("work history");
    expect(outputText).not.toContain("jane.doe@evil.example");
  });

  it("sanitises smart punctuation to WinAnsi-safe text instead of throwing", async () => {
    expect(sanitizePdfText("“latency” — a • b…")).toBe('"latency" - a - b...');

    const synthetic = syntheticPdf();
    const listItem = blockByText(synthetic, "Built fast APIs");
    const result = await new PdfRenderer().render({
      document: synthetic,
      sourceBytes,
      rewrites: { [listItem.id]: "Cut “latency” — by 40%…" },
    });

    expect(new TextDecoder().decode(result.bytes.slice(0, 5))).toBe("%PDF-");
    const reparsed = await reparse(result.bytes);
    expect(collapsed(documentText(reparsed))).toContain('cut "latency" - by 40%...');
  });

  it("passes the round-trip gate for PDF", async () => {
    const { result, fidelity } = await renderValidated(
      { renderer: new PdfRenderer(), reparse },
      {
        document,
        sourceBytes,
        rewrites: { [BULLET.id]: "Cut latency by 40 percent across the platform." },
      },
    );

    expect(result.format).toBe("pdf");
    expect(fidelity.valid).toBe(true);
    expect(fidelity.failures).toEqual([]);
  });

  it("throws RENDER_FAILED for a document of the wrong format", async () => {
    const docx = createParsedDocument({
      format: "docx",
      fidelity: "high",
      sections: [
        {
          title: "Resume",
          blocks: [
            { type: "paragraph", text: "Hello there", path: "word/document.xml", ref: "p0" },
          ],
        },
      ],
      bytes: 10,
      parser: "test",
      parserVersion: "1",
    });

    await expect(
      new PdfRenderer().render({ document: docx, sourceBytes, rewrites: {} }),
    ).rejects.toMatchObject({ code: "RENDER_FAILED" });
  });

  it("throws RENDER_FAILED for an empty document", async () => {
    const empty = createParsedDocument({
      format: "pdf",
      fidelity: "low",
      sections: [{ title: "Page 1", blocks: [{ type: "paragraph", text: "   ", path: "page1" }] }],
      bytes: 10,
      parser: "test",
      parserVersion: "1",
    });

    await expect(
      new PdfRenderer().render({ document: empty, sourceBytes, rewrites: {} }),
    ).rejects.toMatchObject({ code: "RENDER_FAILED" });
  });

  it("preserves the source page size (Letter) instead of forcing A4", async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([612, 792]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText("Jane Doe resume body line.", { x: 50, y: 700, size: 10, font });
    const letterBytes = await pdf.save();

    const parsed = await parsePdf(letterBytes);
    const result = await new PdfRenderer().render({
      document: parsed,
      sourceBytes: letterBytes,
      rewrites: {},
    });

    const output = await PDFDocument.load(result.bytes);
    const size = output.getPage(0).getSize();
    expect(size.width).toBe(612);
    expect(size.height).toBe(792);
  });

  it("is registered in the renderer registry", () => {
    expect(hasRenderer("pdf")).toBe(true);
    expect(createRenderer("pdf")).toBeInstanceOf(PdfRenderer);
    expect(createRenderer("pdf").format).toBe("pdf");
  });
});

describe("PDF fidelity comparison", () => {
  it("fails when locked text does not survive", () => {
    const source = syntheticPdf();
    const tampered = createParsedDocument({
      format: "pdf",
      fidelity: "low",
      sections: [
        {
          title: "Page 1",
          blocks: [
            { type: "heading", text: "Experience", path: "page1" },
            { type: "list-item", text: "Built fast APIs", path: "page1" },
            { type: "paragraph", text: "someone.else@example.com", path: "page1" },
          ],
        },
      ],
      bytes: 10,
      parser: "pdf-text",
      parserVersion: "1.0.0",
    });

    const report = comparePdfFidelity(source, tampered);
    expect(report.valid).toBe(false);
    expect(report.failures).toContain("locked-text");
  });

  it("accepts different section/block structure when the expected text survives", () => {
    const source = syntheticPdf();
    // One merged paragraph instead of heading + list-item + contact blocks: the strict
    // comparator would reject this, the MEDIUM PDF comparator must accept it.
    const merged = createParsedDocument({
      format: "pdf",
      fidelity: "low",
      sections: [
        {
          title: "Page 1",
          blocks: [
            {
              type: "paragraph",
              text: "Experience Built fast APIs jane.doe@example.com",
              path: "page1",
            },
          ],
        },
      ],
      bytes: 10,
      parser: "pdf-text",
      parserVersion: "1.0.0",
    });

    const report = comparePdfFidelity(source, merged);
    expect(report.valid).toBe(true);
    expect(report.failures).toEqual([]);
  });

  it("fails when the rewritten text is missing", () => {
    const source = syntheticPdf();
    const listItem = blockByText(source, "Built fast APIs");
    const output = createParsedDocument({
      format: "pdf",
      fidelity: "low",
      sections: [
        {
          title: "Page 1",
          blocks: [
            { type: "heading", text: "Experience", path: "page1" },
            { type: "list-item", text: "Built slow APIs", path: "page1" },
            { type: "paragraph", text: "jane.doe@example.com", path: "page1" },
          ],
        },
      ],
      bytes: 10,
      parser: "pdf-text",
      parserVersion: "1.0.0",
    });

    const report = comparePdfFidelity(source, output, {
      [listItem.id]: "Shipped fast APIs for 3 services.",
    });
    expect(report.valid).toBe(false);
    expect(report.failures).toContain("rewritten-text");
  });
});
