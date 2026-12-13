import { describe, expect, it } from "vitest";

import { analyzeAts, analyzeAtsFormat } from "@/domain/ats/checks";
import { createParsedDocument } from "@/domain/document/compose";
import type { ParseWarning, RawSection } from "@/domain/document/types";

/**
 * ATS format checks: weighted deterministic scoring (warn = half weight),
 * verdict thresholds at 85/70/50, and the JD coverage check appended only
 * when requirements are supplied.
 *
 * Format weights: parseable 10, email 12, phone 8, experience-heading 12,
 * skills-heading 10, education-heading 8, bullets 10, dates 8, word-count 8,
 * format-safety 8 (total 94). Coverage adds 20, for a total of 114.
 */
const FILLER = "Built reliable services with measurable impact across many teams. ".repeat(60);

type HeadingMode = "heading" | "word" | "none";

interface BuildOptions {
  format?: "docx" | "pdf" | "latex";
  warnings?: ParseWarning[];
  contact?: string;
  experience?: HeadingMode;
  skills?: HeadingMode;
  education?: HeadingMode;
  bulletCount?: number;
  includeDates?: boolean;
  filler?: string;
}

function buildDoc(options: BuildOptions = {}) {
  const {
    format = "docx",
    contact = "Jane Doe jane.doe@example.com +1 (415) 555-0132",
    experience = "heading",
    skills = "heading",
    education = "heading",
    bulletCount = 3,
    includeDates = true,
    filler,
  } = options;

  const bullets = Array.from({ length: bulletCount }, (_, index) => ({
    type: "list-item" as const,
    text: `Built service ${index} and shipped APIs${includeDates ? ` in ${2021 - index}` : ""}`,
    path: "x",
  }));

  const experienceSection: RawSection =
    experience === "heading"
      ? {
          title: "Experience",
          blocks: [
            { type: "heading", text: "Experience", path: "x" },
            ...bullets,
            ...(filler ? [{ type: "paragraph" as const, text: filler, path: "x" }] : []),
          ],
        }
      : {
          title: experience === "word" ? "Profile" : "Roles",
          blocks: [
            {
              type: "paragraph",
              text:
                experience === "word"
                  ? "Seven years of experience building backend systems"
                  : "Built backend systems and shipped APIs",
              path: "x",
            },
            ...bullets,
            ...(filler ? [{ type: "paragraph" as const, text: filler, path: "x" }] : []),
          ],
        };

  const skillsSection: RawSection =
    skills === "heading"
      ? {
          title: "Skills",
          blocks: [
            { type: "heading", text: "Skills", path: "x" },
            { type: "paragraph", text: "TypeScript Kubernetes Docker", path: "x" },
          ],
        }
      : {
          title: "Toolkit",
          blocks: [
            {
              type: "paragraph",
              text:
                skills === "word"
                  ? "Daily skills include TypeScript and Kubernetes"
                  : "TypeScript Kubernetes Docker",
              path: "x",
            },
          ],
        };

  const educationSection: RawSection =
    education === "heading"
      ? {
          title: "Education",
          blocks: [
            { type: "heading", text: "Education", path: "x" },
            {
              type: "paragraph",
              text: `BSc Computer Science, Example University${includeDates ? ", 2019" : ""}`,
              path: "x",
            },
          ],
        }
      : {
          title: "Background",
          blocks: [
            {
              type: "paragraph",
              text:
                education === "word"
                  ? "Education includes a BSc in Computer Science"
                  : "BSc in Computer Science, Example University",
              path: "x",
            },
          ],
        };

  return createParsedDocument({
    format,
    fidelity: format === "pdf" ? "low" : "high",
    sections: [
      { title: "Contact", blocks: [{ type: "paragraph", text: contact, path: "x" }] },
      experienceSection,
      skillsSection,
      educationSection,
    ],
    bytes: 1024,
    parser: "test",
    parserVersion: "1",
    ...(options.warnings ? { warnings: options.warnings } : {}),
  });
}

function byId<T extends { id: string }>(checks: T[]): Map<string, T> {
  return new Map(checks.map((check) => [check.id, check]));
}

