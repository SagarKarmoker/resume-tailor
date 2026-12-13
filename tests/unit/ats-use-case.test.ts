import { describe, expect, it, vi } from "vitest";

import { runAtsCheck, type RunAtsCheckDeps } from "@/application/ats/run-ats-check";
import { createParsedDocument } from "@/domain/document/compose";
import type { ResumeRecord } from "@/domain/resume/types";
import { isAppError } from "@/lib/errors";
import type { BlobStore } from "@/ports/blob-store";
import type { ResumeRepository } from "@/ports/resume-repository";

/**
 * ATS check use case: ownership gate before any read, deterministic-only path
 * without a job description, and the extractor called exactly once with one.
 */
const USER_ID = "64b7f9f0c2a4e1a0f0a1b2e1";
const RESUME_ID = "64b7f9f0c2a4e1a0f0a1b2e2";
const JD =
  "We are hiring a TypeScript engineer with Kubernetes and Rust experience to join our platform team.";

function resumeRecord(): ResumeRecord {
  return {
    id: RESUME_ID,
    userId: USER_ID,
    label: "Jane Doe resume",
    format: "docx",
    fidelity: "high",
    status: "ready",
    source: {
      key: `u/${USER_ID}/r/${RESUME_ID}/source.docx`,
      sha256: "0".repeat(64),
      bytes: 100,
      filename: "resume.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    },
    sectionCount: 2,
    blockCount: 3,
    createdAt: new Date("2026-12-13T10:00:00.000Z"),
    updatedAt: new Date("2026-12-13T10:00:00.000Z"),
  };
}

function documentFixture() {
  return createParsedDocument({
    format: "docx",
    fidelity: "high",
    sections: [
      {
        title: "Contact",
        blocks: [
          {
            type: "paragraph",
            text: "Jane Doe jane.doe@example.com +1 (415) 555-0132",
            path: "x",
          },
        ],
      },
      {
        title: "Skills",
        blocks: [{ type: "paragraph", text: "TypeScript and Kubernetes", path: "x" }],
      },
    ],
    bytes: 100,
    parser: "test",
    parserVersion: "1",
  });
}

function makeDeps(options: { resume?: ResumeRecord | undefined } = {}) {
  const resume = Object.hasOwn(options, "resume") ? options.resume : resumeRecord();
  const storedBytes = new Uint8Array([1, 2, 3]);

  const resumes: ResumeRepository = {
    create: async () => {
      throw new Error("not used");
    },
    findByUserAndId: async (userId, id) =>
      resume !== undefined && resume.userId === userId && resume.id === id ? resume : undefined,
    listForUser: async () => [],
    updateStatus: async () => undefined,
    softDelete: async () => undefined,
    listForUserIncludingDeleted: async () => [],
    softDeleteForUser: async () => [],
    listSoftDeletedOlderThan: async () => [],
    deleteForUser: async () => [],
  };

  const blobGet = vi.fn(async (_key: string) => storedBytes);
  const blobStore: BlobStore = {
    put: async () => {
      throw new Error("not used");
    },
    get: blobGet,
    delete: async () => undefined,
    exists: async () => true,
    health: async () => ({ ok: true }),
  };

  const parseInputs: { filename: string; mimeType: string; bytes: Uint8Array }[] = [];
  const parse: RunAtsCheckDeps["parse"] = async (input) => {
    parseInputs.push(input);
    return documentFixture();
  };

  const extractRequirements = vi.fn(async (_jd: string) => ({
    must: ["TypeScript", "Rust"],
    nice: [] as string[],
  }));

  const deps: RunAtsCheckDeps = {
    resumes,
    blobStore,
    parse,
    extractRequirements,
  };

  return { deps, blobGet, parseInputs, extractRequirements, storedBytes };
}

describe("runAtsCheck", () => {
  it("rejects with NOT_FOUND for a resume the caller does not own, reading nothing", async () => {
    const { deps, blobGet, parseInputs, extractRequirements } = makeDeps();

    const error = await runAtsCheck(deps, {
      userId: USER_ID,
      resumeId: "64b7f9f0c2a4e1a0f0a1b2e9",
      jobDescription: JD,
    }).catch((caught: unknown) => caught);

    expect(isAppError(error)).toBe(true);
    expect(isAppError(error) && error.code).toBe("NOT_FOUND");
    expect(blobGet).not.toHaveBeenCalled();
    expect(parseInputs).toEqual([]);
    expect(extractRequirements).not.toHaveBeenCalled();
  });

  it("runs format checks only without a job description and never calls the extractor", async () => {
    const { deps, blobGet, parseInputs, extractRequirements, storedBytes } = makeDeps();
    const resume = resumeRecord();

    const report = await runAtsCheck(deps, { userId: USER_ID, resumeId: RESUME_ID });

    expect(report.resume).toEqual({ id: RESUME_ID, label: resume.label, format: "docx" });
    expect(report.jobDescriptionProvided).toBe(false);
    expect(report.coverage).toBeNull();
    expect(report.checks.map((check) => check.id)).not.toContain("coverage");
    expect(report.score).toBeGreaterThanOrEqual(0);
    expect(report.score).toBeLessThanOrEqual(100);
    expect(extractRequirements).not.toHaveBeenCalled();
    expect(blobGet).toHaveBeenCalledWith(resume.source.key);
    expect(parseInputs).toHaveLength(1);
    expect(parseInputs[0]?.filename).toBe(resume.source.filename);
    expect(parseInputs[0]?.mimeType).toBe(resume.source.mimeType);
    // The stored bytes are copied before parsing, never handed over by reference.
    expect(parseInputs[0]?.bytes).toEqual(storedBytes);
    expect(parseInputs[0]?.bytes).not.toBe(storedBytes);
  });

  it("extracts requirements and reports coverage when a job description is supplied", async () => {
    const { deps, extractRequirements } = makeDeps();

    const report = await runAtsCheck(deps, {
      userId: USER_ID,
      resumeId: RESUME_ID,
      jobDescription: `  ${JD}  `,
    });

    expect(extractRequirements).toHaveBeenCalledTimes(1);
    expect(extractRequirements).toHaveBeenCalledWith(JD);
    expect(report.jobDescriptionProvided).toBe(true);
    expect(report.coverage).not.toBeNull();
    expect(report.coverage?.coveragePct).toBe(50);
    expect(report.coverage?.gaps).toEqual(["Rust"]);
    expect(report.checks.at(-1)).toMatchObject({ id: "coverage", status: "warn" });
  });

  it("fails with INTERNAL when a job description arrives but no extractor is wired", async () => {
    const { deps } = makeDeps();
    const withoutExtractor: RunAtsCheckDeps = { ...deps, extractRequirements: undefined };

    const error = await runAtsCheck(withoutExtractor, {
      userId: USER_ID,
      resumeId: RESUME_ID,
      jobDescription: JD,
    }).catch((caught: unknown) => caught);

    expect(isAppError(error)).toBe(true);
    expect(isAppError(error) && error.code).toBe("INTERNAL");
  });
});
