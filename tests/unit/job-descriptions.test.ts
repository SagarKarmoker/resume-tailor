import { describe, expect, it } from "vitest";

import {
  decodeTextUpload,
  filenameTitle,
  isTextUpload,
} from "@/app/api/job-descriptions/upload-text";
import {
  createJobDescription,
  createJobDescriptionFromText,
  listJobDescriptions,
  validateJobDescriptionText,
} from "@/application/job-descriptions/manage-job-descriptions";
import type {
  JobDescriptionRecord,
  JobDescriptionRepository,
  NewJobDescription,
} from "@/ports/job-description-repository";
import { AppError, isAppError } from "@/lib/errors";

/**
 * JD library use cases: validation mirrors the runs BodySchema (text 40..20000 after trim,
 * title/company max 120). The multipart upload path lives in the route; its text-decode and
 * filename-title helpers are tested here directly.
 */
const USER_ID = "64b7f9f0c2a4e1a0f0a1b2e1";
const T0 = new Date("2026-12-13T10:00:00.000Z");
const VALID_TEXT = "Senior engineer role building reliable services at scale for customers.";

class FakeJobDescriptionRepository implements JobDescriptionRepository {
  readonly rows = new Map<string, JobDescriptionRecord>();

  async create(rec: NewJobDescription): Promise<JobDescriptionRecord> {
    const record: JobDescriptionRecord = { ...rec };
    this.rows.set(record.id, record);
    return { ...record };
  }
  async listForUser(userId: string, limit = 50): Promise<JobDescriptionRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }
  async findForUser(userId: string, id: string): Promise<JobDescriptionRecord | undefined> {
    const row = this.rows.get(id);
    return row?.userId === userId ? { ...row } : undefined;
  }
  async deleteForUser(userId: string): Promise<JobDescriptionRecord[]> {
    const deleted = [...this.rows.values()].filter((row) => row.userId === userId);
    for (const row of deleted) this.rows.delete(row.id);
    return deleted.map((row) => ({ ...row }));
  }
}

function deps(repo = new FakeJobDescriptionRepository()) {
  return { repo, now: () => T0 };
}

describe("createJobDescription", () => {
  it("trims text/title/company, defaults source to paste, and stores the record", async () => {
    const repo = new FakeJobDescriptionRepository();
    const created = await createJobDescription(deps(repo), {
      userId: USER_ID,
      title: "  Senior Engineer  ",
      company: "  Acme  ",
      text: `  ${VALID_TEXT}  `,
    });

    expect(created.id).toMatch(/^[0-9a-f]{24}$/);
    expect(created.title).toBe("Senior Engineer");
    expect(created.company).toBe("Acme");
    expect(created.text).toBe(VALID_TEXT);
    expect(created.source).toBe("paste");
    expect(created.createdAt).toEqual(T0);
    expect(created.updatedAt).toEqual(T0);
    expect(repo.rows.get(created.id)).toEqual(created);
  });

  it("treats empty-after-trim title/company as absent", async () => {
    const created = await createJobDescription(deps(), {
      userId: USER_ID,
      title: "   ",
      company: "",
      text: VALID_TEXT,
    });
    expect(created.title).toBeUndefined();
    expect(created.company).toBeUndefined();
  });

  it("rejects text shorter than 40 characters after trimming", async () => {
    await expect(
      createJobDescription(deps(), { userId: USER_ID, text: "  too short  " }),
    ).rejects.toSatisfy(
      (error: unknown) => isAppError(error) && error.code === "VALIDATION_FAILED",
    );
  });

  it("rejects text longer than 20000 characters", async () => {
    await expect(
      createJobDescription(deps(), { userId: USER_ID, text: "x".repeat(20_001) }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("accepts exactly 40 and exactly 20000 characters", async () => {
    expect(validateJobDescriptionText("x".repeat(40))).toHaveLength(40);
    expect(validateJobDescriptionText("y".repeat(20_000))).toHaveLength(20_000);
    expect(() => validateJobDescriptionText("x".repeat(39))).toThrow(AppError);
  });

  it("rejects title/company longer than 120 characters", async () => {
    await expect(
      createJobDescription(deps(), { userId: USER_ID, title: "t".repeat(121), text: VALID_TEXT }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(
      createJobDescription(deps(), { userId: USER_ID, company: "c".repeat(121), text: VALID_TEXT }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("createJobDescriptionFromText uses the same path with an explicit upload source", async () => {
    const created = await createJobDescriptionFromText(deps(), {
      userId: USER_ID,
      title: "role",
      source: "upload",
      text: VALID_TEXT,
    });
    expect(created.source).toBe("upload");
    expect(created.title).toBe("role");
  });
});

describe("listJobDescriptions", () => {
  it("returns only the caller's descriptions, newest first", async () => {
    const repo = new FakeJobDescriptionRepository();
    const older = await createJobDescription(deps(repo), { userId: USER_ID, text: VALID_TEXT });
    const later = new Date(T0.getTime() + 1000);
    const newer = await createJobDescription(
      { repo, now: () => later },
      { userId: USER_ID, text: VALID_TEXT },
    );
    await createJobDescription(deps(repo), {
      userId: "64b7f9f0c2a4e1a0f0a1b2e9",
      text: VALID_TEXT,
    });

    const listed = await listJobDescriptions({ repo }, USER_ID);
    expect(listed.map((row) => row.id)).toEqual([newer.id, older.id]);
  });
});

describe("upload text helpers", () => {
  it("detects .txt/.md uploads case-insensitively", () => {
    expect(isTextUpload("jd.txt")).toBe(true);
    expect(isTextUpload("JD.MD")).toBe(true);
    expect(isTextUpload("jd.pdf")).toBe(false);
    expect(isTextUpload("jd.docx")).toBe(false);
  });

  it("decodes utf-8 bytes to text", () => {
    const bytes = new TextEncoder().encode("héllo job description text for the role");
    expect(decodeTextUpload(bytes)).toBe("héllo job description text for the role");
  });

  it("derives a title from the filename without extension", () => {
    expect(filenameTitle("senior-engineer.pdf")).toBe("senior-engineer");
    expect(filenameTitle("path/to/role.md")).toBe("role");
    expect(filenameTitle("no-extension")).toBe("no-extension");
  });
});
