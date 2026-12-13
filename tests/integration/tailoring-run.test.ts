import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { FilesystemBlobStore } from "@/adapters/blob/filesystem-blob-store";
import { createParserFor } from "@/adapters/parse";
import { parseLatex } from "@/adapters/parse/latex/parser";
import { createRenderer } from "@/adapters/render";
import { FakeLlmGateway } from "@/adapters/llm/fake";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoRunLockRepository } from "@/adapters/persistence/mongo/run-lock-repository";
import {
  MongoRunRepository,
  MongoVersionRepository,
} from "@/adapters/persistence/mongo/run-repository";
import * as dbModule from "@/adapters/persistence/mongo/db";
import { runTailoringJob } from "@/application/tailoring/run-tailoring";
import { uploadResume } from "@/application/resume/upload-resume";
import { runTailoring } from "@/pipelines/tailoring/graph";
import { AppError } from "@/lib/errors";
import { resetEnvCache } from "@/lib/env";
import { RESUME_TEX } from "../fixtures/latex";
import { buildResumePdf } from "../fixtures/pdf";

/**
 * TC-GEN-06 / TC-VER-01 (R-40, R-46, R-51, R-56, R-84): one real run through the real stack —
 * MongoDB, blob store, LaTeX renderer, round-trip gate — with a scripted model.
 */
const TEST_URL = process.env["TEST_DATABASE_URL"];

