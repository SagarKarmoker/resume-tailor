import { PDFDocument, StandardFonts } from "pdf-lib";

/** Text-based PDF fixture; scanned PDFs are out of scope (R-12). */
export async function buildResumePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);

  page.drawText("JANE DOE", { x: 50, y: 790, size: 20, font: bold });
  page.drawText("jane.doe@example.com | +1 555 010 2030", {
    x: 50,
    y: 765,
    size: 10,
    font: regular,
  });
  page.drawText("EXPERIENCE", { x: 50, y: 720, size: 13, font: bold });
  page.drawText("Acme Corp - Senior Engineer, 2021-2024.", {
    x: 50,
    y: 700,
    size: 10,
    font: regular,
  });
  page.drawText("Reduced latency by 40 percent across the platform.", {
    x: 50,
    y: 685,
    size: 10,
    font: regular,
  });
  page.drawText("EDUCATION", { x: 50, y: 650, size: 13, font: bold });
  page.drawText("BSc Computer Science, 2016.", { x: 50, y: 630, size: 10, font: regular });

  const bytes = await pdf.save();
  return new Uint8Array(bytes);
}

export function buildBrokenPdf(): Uint8Array {
  return new TextEncoder().encode("%PDF-1.4 broken without objects");
}
