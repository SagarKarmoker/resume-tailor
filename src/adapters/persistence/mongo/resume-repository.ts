import type { ObjectId } from "mongodb";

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

  async listForUserIncludingDeleted(userId: string): Promise<ResumeRecord[]> {
    const rows = await getOrm().orm.resumes.where({ userId }).orderBy({ updatedAt: -1 }).all();
    return rows.map(toRecord);
  }

  async softDeleteForUser(userId: string, when: Date): Promise<ResumeRecord[]> {
    const rows = await getOrm()
      .orm.resumes.where({ userId, deletedAt: null })
      .orderBy({ updatedAt: -1 })
      .all();
    if (rows.length === 0) return [];
    await getOrm()
      .orm.resumes.where({ userId, deletedAt: null })
      .update({ status: "archived", deletedAt: when, updatedAt: when });
    return rows.map((row) => ({
      ...toRecord(row),
      status: "archived",
      deletedAt: when,
      updatedAt: when,
    }));
  }

  async listSoftDeletedOlderThan(cutoff: Date, limit = 200): Promise<ResumeRecord[]> {
    // Range filter (`deletedAt < cutoff`), so this one goes through the native driver like the
    // run-lock range delete; rows are mapped to the same record shape as the ORM path.
    type ResumeDoc = {
      _id: ObjectId;
      userId: ObjectId;
      label: string;
      format: string;
      fidelity: string;
      status: string;
      sourceKey: string;
      sourceSha256: string;
      sourceBytes: number;
      sourceFilename: string;
      sourceMimeType: string;
      sectionCount: number;
      blockCount: number;
      currentVersionId: ObjectId | null;
      createdAt: Date;
      updatedAt: Date;
      deletedAt: Date | null;
    };
    const docs = await getMongoClient()
      .db(mongoBundle().dbName)
      .collection<ResumeDoc>("resumes")
      .find({ deletedAt: { $ne: null, $lt: cutoff } })
      .sort({ deletedAt: 1 })
      .limit(Math.min(Math.max(limit, 1), 1000))
      .toArray();
    return docs.map((doc) => ({
      id: String(doc._id),
      userId: String(doc.userId),
      label: doc.label,
      format: doc.format as ResumeRecord["format"],
      fidelity: doc.fidelity as ResumeRecord["fidelity"],
      status: doc.status as ResumeStatus,
      source: {
        key: doc.sourceKey,
        sha256: doc.sourceSha256,
        bytes: Number(doc.sourceBytes),
        filename: doc.sourceFilename,
        mimeType: doc.sourceMimeType,
      },
      sectionCount: Number(doc.sectionCount),
      blockCount: Number(doc.blockCount),
      ...(doc.currentVersionId !== null ? { currentVersionId: String(doc.currentVersionId) } : {}),
      createdAt: new Date(doc.createdAt),
      updatedAt: new Date(doc.updatedAt),
      ...(doc.deletedAt !== null ? { deletedAt: new Date(doc.deletedAt) } : {}),
    }));
  }

  async deleteForUser(userId: string): Promise<ResumeRecord[]> {
    const rows = await getOrm().orm.resumes.where({ userId }).all();
    if (rows.length === 0) return [];
    await getOrm().orm.resumes.where({ userId }).delete();
    return rows.map(toRecord);
  }
}

/** Used by the health probe and by tests to assert the driver is reachable. */
export async function mongoDatabaseName(): Promise<string> {
  return mongoBundle().dbName;
}

/** Re-exported so scripts can reuse the same lazily built client. */
export { getMongoClient };