describe.skipIf(!TEST_URL)("tailoring run", () => {
  const userId = "64b7f9f0c2a4e1a0f0a1b2e1";
  const resumes = new MongoResumeRepository();
  const runs = new MongoRunRepository();
  const versions = new MongoVersionRepository();
  const locks = new MongoRunLockRepository();

  let artifactRoot: string;
  let blobStore: FilesystemBlobStore;
  let resumeId: string;
  let bulletId: string;

  const document = parseLatex(RESUME_TEX);
  const bullet = document.sections
    .flatMap((section) => section.blocks)
    .find((block) => block.text.includes("Reduced latency"));

  const ANALYSIS = JSON.stringify({ must: ["TypeScript"], nice: [] });

  function deps(gateway: FakeLlmGateway) {
    return {
      resumes,
      runs,
      versions,
      locks,
      blobStore,
      parse: (input: { filename: string; mimeType: string; bytes: Uint8Array }) =>
        createParserFor(input.filename, input.mimeType).parse(input),
      rendererFor: (format: "docx" | "pdf" | "latex") => createRenderer(format),
      tailor: (input: { document: ReturnType<typeof parseLatex>; jobDescription: string }) =>
        runTailoring(
          { gateway, analysisModel: "analysis", rewriteModel: "rewrite" },
          { document: input.document, jobDescription: input.jobDescription },
        ),
      model: "test-model",
      promptVersion: "test-prompt-1",
    };
  }

  function plan(text: string) {
    return JSON.stringify({
      rewrites: [{ blockId: bulletId ?? "s0b1", text, rationale: "Aligns with the target role" }],
    });
  }

  beforeAll(async () => {
    process.env["DATABASE_URL"] = TEST_URL;
    process.env["AUTH_SECRET"] = "integration-test-secret-value-32-chars";
    process.env["REDIS_URL"] = "redis://127.0.0.1:6379";
    process.env["RATE_LIMIT_DRIVER"] = "memory";
    resetEnvCache();

    artifactRoot = await mkdtemp(join(tmpdir(), "job-hunter-run-"));
    blobStore = new FilesystemBlobStore({ root: artifactRoot });

    bulletId = bullet?.id ?? "s0b1";

    const uploaded = await uploadResume(
      {
        repository: resumes,
        blobStore,
        parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
      },
      {
        userId,
        filename: "resume.tex",
        mimeType: "application/x-tex",
        bytes: new TextEncoder().encode(RESUME_TEX),
      },
    );
    resumeId = uploaded.id;
  });

  afterAll(async () => {
    await dbModule.closeMongo();
    await rm(artifactRoot, { recursive: true, force: true });
  });

  it("creates a validated version and points the resume at it", async () => {
    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : plan("Cut latency by 40% across 3 services"),
    );

    const result = await runTailoringJob(deps(gateway), {
      userId,
      resumeId,
      jobDescription: "We need a backend engineer with TypeScript and MongoDB experience.",
      jobTitle: "Backend Engineer",
    });

    expect(result.run.status).toBe("completed");
    expect(result.run.tokensIn + result.run.tokensOut).toBeGreaterThan(0);
    expect(result.fidelity.valid).toBe(true);
    expect(result.changes[0]?.blockId).toBe(bulletId);

    // The artifact keeps the preamble and contains the rewrite.
    const produced = new TextDecoder().decode(await blobStore.get(result.version.blobKey));
    expect(produced).toContain("Cut latency by 40\\% across 3 services");
    expect(produced).toContain("\\documentclass[11pt]{article}");
    expect(produced).toContain("\\end{document}");

    const resume = await resumes.findByUserAndId(userId, resumeId);
    expect(resume?.currentVersionId).toBe(result.version.id);
    expect(resume?.status).toBe("ready");

    // The lock is released, so a new run can start immediately.
    expect(
      await locks.acquire({ resumeId, runId: "64b7f9f0c2a4e1a0f0a1b2e2", ttlSeconds: 30 }),
    ).toBe(true);
    await locks.release(resumeId);
  });

  it("records a failed run and still releases the lock", async () => {
    const gateway = new FakeLlmGateway((request) => {
      if (request.messages[0]?.content.includes("extract hiring requirements")) return ANALYSIS;
      throw new Error("provider exploded");
    });

    await expect(
      runTailoringJob(deps(gateway), {
        userId,
        resumeId,
        jobDescription: "We need a backend engineer with TypeScript and MongoDB experience.",
      }),
    ).rejects.toBeInstanceOf(Error);

    const recent = await runs.listForResume(userId, resumeId, 5);
    expect(recent[0]?.status).toBe("failed");
    expect(
      await locks.acquire({ resumeId, runId: "64b7f9f0c2a4e1a0f0a1b2e3", ttlSeconds: 30 }),
    ).toBe(true);
    await locks.release(resumeId);
  });

  it("refuses a second concurrent run for the same resume", async () => {
    expect(
      await locks.acquire({ resumeId, runId: "64b7f9f0c2a4e1a0f0a1b2e4", ttlSeconds: 60 }),
    ).toBe(true);

    try {
      const gateway = new FakeLlmGateway(() => ANALYSIS);
      await expect(
        runTailoringJob(deps(gateway), {
          userId,
          resumeId,
          jobDescription: "We need a backend engineer with TypeScript and MongoDB experience.",
        }),
      ).rejects.toMatchObject({ code: "RUN_CONFLICT" });
      expect(gateway.calls).toHaveLength(0);
    } finally {
      await locks.release(resumeId);
    }
  });

  it("never lets another user read the version", async () => {
    const recent = await versions.listForResume(userId, resumeId, 1);
    const version = recent[0];
    expect(version).toBeDefined();

    expect(await versions.findForUser("64b7f9f0c2a4e1a0f0a1b2e9", version!.id)).toBeUndefined();
    const runList = await runs.listForResume("64b7f9f0c2a4e1a0f0a1b2e9", resumeId);
    expect(runList).toHaveLength(0);
  });

  it("renders a PDF version end to end (and the source bytes survive parsing)", async () => {
    const uploaded = await uploadResume(
      {
        repository: resumes,
        blobStore,
        parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
      },
      {
        userId,
        filename: "resume.pdf",
        mimeType: "application/pdf",
        bytes: Uint8Array.from(await buildResumePdf()),
      },
    );

    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : '{"rewrites":[]}',
    );
    const result = await runTailoringJob(deps(gateway), {
      userId,
      resumeId: uploaded.id,
      jobDescription: "We need a backend engineer with TypeScript and MongoDB experience.",
    });
    expect(result.version.format).toBe("pdf");
    expect(await blobStore.exists(result.version.blobKey)).toBe(true);
    // Original PDF bytes were stored intact despite pdf.js detaching buffers during parse.
    const original = await blobStore.get(uploaded.source.key);
    expect(new TextDecoder().decode(original.slice(0, 5))).toBe("%PDF-");
  });

  it("fails cleanly when the renderer refuses the format", async () => {
    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : plan("Cut latency by 40% across 3 services"),
    );
    const refusing = {
      ...deps(gateway),
      rendererFor: () => ({
        format: "latex" as const,
        render: async () => {
          throw new AppError("RENDER_FAILED", "stub renderer refusal");
        },
      }),
    };
    await expect(
      runTailoringJob(refusing, {
        userId,
        resumeId,
        jobDescription: "We need a backend engineer with TypeScript and MongoDB experience.",
      }),
    ).rejects.toMatchObject({ code: "RENDER_FAILED" });

    const failed = (await runs.listForResume(userId, resumeId, 1))[0];
    expect(failed?.status).toBe("failed");
    expect(failed?.errorCode).toBe("RENDER_FAILED");
    expect(
      await locks.acquire({
        resumeId,
        runId: "64b7f9f0c2a4e1a0f0a1b2ea",
        ttlSeconds: 30,
      }),
    ).toBe(true);
    await locks.release(resumeId);
  });
});
