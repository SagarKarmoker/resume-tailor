import { describe, expect, it } from "vitest";

import { runTailoringJob, type RunTailoringDeps } from "@/application/tailoring/run-tailoring";
import { createParsedDocument } from "@/domain/document/compose";
import type { ResumeRecord } from "@/domain/resume/types";
import type { BlobStore } from "@/ports/blob-store";
import type { DocumentRenderer } from "@/ports/document-renderer";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { RunLockRepository } from "@/ports/run-lock-repository";
import type {
  NewRun,
  NewVersion,
  ResumeVersionRecord,
  RunRepository,
  TailoringRunRecord,
} from "@/ports/run-repository";
import type { VersionRepository } from "@/ports/run-repository";
import type { TailoringResult } from "@/pipelines/tailoring/graph";

/**
 * TC-RUN-01 (R-45, R-46, R-33): idempotent replay returns the stored output without touching
 * the model or renderer, an over-budget run fails before rendering, and a successful run
 * persists its coverage analysis + serialised output on the completed run record.
 */
const USER_ID = "64b7f9f0c2a4e1a0f0a1b2e1";
const RESUME_ID = "64b7f9f0c2a4e1a0f0a1b2e2";

const document = createParsedDocument({
  format: "docx",
  fidelity: "high",
  sections: [
    {
      title: "Contact",
      blocks: [{ type: "paragraph", text: "jane.doe@example.com", path: "x", ref: "p0" }],
    },
    {
      title: "Experience",
      blocks: [
        { type: "heading", text: "Experience", path: "x", ref: "p1" },
        {
          type: "list-item",
          text: "Built TypeScript services",
          path: "x",
          ref: "p2",
        },
      ],
    },
  ],
  bytes: 512,
  parser: "test",
  parserVersion: "1",
});

const BULLET_ID = document.sections[1]!.blocks[1]!.id;

type MarkCompletedInput = Parameters<RunRepository["markCompleted"]>[0];
type MarkFailedInput = Parameters<RunRepository["markFailed"]>[0];

class FakeRuns implements RunRepository {
  readonly records = new Map<string, TailoringRunRecord>();
  readonly createInputs: NewRun[] = [];
  readonly completedPayloads: MarkCompletedInput[] = [];
  readonly failedPayloads: MarkFailedInput[] = [];

  seed(record: TailoringRunRecord): void {
    this.records.set(record.id, record);
  }

  async create(input: NewRun): Promise<TailoringRunRecord> {
    this.createInputs.push(input);
    const record: TailoringRunRecord = {
      id: input.id,
      resumeId: input.resumeId,
      userId: input.userId,
      status: input.status,
      ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
      ...(input.company !== undefined ? { company: input.company } : {}),
      jobDescription: input.jobDescription,
      model: input.model,
      promptVersion: input.promptVersion,
      attempts: 0,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      repairPasses: 0,
      ...(input.analysis !== undefined ? { analysis: input.analysis } : {}),
      ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
      ...(input.resultJson !== undefined ? { resultJson: input.resultJson } : {}),
      createdAt: input.createdAt,
    };
    this.records.set(record.id, record);
    return record;
  }

  async findForUser(userId: string, id: string): Promise<TailoringRunRecord | undefined> {
    const record = this.records.get(id);
    return record !== undefined && record.userId === userId ? record : undefined;
  }

  async listForResume(): Promise<TailoringRunRecord[]> {
    return [...this.records.values()];
  }

  async findLatestCompletedForResume(): Promise<TailoringRunRecord | undefined> {
    return [...this.records.values()].find((record) => record.status === "completed");
  }

  async findByIdempotencyKey(userId: string, key: string): Promise<TailoringRunRecord | undefined> {
    return [...this.records.values()].find(
      (record) => record.userId === userId && record.idempotencyKey === key,
    );
  }

  async markRunning(id: string, startedAt: Date): Promise<void> {
    const record = this.records.get(id);
    if (record !== undefined) this.records.set(id, { ...record, status: "running", startedAt });
  }

  async markCompleted(input: MarkCompletedInput): Promise<void> {
    this.completedPayloads.push(input);
    const record = this.records.get(input.id);
    if (record !== undefined) {
      this.records.set(input.id, {
        ...record,
        status: "completed",
        versionId: input.versionId,
        tokensIn: input.tokensIn,
        tokensOut: input.tokensOut,
        costUsd: input.costUsd,
        repairPasses: input.repairPasses,
        finishedAt: input.finishedAt,
        ...(input.analysis !== undefined ? { analysis: input.analysis } : {}),
        ...(input.resultJson !== undefined ? { resultJson: input.resultJson } : {}),
      });
    }
  }

  async markFailed(input: MarkFailedInput): Promise<void> {
    this.failedPayloads.push(input);
    const record = this.records.get(input.id);
    if (record !== undefined) {
      this.records.set(input.id, {
        ...record,
        status: "failed",
        errorCode: input.errorCode,
        errorMessage: input.errorMessage,
        finishedAt: input.finishedAt,
      });
    }
  }