describe("analyzeAtsFormat", () => {
  it("passes every check for a complete resume and scores 100", () => {
    const analysis = analyzeAtsFormat(buildDoc({ filler: FILLER }));

    expect(analysis.checks.map((check) => check.id)).toEqual([
      "parseable",
      "email",
      "phone",
      "experience-heading",
      "skills-heading",
      "education-heading",
      "bullets",
      "dates",
      "word-count",
      "format-safety",
    ]);
    expect(analysis.checks.every((check) => check.status === "pass")).toBe(true);
    expect(Object.fromEntries(analysis.checks.map((check) => [check.id, check.weight]))).toEqual({
      parseable: 10,
      email: 12,
      phone: 8,
      "experience-heading": 12,
      "skills-heading": 10,
      "education-heading": 8,
      bullets: 10,
      dates: 8,
      "word-count": 8,
      "format-safety": 8,
    });
    // 10 blocks: contact 1 + experience heading/bullets/filler 5 + skills 2 + education 2.
    expect(byId(analysis.checks).get("parseable")?.detail).toBe("10 blocks of text recovered");
    expect(byId(analysis.checks).get("email")?.detail).toBe("Email address found in text");
    expect(analysis.score).toBe(100);
    expect(analysis.verdict).toBe("Excellent");
  });

  it("fails email, phone, headings, bullets and dates on a bare document", () => {
    const analysis = analyzeAtsFormat(
      buildDoc({
        contact: "Jane Doe",
        experience: "none",
        skills: "none",
        education: "none",
        bulletCount: 0,
        includeDates: false,
      }),
    );
    const checks = byId(analysis.checks);

    expect(checks.get("parseable")?.status).toBe("pass");
    expect(checks.get("email")).toMatchObject({
      status: "fail",
      detail: "No email address found in the text layer",
    });
    expect(checks.get("phone")?.status).toBe("fail");
    expect(checks.get("experience-heading")?.status).toBe("fail");
    expect(checks.get("skills-heading")?.status).toBe("fail");
    expect(checks.get("education-heading")?.status).toBe("fail");
    expect(checks.get("bullets")).toMatchObject({
      status: "fail",
      detail: "No bullet points found",
    });
    expect(checks.get("dates")).toMatchObject({
      status: "fail",
      detail: "No dates found — add years to roles",
    });
    expect(checks.get("format-safety")?.status).toBe("pass");
    // Earned: parseable 10 + word-count warn 4 + format-safety 8 = 22 of 94 -> 23.
    expect(analysis.score).toBe(23);
    expect(analysis.verdict).toBe("Needs work");
  });

  it("warns on a missing standard heading when the keyword appears in body text", () => {
    const analysis = analyzeAtsFormat(
      buildDoc({ experience: "word", skills: "word", education: "word" }),
    );
    const checks = byId(analysis.checks);

    expect(checks.get("experience-heading")).toMatchObject({
      status: "warn",
      detail: "No standard Experience heading found",
    });
    expect(checks.get("skills-heading")).toMatchObject({
      status: "warn",
      detail: "No standard Skills heading found",
    });
    expect(checks.get("education-heading")).toMatchObject({
      status: "warn",
      detail: "No standard Education heading found",
    });
  });

  it("treats a lone heading line as a standard heading", () => {
    const document = createParsedDocument({
      format: "pdf",
      fidelity: "low",
      sections: [
        {
          title: "Roles",
          blocks: [
            { type: "paragraph", text: "Work Experience", path: "x" },
            { type: "list-item", text: "Built services in 2021", path: "x" },
          ],
        },
      ],
      bytes: 128,
      parser: "test",
      parserVersion: "1",
    });

    expect(byId(analyzeAtsFormat(document).checks).get("experience-heading")).toMatchObject({
      status: "pass",
      detail: "Experience heading found",
    });
  });

  it("warns with one or two bullets and fails parseable on an empty document", () => {
    const twoBullets = analyzeAtsFormat(buildDoc({ bulletCount: 2 }));
    expect(byId(twoBullets.checks).get("bullets")).toMatchObject({
      status: "warn",
      detail: "Only 2 bullet points found",
    });

    const empty = createParsedDocument({
      format: "docx",
      fidelity: "high",
      sections: [],
      bytes: 0,
      parser: "test",
      parserVersion: "1",
    });
    expect(byId(analyzeAtsFormat(empty).checks).get("parseable")).toMatchObject({
      status: "fail",
      detail: "No blocks of text recovered",
    });
  });

  it("warns on thin and overlong word counts with the count in the detail", () => {
    const thin = analyzeAtsFormat(buildDoc());
    expect(byId(thin.checks).get("word-count")?.status).toBe("warn");
    expect(byId(thin.checks).get("word-count")?.detail).toMatch(/^Only \d+ words — thin;/);

    const long = analyzeAtsFormat(
      buildDoc({
        filler: "Built reliable services with measurable impact across many teams. ".repeat(150),
      }),
    );
    expect(byId(long.checks).get("word-count")?.status).toBe("warn");
    expect(byId(long.checks).get("word-count")?.detail).toMatch(/^\d+ words — consider trimming$/);
  });

  it("warns on flattened PDF text and passes a clean PDF", () => {
    const flattened = analyzeAtsFormat(
      buildDoc({
        format: "pdf",
        warnings: [{ code: "PDF_TEXT_ONLY", message: "flattened" }],
        filler: FILLER,
      }),
    );
    expect(byId(flattened.checks).get("format-safety")).toMatchObject({
      status: "warn",
      detail: "PDF text was flattened in reading order — columns/tables may confuse parsers",
    });

    const clean = analyzeAtsFormat(buildDoc({ format: "pdf", filler: FILLER }));
    expect(byId(clean.checks).get("format-safety")?.status).toBe("pass");
  });

  it("lands exactly on the 85, 70 and 50 verdict thresholds", () => {
    // 85: everything passes except skills-heading fail (10) and word-count warn (loses 4).
    // Earned 94 - 14 = 80 -> round(100 * 80 / 94) = 85.
    const excellent = analyzeAtsFormat(buildDoc({ skills: "none" }));
    expect(excellent.score).toBe(85);
    expect(excellent.verdict).toBe("Excellent");

    // 70: email fail (12) + experience-heading fail (12) + word-count warn (loses 4).
    // Earned 94 - 28 = 66 -> round(100 * 66 / 94) = 70.
    const good = analyzeAtsFormat(
      buildDoc({ contact: "Jane Doe +1 (415) 555-0132", experience: "none" }),
    );
    expect(good.score).toBe(70);
    expect(good.verdict).toBe("Good");

    // 50: pass parseable 10 + skills 10 + education 8; warn experience 6 + bullets 5
    // + word-count 4 + format-safety 4; fail email/phone/dates. Earned 47 of 94 -> 50.
    const fair = analyzeAtsFormat(
      buildDoc({
        format: "pdf",
        warnings: [{ code: "PDF_TEXT_ONLY", message: "flattened" }],
        contact: "Jane Doe",
        experience: "word",
        bulletCount: 2,
        includeDates: false,
      }),
    );
    expect(fair.score).toBe(50);
    expect(fair.verdict).toBe("Fair");
  });
});

