import { ObjectId } from "mongodb";

import type {
  UsageDailyDelta,
  UsageDailyRecord,
  UsageRepository,
  UsageTotals,
} from "@/ports/usage-repository";

import { getMongoClient, mongoBundle } from "@/adapters/persistence/mongo/db";
import { AppError } from "@/lib/errors";
import { isObjectIdHex } from "@/lib/ids";

/**
 * Mongo implementation of usage accounting (US-71, US-72, R-81, R-83).
 *
 * The native driver is used instead of the ORM (as in the run-lock range delete): the ORM only
 * exposes equality filters, while `increment` needs an atomic `$inc` upsert and `sumSince` a
 * `day >=` range. Documents follow the `UsageDaily` contract (`usage_daily`): ObjectId `_id` and
 * `userId`, a UTC "YYYY-MM-DD" `day`, integer counters and a float `costUsd`. The unique
 * [userId, day] index from the contract is what makes the upsert race-safe.
 */

type UsageDailyDoc = {
  _id: ObjectId;
  userId: ObjectId;
  day: string;
  uploads: number;
  runs: number;
  aiRequests: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  updatedAt: Date;
};

function collection() {
  return getMongoClient().db(mongoBundle().dbName).collection<UsageDailyDoc>("usage_daily");
}

/** Session user ids are ObjectId hex (ADR-0007). Anything else can never match a stored row. */
function userObjectId(userId: string): ObjectId | undefined {
  return isObjectIdHex(userId) ? new ObjectId(userId) : undefined;
}

function toRecord(doc: UsageDailyDoc): UsageDailyRecord {
  return {
    userId: String(doc.userId),
    day: doc.day,
    uploads: Number(doc.uploads),
    runs: Number(doc.runs),
    aiRequests: Number(doc.aiRequests),
    tokensIn: Number(doc.tokensIn),
    tokensOut: Number(doc.tokensOut),
    costUsd: Number(doc.costUsd),
  };
}

const EMPTY_TOTALS: UsageTotals = { tokensIn: 0, tokensOut: 0, costUsd: 0, aiRequests: 0 };

export class MongoUsageRepository implements UsageRepository {
  async getDaily(userId: string, day: string): Promise<UsageDailyRecord | undefined> {
    const oid = userObjectId(userId);
    if (oid === undefined) return undefined;
    const doc = await collection().findOne({ userId: oid, day });
    return doc === null ? undefined : toRecord(doc);
  }

  async increment(
    userId: string,
    day: string,
    delta: UsageDailyDelta,
    newId: () => string,
  ): Promise<UsageDailyRecord> {
    const oid = userObjectId(userId);
    if (oid === undefined) {
      throw new AppError("INTERNAL", "Cannot record usage for a user without a valid id");
    }
    // Zero-fill every counter in the $inc: an insert then satisfies the strict collection
    // schema even when the delta only mentions one counter (e.g. an upload), and $inc by 0
    // creates a missing field at 0. $setOnInsert therefore only carries identity fields.
    const inc = {
      uploads: delta.uploads ?? 0,
      runs: delta.runs ?? 0,
      aiRequests: delta.aiRequests ?? 0,
      tokensIn: delta.tokensIn ?? 0,
      tokensOut: delta.tokensOut ?? 0,
      costUsd: delta.costUsd ?? 0,
    };
    const doc = await collection().findOneAndUpdate(
      { userId: oid, day },
      {
        $inc: inc,
        $set: { updatedAt: new Date() },
        $setOnInsert: { _id: new ObjectId(newId()), userId: oid, day },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (doc === null) {
      throw new AppError("INTERNAL", "Usage counter disappeared after increment");
    }
    return toRecord(doc);
  }

  async sumSince(userId: string, fromDay: string): Promise<UsageTotals> {
    const oid = userObjectId(userId);
    if (oid === undefined) return { ...EMPTY_TOTALS };
    // One document per user per day, so a month is at most 31 rows: summing them here is
    // cheaper than an aggregation pipeline and keeps the arithmetic in one place.
    const docs = await collection()
      .find({ userId: oid, day: { $gte: fromDay } })
      .toArray();
    return docs.reduce<UsageTotals>(
      (totals, doc) => ({
        tokensIn: totals.tokensIn + Number(doc.tokensIn),
        tokensOut: totals.tokensOut + Number(doc.tokensOut),
        costUsd: totals.costUsd + Number(doc.costUsd),
        aiRequests: totals.aiRequests + Number(doc.aiRequests),
      }),
      { ...EMPTY_TOTALS },
    );
  }

  async deleteForUser(userId: string): Promise<number> {
    const oid = userObjectId(userId);
    if (oid === undefined) return 0;
    const result = await collection().deleteMany({ userId: oid });
    return result.deletedCount ?? 0;
  }
}
