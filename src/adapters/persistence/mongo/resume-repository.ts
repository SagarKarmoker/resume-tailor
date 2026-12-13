import type { NewResume, ResumeRecord, ResumeStatus } from "@/domain/resume/types";
import type { ResumeRepository } from "@/ports/resume-repository";

import { getMongoClient, getOrm, mongoBundle } from "@/adapters/persistence/mongo/db";

/**
 * Prisma 8 ORM implementation of the resume repository (R-15, R-17).
 *
 * `ObjectId` stays inside this file: rows are mapped to plain records with hex-string ids so
 * services and tests never handle driver types.
 */
type ResumeRow = Awaited<ReturnType<ReturnType<typeof getOrm>["orm"]["resumes"]["create"]>>;

function toRecord(row: ResumeRow): ResumeRecord {
  return {
    id: String(row.id),
    userId: String(row.userId),
    label: row.label,
    format: row.format as ResumeRecord["format"],
    fidelity: row.fidelity as ResumeRecord["fidelity"],
    status: row.status as ResumeStatus,
    source: {
      key: row.sourceKey,
      sha256: row.sourceSha256,
      bytes: Number(row.sourceBytes),
      filename: row.sourceFilename,
      mimeType: row.sourceMimeType,
    },
    sectionCount: Number(row.sectionCount),
    blockCount: Number(row.blockCount),
    ...(row.currentVersionId !== null && row.currentVersionId !== undefined
      ? { currentVersionId: String(row.currentVersionId) }
      : {}),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
    ...(row.deletedAt !== null && row.deletedAt !== undefined
      ? { deletedAt: new Date(row.deletedAt) }
      : {}),
  };
}

export class MongoResumeRepository implements ResumeRepository {
  async create(input: NewResume): Promise<ResumeRecord> {
    const row = await getOrm().orm.resumes.create({
      ...(input.id !== undefined ? { id: input.id } : {}),
      userId: input.userId,
      label: input.label,
      format: input.format,
      fidelity: input.fidelity,
      status: input.status,
      sourceKey: input.source.key,
      sourceSha256: input.source.sha256,
      sourceBytes: input.source.bytes,
      sourceFilename: input.source.filename,
      sourceMimeType: input.source.mimeType,
      sectionCount: input.sectionCount,
      blockCount: input.blockCount,
      currentVersionId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    return toRecord(row);
  }

  async findByUserAndId(userId: string, id: string): Promise<ResumeRecord | undefined> {
    const row = await getOrm().orm.resumes.where({ id, userId }).first();
    return row === null ? undefined : toRecord(row);
  }

  async listForUser(userId: string, options: { limit?: number } = {}): Promise<ResumeRecord[]> {
    const rows = await getOrm()
      .orm.resumes.where({ userId, deletedAt: null })
      .orderBy({ updatedAt: -1 })
      .limit(Math.min(Math.max(options.limit ?? 50, 1), 100))
      .all();

    return rows.map(toRecord);
  }

  async updateStatus(
    userId: string,
    id: string,
    status: ResumeStatus,
    patch: { sectionCount?: number; blockCount?: number; currentVersionId?: string } = {},
  ): Promise<void> {
    await getOrm()
      .orm.resumes.where({ id, userId })
      .update({
        status,
        updatedAt: new Date(),
        ...(patch.sectionCount !== undefined ? { sectionCount: patch.sectionCount } : {}),
        ...(patch.blockCount !== undefined ? { blockCount: patch.blockCount } : {}),
        ...(patch.currentVersionId !== undefined
          ? { currentVersionId: patch.currentVersionId }
          : {}),
      });
  }

  async softDelete(userId: string, id: string, when: Date): Promise<void> {
    await getOrm()
      .orm.resumes.where({ id, userId })
      .update({ status: "archived", deletedAt: when, updatedAt: when });
  }
}

/** Used by the health probe and by tests to assert the driver is reachable. */
export async function mongoDatabaseName(): Promise<string> {
  return mongoBundle().dbName;
}

/** Re-exported so scripts can reuse the same lazily built client. */
export { getMongoClient };
