import type {
  NewRun,
  NewVersion,
  ResumeVersionRecord,
  RunRepository,
  RunStatus,
  TailoringRunRecord,
  VersionRepository,
} from "@/ports/run-repository";

import { getOrm } from "@/adapters/persistence/mongo/db";

/**
 * Mongo implementations of the run and version repositories.
 *
 * Both are user-scoped on read: the only query shape that exists is "this user's document", so a
 * missing ownership filter is a compile error rather than a review miss (R-07).
 */
type RunRow = {
  id: unknown;
  resumeId: unknown;
  userId: unknown;
  status: string;
  jobTitle: string | null;
  company: string | null;
  jobDescription: string;
  model: string;
  promptVersion: string;
  attempts: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  repairPasses: number;
  errorCode: string | null;
  errorMessage: string | null;
  versionId: unknown;
  analysis: string | null;
  idempotencyKey: string | null;
  resultJson: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
};

function toRun(row: RunRow): TailoringRunRecord {
  return {
    id: String(row.id),
    resumeId: String(row.resumeId),
    userId: String(row.userId),
    status: row.status as RunStatus,
    ...(row.jobTitle !== null ? { jobTitle: row.jobTitle } : {}),
    ...(row.company !== null ? { company: row.company } : {}),
    jobDescription: row.jobDescription,
    model: row.model,
    promptVersion: row.promptVersion,
    attempts: Number(row.attempts),
    tokensIn: Number(row.tokensIn),
    tokensOut: Number(row.tokensOut),
    costUsd: Number(row.costUsd),
    repairPasses: Number(row.repairPasses),
    ...(row.errorCode !== null ? { errorCode: row.errorCode } : {}),
    ...(row.errorMessage !== null ? { errorMessage: row.errorMessage } : {}),
    ...(row.versionId !== null && row.versionId !== undefined
      ? { versionId: String(row.versionId) }
      : {}),
    ...(row.analysis !== null && row.analysis !== undefined ? { analysis: row.analysis } : {}),
    ...(row.idempotencyKey !== null && row.idempotencyKey !== undefined
      ? { idempotencyKey: row.idempotencyKey }
      : {}),
    ...(row.resultJson !== null && row.resultJson !== undefined
      ? { resultJson: row.resultJson }
      : {}),
    createdAt: new Date(row.createdAt),
    ...(row.startedAt !== null ? { startedAt: new Date(row.startedAt) } : {}),
    ...(row.finishedAt !== null ? { finishedAt: new Date(row.finishedAt) } : {}),
  };
}

type VersionRow = {
  id: unknown;
  resumeId: unknown;
  userId: unknown;
  runId: unknown;
  label: string;
  format: string;
  fidelity: string;
  blobKey: string;
  sha256: string;
  bytes: number;
  createdAt: Date;
};

function toVersion(row: VersionRow): ResumeVersionRecord {
  return {
    id: String(row.id),
    resumeId: String(row.resumeId),
    userId: String(row.userId),
    ...(row.runId !== null && row.runId !== undefined ? { runId: String(row.runId) } : {}),
    label: row.label,
    format: row.format as ResumeVersionRecord["format"],
    fidelity: row.fidelity as ResumeVersionRecord["fidelity"],
    blobKey: row.blobKey,
    sha256: row.sha256,
    bytes: Number(row.bytes),
    createdAt: new Date(row.createdAt),
  };
}

export class MongoRunRepository implements RunRepository {
  async create(input: NewRun): Promise<TailoringRunRecord> {
    const row = (await getOrm().orm.tailoring_runs.create({
      id: input.id,
      resumeId: input.resumeId,
      userId: input.userId,
      status: input.status,
      jobTitle: input.jobTitle ?? null,
      company: input.company ?? null,
      jobDescription: input.jobDescription,
      model: input.model,
      promptVersion: input.promptVersion,
      attempts: 0,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      repairPasses: 0,
      errorCode: null,
      errorMessage: null,
      versionId: null,
      analysis: input.analysis ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      resultJson: input.resultJson ?? null,
      createdAt: input.createdAt,
      startedAt: null,
      finishedAt: null,
    })) as unknown as RunRow;

    return toRun(row);
  }

