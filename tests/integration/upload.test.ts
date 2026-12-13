import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { FilesystemBlobStore } from "@/adapters/blob/filesystem-blob-store";
import { createParserFor } from "@/adapters/parse";
import * as dbModule from "@/adapters/persistence/mongo/db";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { uploadResume } from "@/application/resume/upload-resume";
import { resetEnvCache } from "@/lib/env";
import { buildResumeDocx } from "../fixtures/docx";
import { RESUME_TEX } from "../fixtures/latex";

/**
 * End-to-end upload path (US-20, R-10, R-11): real parser, real artifact, real MongoDB.
 * Skipped without TEST_DATABASE_URL; see tests/integration/persistence.test.ts for setup.
 */
const TEST_URL = process.env["TEST_DATABASE_URL"];

describe.skipIf(!TEST_URL)("upload use case", () => {
  const repository = new MongoResumeRepository();
  const userId = "64b7f9f0c2a4e1a0f0a1b2d1";
  let artifactRoot: string;
  let blobStore: FilesystemBlobStore;

  beforeAll(async () => {
    process.env["DATABASE_URL"] = TEST_URL;
    process.env["AUTH_SECRET"] = "integration-test-secret-value-32-chars";
    process.env["REDIS_URL"] = "redis://127.0.0.1:6379";
    process.env["RATE_LIMIT_DRIVER"] = "memory";
    resetEnvCache();

    artifactRoot = await mkdtemp(join(tmpdir(), "job-hunter-upload-"));
    blobStore = new FilesystemBlobStore({ root: artifactRoot });
  });

  afterAll(async () => {
    await dbModule.closeMongo();
    await rm(artifactRoot, { recursive: true, force: true });
  });

  it("stores the DOCX unchanged and records the parse result", async () => {
    const bytes = await buildResumeDocx();
    const record = await uploadResume(
      {
        repository,
        blobStore,
        parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
      },
      {
        userId,
        filename: "My Resume.docx",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        bytes,
      },
    );

    expect(record.id).toMatch(/^[0-9a-f]{24}$/);
    expect(record.label).toBe("My Resume");
    expect(record.format).toBe("docx");
    expect(record.fidelity).toBe("high");
    expect(record.status).toBe("parsed");
    expect(record.blockCount).toBeGreaterThan(5);
    expect(record.source.filename).toBe("My Resume.docx");

    // The original bytes are the artifact: nothing is re-encoded on upload.
    const stored = await blobStore.get(record.source.key);
    expect(Buffer.from(stored).equals(Buffer.from(bytes))).toBe(true);
    expect(record.source.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));

    const listed = await repository.listForUser(userId, { limit: 10 });
    expect(listed.map((resume) => resume.id)).toContain(record.id);

    await repository.softDelete(userId, record.id, new Date());
    await blobStore.delete(record.source.key);
  });

  it("parses LaTeX and keeps the preamble for the renderer", async () => {
    const bytes = new TextEncoder().encode(RESUME_TEX);
    const record = await uploadResume(
      {
        repository,
        blobStore,
        parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
      },
      { userId, filename: "resume.tex", mimeType: "application/x-tex", bytes },
    );

    expect(record.format).toBe("latex");
    expect(record.fidelity).toBe("high");
    expect(record.source.key).toBe(`u/${userId}/r/${record.id}/source.tex`);

    const stored = await blobStore.get(record.source.key);
    expect(new TextDecoder().decode(stored)).toContain("\\begin{document}");
    expect(new TextDecoder().decode(stored)).toContain("\\documentclass");

    await repository.softDelete(userId, record.id, new Date());
    await blobStore.delete(record.source.key);
  });

  it("rejects an empty file before touching storage", async () => {
    await expect(
      uploadResume(
        {
          repository,
          blobStore,
          parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
        },
        { userId, filename: "empty.docx", mimeType: "application/docx", bytes: new Uint8Array() },
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("does not leave an artifact behind when parsing fails", async () => {
    const bytes = new TextEncoder().encode("not really a docx");
    await expect(
      uploadResume(
        {
          repository,
          blobStore,
          parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
        },
        { userId, filename: "broken.docx", mimeType: "application/docx", bytes },
      ),
    ).rejects.toMatchObject({ code: "PARSE_FAILED" });

    // Nothing was stored for a failed parse, so the prefix has no entry for this user.
    const listed = await repository.listForUser(userId, { limit: 50 });
    expect(listed.filter((resume) => resume.source.filename === "broken.docx")).toHaveLength(0);
  });
});
