import { describe, expect, it, vi } from "vitest";

import { applyChat, type ApplyChatDeps } from "@/application/chat/apply-chat";
import type { RunTailoringDeps } from "@/application/tailoring/run-tailoring";
import type { ResumeRecord } from "@/domain/resume/types";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { TailoringRunRecord } from "@/ports/run-repository";

/**
 * US-64 / R-74 chat apply gating at the use-case seam: the FEATURE_CHAT_APPLY flag gates
 * everything, the resume must be owned, and a completed run must exist to borrow its job
 * description. The tailoring job itself is faked via the `runJob` seam.
 */
const USER_ID = "64b7f9f0c2a4e1a0f0a1b2e1";
const RESUME_ID = "64b7f9f0c2a4e1a0f0a1b2e2";
const RUN_ID = "64b7f9f0c2a4e1a0f0a1b2e3";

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

function completedRun(): TailoringRunRecord {
  return {
    id: RUN_ID,
    resumeId: RESUME_ID,
    userId: USER_ID,
    status: "completed",
    jobDescription: "Hiring a TypeScript developer with Kubernetes.",
    jobTitle: "Senior TypeScript Developer",
    company: "Example Corp",
    model: "test-model",
    promptVersion: "test",
    attempts: 1,
    tokensIn: 10,
    tokensOut: 10,
    costUsd: 0,
    repairPasses: 0,
    createdAt: new Date("2026-12-13T10:00:00.000Z"),
  };
}

const FAKE_TAILORING_DEPS = { marker: "tailoring-deps" } as unknown as RunTailoringDeps;

function makeDeps(
  options: {
    enabled?: boolean;
    resume?: ResumeRecord | undefined;
    latestRun?: TailoringRunRecord | undefined;
  } = {},
): {
  deps: ApplyChatDeps;
  buildTailoringDeps: ReturnType<typeof vi.fn<() => RunTailoringDeps>>;
  runJob: ApplyChatDeps["runJob"];
  runJobCalls: { input: unknown }[];
} {
  const resume = Object.hasOwn(options, "resume") ? options.resume : resumeRecord();
  const latestRun = Object.hasOwn(options, "latestRun") ? options.latestRun : completedRun();
  const runJobCalls: { input: unknown }[] = [];

  const resumes: Pick<ResumeRepository, "findByUserAndId"> = {
    findByUserAndId: async (userId, id) =>
      resume !== undefined && resume.userId === userId && resume.id === id ? resume : undefined,
  };

  const buildTailoringDeps = vi.fn(() => FAKE_TAILORING_DEPS);
  const runJob: ApplyChatDeps["runJob"] = async (_deps, input) => {
    runJobCalls.push({ input });
    return {
      run: completedRun(),
      version: {
        id: "64b7f9f0c2a4e1a0f0a1b2e4",
        resumeId: RESUME_ID,
        userId: USER_ID,
        runId: RUN_ID,
        label: "Tailored version",
        format: "docx",
        fidelity: "high",
        blobKey: `u/${USER_ID}/v/x/output.docx`,
        sha256: "0".repeat(64),
        bytes: 100,
        createdAt: new Date("2026-12-13T10:00:00.000Z"),
      },
      fidelity: { valid: true, score: 1 },
      repairs: 0,
      changes: [],
      analysis: {
        requirements: { must: [], nice: [] },
        coverage: [],
        coveredCount: 0,
        totalCount: 0,
        coveragePct: 0,
        gaps: [],
      },
    };
  };

  return {
    buildTailoringDeps,
    runJob,
    runJobCalls,
    deps: {
      resumes,
      runs: { findLatestCompletedForResume: async () => latestRun },
      buildTailoringDeps,
      chatApplyEnabled: options.enabled ?? true,
      runJob,
    },
  };
}

describe("applyChat gating (US-64)", () => {
  it("rejects with FORBIDDEN when the feature flag is off, spending nothing", async () => {
    const { deps, buildTailoringDeps, runJobCalls } = makeDeps({ enabled: false });

    await expect(
      applyChat(deps, { userId: USER_ID, resumeId: RESUME_ID, instructions: "Lead with impact" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", message: "Chat apply is not enabled" });

    expect(buildTailoringDeps).not.toHaveBeenCalled();
    expect(runJobCalls).toEqual([]);
  });

  it("rejects with NOT_FOUND when there is no completed run to apply against", async () => {
    const { deps, buildTailoringDeps, runJobCalls } = makeDeps({ latestRun: undefined });

    await expect(
      applyChat(deps, { userId: USER_ID, resumeId: RESUME_ID, instructions: "Lead with impact" }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "No tailoring run to apply against yet",
    });

    expect(buildTailoringDeps).not.toHaveBeenCalled();
    expect(runJobCalls).toEqual([]);
  });

  it("rejects with NOT_FOUND for a resume the user does not own", async () => {
    const { deps, runJobCalls } = makeDeps({ resume: undefined });

    await expect(
      applyChat(deps, { userId: USER_ID, resumeId: RESUME_ID, instructions: "Lead with impact" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", message: "Resume not found" });

    expect(runJobCalls).toEqual([]);
  });

  it("runs the tailoring job with the latest run's job description and trimmed instructions", async () => {
    const { deps, buildTailoringDeps, runJobCalls } = makeDeps();

    const result = await applyChat(deps, {
      userId: USER_ID,
      resumeId: RESUME_ID,
      instructions: "  Lead with the latency win  ",
    });

    expect(buildTailoringDeps).toHaveBeenCalledTimes(1);
    expect(runJobCalls).toEqual([
      {
        input: {
          userId: USER_ID,
          resumeId: RESUME_ID,
          jobDescription: "Hiring a TypeScript developer with Kubernetes.",
          jobTitle: "Senior TypeScript Developer",
          company: "Example Corp",
          instructions: "Lead with the latency win",
        },
      },
    ]);
    expect(result.run.id).toBe(RUN_ID);
    expect(result.version.resumeId).toBe(RESUME_ID);
  });
});
