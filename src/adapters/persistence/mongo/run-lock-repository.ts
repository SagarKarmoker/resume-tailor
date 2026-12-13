import { ObjectId } from "mongodb";

import type { RunLock, RunLockRepository } from "@/ports/run-lock-repository";

import { isObjectIdHex } from "@/lib/ids";

import {
  getMongoClient,
  getOrm,
  isDuplicateKey,
  mongoBundle,
} from "@/adapters/persistence/mongo/db";

/**
 * Run-lock adapter (R-46).
 *
 * Acquisition is an insert, so the database decides the winner: two concurrent requests for the
 * same resume cannot both succeed, and a crashed run leaves a lock that expires.
 */
export class MongoRunLockRepository implements RunLockRepository {
  async acquire(lock: RunLock): Promise<boolean> {
    const now = new Date();
    try {
      await getOrm().orm.run_locks.create({
        id: `${lock.resumeId}:active`,
        resumeId: lock.resumeId,
        runId: lock.runId,
        createdAt: now,
        expiresAt: new Date(now.getTime() + lock.ttlSeconds * 1_000),
      });
      return true;
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
  }

  async release(resumeId: string): Promise<void> {
    await getOrm()
      .orm.run_locks.where({ id: `${resumeId}:active` })
      .delete();
  }

  async purgeExpired(now: Date): Promise<number> {
    // Range deletes are cheaper through the driver than through the ORM's equality filters.
    const result = await getMongoClient()
      .db(mongoBundle().dbName)
      .collection("run_locks")
      .deleteMany({ expiresAt: { $lt: now } });
    return result.deletedCount ?? 0;
  }

  async deleteForResumes(resumeIds: string[]): Promise<number> {
    const ids = resumeIds.filter(isObjectIdHex).map((id) => new ObjectId(id));
    if (ids.length === 0) return 0;
    const result = await getMongoClient()
      .db(mongoBundle().dbName)
      .collection("run_locks")
      .deleteMany({ resumeId: { $in: ids } });
    return result.deletedCount ?? 0;
  }
}
