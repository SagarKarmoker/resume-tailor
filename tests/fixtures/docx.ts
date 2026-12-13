import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

/**
 * Fixture builder for DOCX tests. Generated at test time rather than committed as a binary so
 * the structure under test is visible in review.
 */
export async function buildResumeDocx(): Promise<Uint8Array> {
  const document = new Document({
    creator: "job-hunter tests",
    title: "Fixture resume",
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: "JANE DOE", bold: true, size: 32 })],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: "jane.doe@example.com · +1 555 010 2030 · linkedin.com/in/janedoe",
              }),
            ],
          }),
          new Paragraph({ text: "Senior Backend Engineer", style: "IntenseQuote" }),
          new Paragraph({ text: "Experience", heading: HeadingLevel.HEADING_1 }),
          new Paragraph({
            text: "Acme Corp — Senior Engineer (2021–2024)",
            heading: HeadingLevel.HEADING_2,
          }),
          new Paragraph({
            children: [new TextRun({ text: "Reduced latency by 40% across 3 services" })],
            bullet: { level: 0 },
          }),
          new Paragraph({
            children: [
              new TextRun({ text: "Led a team of 5 engineers through a billing migration" }),
            ],
            bullet: { level: 0 },
          }),
          new Paragraph({ text: "Education", heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ children: [new TextRun({ text: "BSc Computer Science, 2016" })] }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph("Skill")] }),
                  new TableCell({ children: [new Paragraph("Years")] }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph("TypeScript")] }),
                  new TableCell({ children: [new Paragraph("6")] }),
                ],
              }),
            ],
          }),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(document);
  return new Uint8Array(buffer);
}

export function buildNotAZip(): Uint8Array {
  return new TextEncoder().encode("this is not a docx archive");
}
