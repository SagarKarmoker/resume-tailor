/**
 * Usage accounting port (US-71, US-72, R-81, R-83, R-19).
 *
 * One document per user per UTC day (`usage_daily`, unique [userId, day]). Counts only grow:
 * `increment` is an atomic `$inc` upsert so concurrent requests cannot lose an update, and the
 * caller supplies the id factory so the adapter never decides identity. `sumSince` aggregates
 * whole days from a "YYYY-MM-DD" bound — string comparison works because the keys are UTC and
 * zero-padded.
 */
export interface UsageDailyRecord {
  userId: string;
  day: string;
  uploads: number;
  runs: number;
  aiRequests: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
}

export type UsageDailyDelta = Partial<
  Pick<UsageDailyRecord, "uploads" | "runs" | "aiRequests" | "tokensIn" | "tokensOut" | "costUsd">
>;

export interface UsageTotals {
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  aiRequests: number;
}

export interface UsageRepository {
  getDaily(userId: string, day: string): Promise<UsageDailyRecord | undefined>;
  increment(
    userId: string,
    day: string,
    delta: UsageDailyDelta,
    newId: () => string,
  ): Promise<UsageDailyRecord>;
  sumSince(userId: string, fromDay: string): Promise<UsageTotals>;
  /** Hard-deletes every daily usage row for the user; returns how many were removed (US-05). */
  deleteForUser(userId: string): Promise<number>;
}