  async deleteForUser(): Promise<TailoringRunRecord[]> {
    return [];
  }
}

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

interface Harness {
  deps: RunTailoringDeps;
  runs: FakeRuns;
  counts: { tailor: number; render: number; parse: number; acquire: number };
  versionsCreated: number;
}

function makeHarness(
  options: {
    totalTokens?: number;
    maxTokensPerRun?: number;
    runs?: FakeRuns;
  } = {},
): Harness {
  const runs = options.runs ?? new FakeRuns();
  const counts = { tailor: 0, render: 0, parse: 0, acquire: 0 };
  let versionsCreated = 0;

  const resumes: ResumeRepository = {
    create: () => Promise.reject(new Error("not used")),
    findByUserAndId: async (userId, id) =>
      userId === USER_ID && id === RESUME_ID ? resumeRecord() : undefined,
    listForUser: async () => [resumeRecord()],
    updateStatus: async () => undefined,
    softDelete: () => Promise.reject(new Error("not used")),
    listForUserIncludingDeleted: async () => [resumeRecord()],
    softDeleteForUser: async () => [],
    listSoftDeletedOlderThan: async () => [],
    deleteForUser: async () => [],
  };

  const versions: VersionRepository = {
    create: async (input: NewVersion): Promise<ResumeVersionRecord> => {
      versionsCreated += 1;
      return { ...input };
    },
    findForUser: async () => undefined,
    listForResume: async () => [],
    listForUser: async () => [],
    deleteForUser: async () => [],
  };

  const locks: RunLockRepository = {
    acquire: async () => {
      counts.acquire += 1;
      return true;
    },
    release: async () => undefined,
    purgeExpired: async () => 0,
    deleteForResumes: async () => 0,
  };

  const blobStore: BlobStore = {
    put: async (key, data, options) => ({
      key,
      bytes: data.length,
      sha256: "0".repeat(64),
      contentType: options.contentType,
    }),
    get: async () => new TextEncoder().encode("source-bytes"),
    delete: async () => undefined,
    exists: async () => true,
    health: async () => ({ ok: true }),
  };

  const renderer: DocumentRenderer = {
    format: "docx",
    render: async (request) => {
      counts.render += 1;
      return {
        bytes: new TextEncoder().encode("rendered-bytes"),
        format: "docx",
        appliedBlocks: Object.keys(request.rewrites).length,
        skippedBlocks: 0,
      };
    },
  };

  const totalTokens = options.totalTokens ?? 30;
  const tailor = async (): Promise<TailoringResult> => {
    counts.tailor += 1;
    return {
      plan: {
        rewrites: [
          {
            blockId: BULLET_ID,
            text: "Built TypeScript and Kubernetes services",
            rationale: "The job requires Kubernetes",
          },
        ],
      },
      requirements: { must: ["TypeScript", "Kubernetes", "Rust"], nice: ["Docker"] },
      repairPasses: 0,
      usage: { promptTokens: totalTokens, completionTokens: 0, totalTokens },
      promptVersion: "test-prompt",
    };
  };

  const deps: RunTailoringDeps = {
    resumes,
    runs,
    versions,
    locks,
    blobStore,
    parse: async () => {
      counts.parse += 1;
      return document;
    },
    rendererFor: () => renderer,
    tailor,
    model: "test-model",
    promptVersion: "test-prompt",
    ...(options.maxTokensPerRun !== undefined ? { maxTokensPerRun: options.maxTokensPerRun } : {}),
    now: () => new Date("2026-12-13T10:00:00.000Z"),
  };

  return {
    deps,
    runs,
    counts,
    get versionsCreated() {
      return versionsCreated;
    },
  };
}

const JOB = "We need a TypeScript and Kubernetes engineer with Rust experience.";