  async findForUser(userId: string, id: string): Promise<TailoringRunRecord | undefined> {
    const row = (await getOrm()
      .orm.tailoring_runs.where({ id, userId })
      .first()) as unknown as RunRow | null;
    return row === null ? undefined : toRun(row);
  }

  async listForResume(userId: string, resumeId: string, limit = 20): Promise<TailoringRunRecord[]> {
    const rows = (await getOrm()
      .orm.tailoring_runs.where({ userId, resumeId })
      .orderBy({ createdAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 50))
      .all()) as unknown as RunRow[];

    return rows.map(toRun);
  }

  async findLatestCompletedForResume(
    userId: string,
    resumeId: string,
  ): Promise<TailoringRunRecord | undefined> {
    const row = (await getOrm()
      .orm.tailoring_runs.where({ userId, resumeId, status: "completed" })
      .orderBy({ createdAt: -1 })
      .first()) as unknown as RunRow | null;
    return row === null ? undefined : toRun(row);
  }

  async findByIdempotencyKey(userId: string, key: string): Promise<TailoringRunRecord | undefined> {
    const row = (await getOrm()
      .orm.tailoring_runs.where({ userId, idempotencyKey: key })
      .orderBy({ createdAt: 1 })
      .first()) as unknown as RunRow | null;
    return row === null ? undefined : toRun(row);
  }

  async markRunning(id: string, startedAt: Date): Promise<void> {
    await getOrm()
      .orm.tailoring_runs.where({ id })
      .update({ status: "running", startedAt, attempts: 1 });
  }

  async markCompleted(input: {
    id: string;
    versionId: string;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    repairPasses: number;
    finishedAt: Date;
    analysis?: string;
    resultJson?: string;
  }): Promise<void> {
    await getOrm()
      .orm.tailoring_runs.where({ id: input.id })
      .update({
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

  async markFailed(input: {
    id: string;
    errorCode: string;
    errorMessage: string;
    finishedAt: Date;
  }): Promise<void> {
    await getOrm()
      .orm.tailoring_runs.where({ id: input.id })
      .update({
        status: "failed",
        errorCode: input.errorCode,
        errorMessage: input.errorMessage.slice(0, 500),
        finishedAt: input.finishedAt,
      });
  }

  async deleteForUser(userId: string): Promise<TailoringRunRecord[]> {
    const rows = (await getOrm()
      .orm.tailoring_runs.where({ userId })
      .orderBy({ createdAt: 1 })
      .all()) as unknown as RunRow[];
    if (rows.length === 0) return [];
    await getOrm().orm.tailoring_runs.where({ userId }).delete();
    return rows.map(toRun);
  }
}

export class MongoVersionRepository implements VersionRepository {
  async create(input: NewVersion): Promise<ResumeVersionRecord> {
    const row = (await getOrm().orm.resume_versions.create({
      id: input.id,
      resumeId: input.resumeId,
      userId: input.userId,
      runId: input.runId ?? null,
      label: input.label,
      format: input.format,
      fidelity: input.fidelity,
      blobKey: input.blobKey,
      sha256: input.sha256,
      bytes: input.bytes,
      createdAt: input.createdAt,
    })) as unknown as VersionRow;

    return toVersion(row);
  }

  async findForUser(userId: string, id: string): Promise<ResumeVersionRecord | undefined> {
    const row = (await getOrm()
      .orm.resume_versions.where({ id, userId })
      .first()) as unknown as VersionRow | null;
    return row === null ? undefined : toVersion(row);
  }

  async listForResume(
    userId: string,
    resumeId: string,
    limit = 20,
  ): Promise<ResumeVersionRecord[]> {
    const rows = (await getOrm()
      .orm.resume_versions.where({ userId, resumeId })
      .orderBy({ createdAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 50))
      .all()) as unknown as VersionRow[];

    return rows.map(toVersion);
  }

  async listForUser(userId: string): Promise<ResumeVersionRecord[]> {
    const rows = (await getOrm()
      .orm.resume_versions.where({ userId })
      .orderBy({ createdAt: 1 })
      .all()) as unknown as VersionRow[];
    return rows.map(toVersion);
  }

  async deleteForUser(userId: string): Promise<ResumeVersionRecord[]> {
    const rows = await this.listForUser(userId);
    if (rows.length === 0) return [];
    await getOrm().orm.resume_versions.where({ userId }).delete();
    return rows;
  }
}
