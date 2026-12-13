import type { ParsedDocument } from "@/domain/document/types";
import { emitProgress, type ProgressSink } from "@/domain/tailoring/progress";
import type { TailoringResult } from "@/pipelines/tailoring/graph";
import type { BlobStore } from "@/ports/blob-store";
import type { DocumentRenderer } from "@/ports/document-renderer";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { RunLockRepository } from "@/ports/run-lock-repository";
import type {
  ResumeVersionRecord,
  RunRepository,
  TailoringRunRecord,
  VersionRepository,
} from "@/ports/run-repository";
import { renderValidated } from "@/application/render/render-validated";
import { extensionFor } from "@/domain/resume/upload-rules";
import { AppError, isAppError } from "@/lib/errors";
import { newObjectIdHex } from "@/lib/ids";

/**
 * Tailoring run orchestration (R-40–R-46, R-84).
 *
 * The order is the contract:
 *   1. the resume must exist and belong to the user;
 *   2. a run lock is taken before any model call, so a second request fails fast;
 *   3. the run record is written before the model is called, so a crash leaves evidence;
 *   4. the output is rendered and re-parsed before it is stored;
 *   5. only then is the version recorded and the resume pointed at it.
 *
 * The lock is released in `finally`, so a failed run never blocks the resume.
 */
export interface RunTailoringDeps {
  resumes: ResumeRepository;
  runs: RunRepository;
  versions: VersionRepository;
  locks: RunLockRepository;
  blobStore: BlobStore;
  parse: (input: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  }) => Promise<ParsedDocument>;
  rendererFor: (format: ParsedDocument["format"]) => DocumentRenderer;
  tailor: (input: {
    document: ParsedDocument;
    jobDescription: string;
    instructions?: string;
  }) => Promise<TailoringResult>;
  model: string;
  promptVersion: string;
  lockTtlSeconds?: number;
  now?: () => Date;
  /** Stage listener; the HTTP route turns these into `progress` events on the stream. */
  onProgress?: ProgressSink;
}

export interface RunTailoringInput {
  userId: string;
  resumeId: string;
  jobDescription: string;
  jobTitle?: string;
  company?: string;
  /** Optional regenerate preferences (US-52, R-62); prompt context only, never facts. */
  instructions?: string;
}

export interface RunTailoringOutput {
  run: TailoringRunRecord;
  version: ResumeVersionRecord;
  fidelity: { valid: boolean; score: number };
  repairs: number;
  /** Accepted changes, for the review screen (R-43). */
  changes: { blockId: string; text: string; rationale: string }[];
}

export async function runTailoringJob(
  deps: RunTailoringDeps,
  input: RunTailoringInput,
): Promise<RunTailoringOutput> {
  const now = deps.now ?? (() => new Date());
  const resume = await deps.resumes.findByUserAndId(input.userId, input.resumeId);
  if (resume === undefined || resume.deletedAt !== undefined) {
    throw new AppError("NOT_FOUND", "Resume not found");
  }

  const runId = newObjectIdHex();
  const locked = await deps.locks.acquire({
    resumeId: resume.id,
    runId,
    ttlSeconds: deps.lockTtlSeconds ?? 600,
  });
  if (!locked) {
    throw new AppError("RUN_CONFLICT", "A tailoring run is already in progress for this resume");
  }

  let runCreated = false;

  try {
    emitProgress(deps.onProgress, {
      node: "load_source",
      message: "Reading the stored original",
      pct: 8,
    });
    const sourceBytes = await deps.blobStore.get(resume.source.key);

    emitProgress(deps.onProgress, {
      node: "parse",
      message: "Re-parsing the original file",
      pct: 15,
    });
    const document = await deps.parse({
      filename: resume.source.filename,
      mimeType: resume.source.mimeType,
      bytes: sourceBytes,
    });

    await deps.runs.create({
      id: runId,
      resumeId: resume.id,
      userId: input.userId,
      status: "queued",
      ...(input.jobTitle ? { jobTitle: input.jobTitle } : {}),
      ...(input.company ? { company: input.company } : {}),
      jobDescription: input.jobDescription,
      model: deps.model,
      promptVersion: deps.promptVersion,
      createdAt: now(),
    });
    runCreated = true;
    await deps.runs.markRunning(runId, now());

    const instructions = input.instructions?.trim();
    const tailored = await deps.tailor({
      document,
      jobDescription: input.jobDescription,
      ...(instructions !== undefined && instructions.length > 0 ? { instructions } : {}),
    });

    const rewrites = Object.fromEntries(
      tailored.plan.rewrites.map((change) => [change.blockId, change.text]),
    );
    const renderer = deps.rendererFor(document.format);

    emitProgress(deps.onProgress, {
      node: "render",
      message: "Writing the tailored file in place",
      pct: 82,
    });
    const rendered = await renderValidated(
      {
        renderer,
        reparse: async (bytes) =>
          deps.parse({ filename: resume.source.filename, mimeType: resume.source.mimeType, bytes }),
      },
      { document, sourceBytes, rewrites },
    );

    emitProgress(deps.onProgress, {
      node: "round_trip",
      message: "Comparing the output with the original",
      pct: 90,
    });

    const versionId = newObjectIdHex();
    const blobKey = `u/${input.userId}/v/${versionId}/output.${extensionFor(document.format)}`;

    emitProgress(deps.onProgress, {
      node: "store",
      message: "Storing the verified version",
      pct: 96,
    });
    const blob = await deps.blobStore.put(blobKey, rendered.result.bytes, {
      contentType: resume.source.mimeType,
    });

    try {
      const version = await deps.versions.create({
        id: versionId,
        resumeId: resume.id,
        userId: input.userId,
        runId,
        label: input.jobTitle?.trim() || "Tailored version",
        format: document.format,
        fidelity: document.fidelity,
        blobKey: blob.key,
        sha256: blob.sha256,
        bytes: blob.bytes,
        createdAt: now(),
      });

      await deps.runs.markCompleted({
        id: runId,
        versionId,
        tokensIn: tailored.usage.promptTokens,
        tokensOut: tailored.usage.completionTokens,
        costUsd: 0,
        repairPasses: tailored.repairPasses,
        finishedAt: now(),
      });

      await deps.resumes.updateStatus(input.userId, resume.id, "ready", {
        currentVersionId: versionId,
      });

      const run = await deps.runs.findForUser(input.userId, runId);
      if (run === undefined) {
        throw new AppError("INTERNAL", "The run disappeared after completion");
      }

      return {
        run,
        version,
        fidelity: { valid: rendered.fidelity.valid, score: rendered.fidelity.score },
        repairs: tailored.repairPasses,
        changes: tailored.plan.rewrites,
      };
    } catch (error) {
      await deps.blobStore.delete(blob.key).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if (runCreated) {
      const code = isAppError(error) ? error.code : "INTERNAL";
      const message = isAppError(error) ? error.message : "Unexpected failure";
      await deps.runs
        .markFailed({ id: runId, errorCode: code, errorMessage: message, finishedAt: now() })
        .catch(() => undefined);
    }
    throw error;
  } finally {
    await deps.locks.release(resume.id).catch(() => undefined);
  }
}