describe("run guards", () => {
  it("replays a completed run for the same idempotency key without tailor or render", async () => {
    const storedOutput = {
      run: { id: "64b7f9f0c2a4e1a0f0a1b2e9", status: "completed" },
      version: { id: "64b7f9f0c2a4e1a0f0a1b2e8" },
      fidelity: { valid: true, score: 1 },
      repairs: 0,
      changes: [],
      analysis: {
        requirements: { must: ["TypeScript"], nice: [] },
        coverage: [],
        coveredCount: 1,
        totalCount: 1,
        coveragePct: 100,
        gaps: [],
      },
    };
    const runs = new FakeRuns();
    runs.seed({
      id: "64b7f9f0c2a4e1a0f0a1b2e9",
      resumeId: RESUME_ID,
      userId: USER_ID,
      status: "completed",
      jobDescription: JOB,
      model: "test-model",
      promptVersion: "test-prompt",
      attempts: 1,
      tokensIn: 5,
      tokensOut: 5,
      costUsd: 0,
      repairPasses: 0,
      idempotencyKey: "key-1",
      resultJson: JSON.stringify(storedOutput),
      createdAt: new Date("2026-12-13T10:00:00.000Z"),
    });
    const harness = makeHarness({ runs });

    const result = await runTailoringJob(harness.deps, {
      userId: USER_ID,
      resumeId: RESUME_ID,
      jobDescription: JOB,
      idempotencyKey: "key-1",
    });

    expect(result).toEqual(storedOutput);
    expect(harness.counts).toEqual({ tailor: 0, render: 0, parse: 0, acquire: 0 });
    expect(harness.runs.createInputs).toEqual([]);
  });

  it("conflicts when the idempotency key belongs to a run still in progress", async () => {
    const runs = new FakeRuns();
    runs.seed({
      id: "64b7f9f0c2a4e1a0f0a1b2e9",
      resumeId: RESUME_ID,
      userId: USER_ID,
      status: "running",
      jobDescription: JOB,
      model: "test-model",
      promptVersion: "test-prompt",
      attempts: 1,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      repairPasses: 0,
      idempotencyKey: "key-2",
      createdAt: new Date("2026-12-13T10:00:00.000Z"),
    });
    const harness = makeHarness({ runs });

    await expect(
      runTailoringJob(harness.deps, {
        userId: USER_ID,
        resumeId: RESUME_ID,
        jobDescription: JOB,
        idempotencyKey: "key-2",
      }),
    ).rejects.toMatchObject({ code: "RUN_CONFLICT" });
    expect(harness.counts.tailor).toBe(0);
  });

  it("runs fresh when the idempotency key belongs to a failed run", async () => {
    const runs = new FakeRuns();
    runs.seed({
      id: "64b7f9f0c2a4e1a0f0a1b2e9",
      resumeId: RESUME_ID,
      userId: USER_ID,
      status: "failed",
      jobDescription: JOB,
      model: "test-model",
      promptVersion: "test-prompt",
      attempts: 1,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      repairPasses: 0,
      errorCode: "MODEL_UNAVAILABLE",
      idempotencyKey: "key-3",
      createdAt: new Date("2026-12-13T10:00:00.000Z"),
    });
    const harness = makeHarness({ runs });

    const result = await runTailoringJob(harness.deps, {
      userId: USER_ID,
      resumeId: RESUME_ID,
      jobDescription: JOB,
      idempotencyKey: "key-3",
    });

    expect(result.run.status).toBe("completed");
    expect(harness.counts.tailor).toBe(1);
    expect(harness.runs.createInputs[0]?.idempotencyKey).toBe("key-3");
  });

  it("fails an over-budget run with LIMIT_EXCEEDED before rendering and marks it failed", async () => {
    const harness = makeHarness({ totalTokens: 100, maxTokensPerRun: 10 });

    await expect(
      runTailoringJob(harness.deps, {
        userId: USER_ID,
        resumeId: RESUME_ID,
        jobDescription: JOB,
      }),
    ).rejects.toMatchObject({
      code: "LIMIT_EXCEEDED",
      message: "token budget for one run exceeded",
    });

    expect(harness.counts.tailor).toBe(1);
    expect(harness.counts.render).toBe(0);
    expect(harness.versionsCreated).toBe(0);
    expect(harness.runs.failedPayloads).toHaveLength(1);
    expect(harness.runs.failedPayloads[0]).toMatchObject({ errorCode: "LIMIT_EXCEEDED" });
    expect(harness.runs.completedPayloads).toEqual([]);
  });

  it("persists coverage analysis and serialised output on completion, and returns analysis", async () => {
    const harness = makeHarness({ totalTokens: 30, maxTokensPerRun: 1_000 });

    const result = await runTailoringJob(harness.deps, {
      userId: USER_ID,
      resumeId: RESUME_ID,
      jobDescription: JOB,
      idempotencyKey: "key-4",
    });

    // Kubernetes is covered only via the accepted rewrite; Rust (must) and Docker (nice) are
    // uncovered, and only the must-have is a gap.
    expect(result.analysis.coverage).toContainEqual({
      term: "Kubernetes",
      tier: "must",
      covered: true,
      blockIds: [BULLET_ID],
    });
    expect(result.analysis.gaps).toEqual(["Rust"]);
    expect(result.analysis.coveredCount).toBe(2);
    expect(result.analysis.totalCount).toBe(4);
    expect(result.analysis.coveragePct).toBe(50);

    expect(harness.runs.createInputs[0]?.idempotencyKey).toBe("key-4");
    expect(harness.runs.completedPayloads).toHaveLength(1);
    const payload = harness.runs.completedPayloads[0]!;
    expect(payload.analysis).toBeDefined();
    expect(JSON.parse(payload.analysis!)).toEqual(result.analysis);

    expect(payload.resultJson).toBeDefined();
    const stored = JSON.parse(payload.resultJson!) as typeof result;
    expect(stored.analysis).toEqual(result.analysis);
    expect(stored.run.status).toBe("completed");
    expect(stored.version.id).toBe(result.version.id);
    expect(stored.changes).toEqual(result.changes);
  });
});