describe("analyzeAts with job-description coverage", () => {
  it("returns null coverage and weight-free checks without requirements", () => {
    const analysis = analyzeAts(buildDoc({ filler: FILLER }));

    expect(analysis.coverage).toBeNull();
    expect(analysis.checks.map((check) => check.id)).not.toContain("coverage");
    expect(analysis.checks[0]).not.toHaveProperty("weight");
    expect(analysis.score).toBe(100);
    expect(analysis.verdict).toBe("Excellent");
  });

  it("appends a warn coverage check with gaps and renormalises the score", () => {
    const document = buildDoc({ filler: FILLER });
    const analysis = analyzeAts(document, {
      must: ["TypeScript", "Kubernetes", "Rust"],
      nice: [],
    });

    expect(analysis.coverage?.gaps).toEqual(["Rust"]);
    expect(analysis.coverage?.coveragePct).toBe(66.7);
    const coverage = byId(analysis.checks).get("coverage");
    expect(coverage).toMatchObject({
      status: "warn",
      detail: "2 of 3 must-have terms evidenced (66.7%). Missing: Rust",
    });
    // Format earned 94 + coverage warn 10 = 104 of 114 -> 91 (vs 100 without a JD).
    expect(analysis.score).toBe(91);
    expect(analysis.verdict).toBe("Excellent");
    expect(analyzeAts(document).score).toBe(100);
  });

  it("passes coverage when every must-have term is evidenced", () => {
    const analysis = analyzeAts(buildDoc({ filler: FILLER }), {
      must: ["TypeScript", "Kubernetes"],
      nice: [],
    });

    expect(byId(analysis.checks).get("coverage")).toMatchObject({
      status: "pass",
      detail: "2 of 2 must-have terms evidenced (100%).",
    });
    expect(analysis.coverage?.gaps).toEqual([]);
    expect(analysis.score).toBe(100);
  });

  it("fails coverage at 0% and caps the missing list at six terms", () => {
    const analysis = analyzeAts(buildDoc(), {
      must: ["Rust", "Go", "Kotlin", "Swift", "Ruby", "Perl", "Scala", "Haskell"],
      nice: [],
    });

    const coverage = byId(analysis.checks).get("coverage");
    expect(coverage?.status).toBe("fail");
    expect(coverage?.detail).toBe(
      "0 of 8 must-have terms evidenced (0%). Missing: Rust, Go, Kotlin, Swift, Ruby, Perl",
    );
    expect(coverage?.detail).not.toContain("Scala");
    expect(analysis.coverage?.gaps).toHaveLength(8);
  });
});
