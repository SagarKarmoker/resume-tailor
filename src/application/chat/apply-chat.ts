import {
  runTailoringJob,
  type RunTailoringDeps,
  type RunTailoringInput,
  type RunTailoringOutput,
} from "@/application/tailoring/run-tailoring";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { RunRepository } from "@/ports/run-repository";
import { AppError } from "@/lib/errors";

/**
 * Chat apply-to-version use case (US-64, R-74, O-10).
 *
 * Off by default behind `FEATURE_CHAT_APPLY`: chat stays advise-only until the flag is on.
 * The order is the contract:
 *   1. the flag gates everything — a disabled feature spends no lookups and no model calls;
 *   2. the resume must belong to the user, else NOT_FOUND;
 *   3. a latest completed run must exist to borrow its job description from, else NOT_FOUND;
 *   4. the normal tailoring job runs with the chat instructions as regenerate preferences
 *      (US-52) — the no-fabrication validator still decides what may be written.
 *
 * The route owns auth, rate limiting and usage accounting; it hands in ready-made tailoring
 * deps built by `buildRunDeps` (see `src/app/api/runs/deps.ts`). Usage gating/recording stays
 * in the route, mirroring the runs route.
 */
export interface ApplyChatDeps {
  resumes: Pick<ResumeRepository, "findByUserAndId">;
  runs: Pick<RunRepository, "findLatestCompletedForResume">;
  /** Builds the full tailoring deps lazily, only once the gate and preconditions pass. */
  buildTailoringDeps: () => RunTailoringDeps;
  /** `FEATURE_CHAT_APPLY === "true"` as evaluated by the route from server env. */
  chatApplyEnabled: boolean;
  /** Injectable seam for tests; defaults to the real `runTailoringJob`. */
  runJob?: (deps: RunTailoringDeps, input: RunTailoringInput) => Promise<RunTailoringOutput>;
}

export interface ApplyChatInput {
  userId: string;
  resumeId: string;
  instructions: string;
}

export async function applyChat(
  deps: ApplyChatDeps,
  input: ApplyChatInput,
): Promise<RunTailoringOutput> {
  if (!deps.chatApplyEnabled) {
    throw new AppError("FORBIDDEN", "Chat apply is not enabled");
  }

  const instructions = input.instructions.trim();
  if (instructions.length === 0) {
    throw new AppError("VALIDATION_FAILED", "Send the suggestion to apply");
  }
  if (instructions.length > 2_000) {
    throw new AppError("VALIDATION_FAILED", "The suggestion is too long (2000 characters maximum)");
  }

  const resume = await deps.resumes.findByUserAndId(input.userId, input.resumeId);
  if (resume === undefined || resume.deletedAt !== undefined) {
    throw new AppError("NOT_FOUND", "Resume not found");
  }

  const latestRun = await deps.runs.findLatestCompletedForResume(input.userId, input.resumeId);
  if (latestRun === undefined) {
    throw new AppError("NOT_FOUND", "No tailoring run to apply against yet");
  }

  const runJob = deps.runJob ?? runTailoringJob;
  return runJob(deps.buildTailoringDeps(), {
    userId: input.userId,
    resumeId: resume.id,
    jobDescription: latestRun.jobDescription,
    ...(latestRun.jobTitle !== undefined ? { jobTitle: latestRun.jobTitle } : {}),
    ...(latestRun.company !== undefined ? { company: latestRun.company } : {}),
    instructions,
  });
}
