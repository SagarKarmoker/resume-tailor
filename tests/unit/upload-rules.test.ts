import { describe, expect, it } from "vitest";

import { MAX_UPLOAD_BYTES, sanitizeFilename, validateUpload } from "@/domain/resume/upload-rules";
import { detectFormat } from "@/adapters/parse";

/**
 * TC-UP-01 / TC-UP-04 (R-10, R-16): what the product accepts, and that the rules and the parser
 * registry agree on the same extensions.
 */
describe("upload rules", () => {
  it("accepts the three supported formats", () => {
    expect(validateUpload({ filename: "resume.docx", size: 1_024 })).toMatchObject({
      format: "docx",
      extension: "docx",
    });
    expect(validateUpload({ filename: "resume.PDF", size: 1_024 })).toMatchObject({
      format: "pdf",
      extension: "pdf",
    });
    expect(validateUpload({ filename: "resume.tex", size: 1_024 })).toMatchObject({
      format: "latex",
      extension: "tex",
    });
  });

  it("rejects empty, oversized and unsupported files", () => {
    expect(() => validateUpload({ filename: "resume.docx", size: 0 })).toThrowError(
      expect.objectContaining({ code: "VALIDATION_FAILED" }),
    );
    expect(() =>
      validateUpload({ filename: "resume.docx", size: MAX_UPLOAD_BYTES + 1 }),
    ).toThrowError(expect.objectContaining({ code: "VALIDATION_FAILED" }));
    expect(() => validateUpload({ filename: "resume.pages", size: 10 })).toThrowError(
      expect.objectContaining({ code: "UNSUPPORTED_FORMAT" }),
    );
    expect(() => validateUpload({ filename: "resume", size: 10 })).toThrowError(
      expect.objectContaining({ code: "UNSUPPORTED_FORMAT" }),
    );
  });

  it("agrees with the parser registry on every accepted extension", () => {
    for (const filename of ["a.docx", "a.pdf", "a.tex", "a.latex"]) {
      const rules = validateUpload({ filename, size: 10 });
      expect(detectFormat(filename, "")).toBe(rules.format);
    }
  });

  it("strips directories, control characters and traversal attempts", () => {
    expect(sanitizeFilename("../../etc/passwd.docx")).toBe("passwd.docx");
    expect(sanitizeFilename("C:\\Users\\me\\resume final.pdf")).toBe("resume final.pdf");
    expect(sanitizeFilename("resume\u0000.docx")).toBe("resume.docx");
    expect(sanitizeFilename("...hidden.tex")).toBe("hidden.tex");
    expect(sanitizeFilename("")).toBe("resume");
    expect(sanitizeFilename("résumé.docx")).toBe("r_sum_.docx");
  });

  it("caps absurdly long names", () => {
    const long = `${"a".repeat(400)}.docx`;
    expect(sanitizeFilename(long).length).toBeLessThanOrEqual(120);
  });
});
