import { describe, expect, it, vi } from "vitest";

import { UsageService, type UsageServiceDeps } from "@/application/usage/usage-service";
import { AppError } from "@/lib/errors";
import type {
  UsageDailyDelta,
  UsageDailyRecord,
  UsageRepository,
  UsageTotals,
} from "@/ports/usage-repository";

/**
 * US-71/US-72 + R-19: the in-memory fake mirrors the Mongo adapter's semantics ($inc upsert per
 * user/day, day-string range sums) so cap and budget behaviour is exercised without a database.
 */
const USER_ID = "64b7f9f0c2a4e1a0f0a1b2e1";
const NOW = new Date("2026-12-13T10:00:00.000Z");
const TODAY = "2026-12-13";

class FakeUsageRepository implements UsageRepository {
  readonly rows = new Map<string, UsageDailyRecord>();

  #key(userId: string, day: string): string {
    return `${userId}:${day}`;
  }

  seed(record: UsageDailyRecord): void {
    this.rows.set(this.#key(record.userId, record.day), { ...record });
  }

  async getDaily(userId: string, day: string): Promise<UsageDailyRecord | undefined> {
    const row = this.rows.get(this.#key(userId, day));
    return row === undefined ? undefined : { ...row };
  }

  async increment(
    userId: string,
    day: string,
    delta: UsageDailyDelta,
    _newId: () => string,
  ): Promise<UsageDailyRecord> {
    const key = this.#key(userId, day);
    const current =
      this.rows.get(key) ??
      ({
        userId,
        day,
        uploads: 0,
        runs: 0,
        aiRequests: 0,
        tokensIn: 0,
        tokensOut: 0,
        costUsd: 0,
      } satisfies UsageDailyRecord);
    const next: UsageDailyRecord = {
      ...current,
      uploads: current.uploads + (delta.uploads ?? 0),
      runs: current.runs + (delta.runs ?? 0),
      aiRequests: current.aiRequests + (delta.aiRequests ?? 0),
      tokensIn: current.tokensIn + (delta.tokensIn ?? 0),
      tokensOut: current.tokensOut + (delta.tokensOut ?? 0),
      costUsd: current.costUsd + (delta.costUsd ?? 0),
    };
    this.rows.set(key, next);
    return { ...next };
  }

  async deleteForUser(userId: string): Promise<number> {
    let count = 0;
    for (const [key, row] of [...this.rows.entries()]) {
      if (row.userId !== userId) continue;
      this.rows.delete(key);
      count += 1;
    }
    return count;
  }

  async sumSince(userId: string, fromDay: string): Promise<UsageTotals> {
    const totals: UsageTotals = { tokensIn: 0, tokensOut: 0, costUsd: 0, aiRequests: 0 };
    for (const row of this.rows.values()) {
      if (row.userId !== userId || row.day < fromDay) continue;
      totals.tokensIn += row.tokensIn;
      totals.tokensOut += row.tokensOut;
      totals.costUsd += row.costUsd;
      totals.aiRequests += row.aiRequests;
    }
    return totals;
  }
}

function makeService(
  repo: FakeUsageRepository,
  overrides: Partial<UsageServiceDeps> = {},
): UsageService {
  return new UsageService({
    usage: repo,
    now: () => NOW,
    dailyRunCap: 30,
    dailyUploadCap: 30,
    monthlyBudgetUsd: 0,
    inputUsdPer1k: 0,
    outputUsdPer1k: 0,
    ...overrides,
  });
}

function dayRow(overrides: Partial<UsageDailyRecord> = {}): UsageDailyRecord {
  return {
    userId: USER_ID,
    day: TODAY,
    uploads: 0,
    runs: 0,
    aiRequests: 0,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
    ...overrides,
  };
}

describe("assertRunAllowed", () => {
  it("trips LIMIT_EXCEEDED once today's runs reach the daily cap", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ runs: 30 }));
    const service = makeService(repo);

    await expect(service.assertRunAllowed(USER_ID)).rejects.toMatchObject({
      code: "LIMIT_EXCEEDED",
    });
    await expect(service.assertRunAllowed(USER_ID)).rejects.toThrow(/daily tailoring limit/);
  });

  it("allows a run below the cap and reports a disabled budget at 0 USD", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ runs: 29 }));
    const service = makeService(repo);

    await expect(service.assertRunAllowed(USER_ID)).resolves.toBe("disabled");
  });

  it("trips LIMIT_EXCEEDED when the monthly budget is exhausted", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ costUsd: 10 }));
    const service = makeService(repo, { monthlyBudgetUsd: 10 });

    await expect(service.assertRunAllowed(USER_ID)).rejects.toMatchObject({
      code: "LIMIT_EXCEEDED",
    });
    await expect(service.assertRunAllowed(USER_ID)).rejects.toThrow(/monthly budget/);
  });

  it("counts earlier days in the month toward the budget, not last month", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ day: "2026-11-30", costUsd: 50 }));
    repo.seed(dayRow({ day: "2026-12-01", costUsd: 9 }));
    const service = makeService(repo, { monthlyBudgetUsd: 10 });

    await expect(service.assertRunAllowed(USER_ID)).resolves.toBe("warning");
  });

  it("returns the warning state at >= 80% of the monthly budget and calls warn", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ costUsd: 8 }));
    const warn = vi.fn();
    const service = makeService(repo, { monthlyBudgetUsd: 10, warn });

    await expect(service.assertRunAllowed(USER_ID)).resolves.toBe("warning");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[1]).toMatchObject({ userId: USER_ID, monthlyBudgetUsd: 10 });
  });
});

describe("assertChatAllowed", () => {
  it("trips LIMIT_EXCEEDED when the monthly budget is paused", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ costUsd: 10 }));
    const service = makeService(repo, { monthlyBudgetUsd: 10 });

    await expect(service.assertChatAllowed(USER_ID)).rejects.toMatchObject({
      code: "LIMIT_EXCEEDED",
    });
  });

  it("ignores the daily run cap", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ runs: 10_000 }));
    const service = makeService(repo);

    await expect(service.assertChatAllowed(USER_ID)).resolves.toBe("disabled");
  });
});

describe("assertUploadAllowed", () => {
  it("trips LIMIT_EXCEEDED once today's uploads reach the daily upload cap", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ uploads: 30 }));
    const service = makeService(repo);

    await expect(service.assertUploadAllowed(USER_ID)).rejects.toMatchObject({
      code: "LIMIT_EXCEEDED",
    });
  });

  it("allows an upload below the cap", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(dayRow({ uploads: 29 }));
    const service = makeService(repo);

    await expect(service.assertUploadAllowed(USER_ID)).resolves.toBeUndefined();
  });
});

describe("recordRun / recordChat / recordUpload", () => {
  it("recordRun increments runs, aiRequests, tokens and estimated cost", async () => {
    const repo = new FakeUsageRepository();
    const service = makeService(repo, { inputUsdPer1k: 0.001, outputUsdPer1k: 0.002 });

    await service.recordRun(USER_ID, 2000, 500);
    await service.recordRun(USER_ID, 1000, 250);

    const row = await repo.getDaily(USER_ID, TODAY);
    expect(row?.runs).toBe(2);
    expect(row?.aiRequests).toBe(2);
    expect(row?.tokensIn).toBe(3000);
    expect(row?.tokensOut).toBe(750);
    expect(row?.costUsd).toBeCloseTo(3 * 0.001 + 0.75 * 0.002, 12);
  });

  it("recordChat increments aiRequests and tokens but not runs", async () => {
    const repo = new FakeUsageRepository();
    const service = makeService(repo, { inputUsdPer1k: 0.001, outputUsdPer1k: 0.002 });

    await service.recordChat(USER_ID, 2000, 500);

    const row = await repo.getDaily(USER_ID, TODAY);
    expect(row?.runs).toBe(0);
    expect(row?.aiRequests).toBe(1);
    expect(row?.tokensIn).toBe(2000);
    expect(row?.tokensOut).toBe(500);
    expect(row?.costUsd).toBeCloseTo(2 * 0.001 + 0.5 * 0.002, 12);
  });

  it("recordUpload increments only uploads", async () => {
    const repo = new FakeUsageRepository();
    const service = makeService(repo);

    await service.recordUpload(USER_ID);
    await service.recordUpload(USER_ID);

    const row = await repo.getDaily(USER_ID, TODAY);
    expect(row?.uploads).toBe(2);
    expect(row?.runs).toBe(0);
    expect(row?.aiRequests).toBe(0);
  });

  it("recorded runs trip the daily cap through the service itself", async () => {
    const repo = new FakeUsageRepository();
    const service = makeService(repo, { dailyRunCap: 2 });

    await service.recordRun(USER_ID, 1, 1);
    await service.recordRun(USER_ID, 1, 1);

    await expect(service.assertRunAllowed(USER_ID)).rejects.toBeInstanceOf(AppError);
  });
});

describe("getSummary", () => {
  it("returns zeros for today when nothing was recorded, with caps and budget state", async () => {
    const repo = new FakeUsageRepository();
    const service = makeService(repo, { monthlyBudgetUsd: 10 });

    const summary = await service.getSummary(USER_ID);

    expect(summary).toEqual({
      day: TODAY,
      uploads: 0,
      runs: 0,
      aiRequests: 0,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      monthly: { tokensIn: 0, tokensOut: 0, costUsd: 0 },
      caps: { dailyRunCap: 30, dailyUploadCap: 30 },
      budget: { monthlyBudgetUsd: 10, state: "ok" },
    });
  });

  it("reports today's row and month-to-date totals", async () => {
    const repo = new FakeUsageRepository();
    repo.seed(
      dayRow({
        day: "2026-12-01",
        uploads: 1,
        runs: 2,
        aiRequests: 3,
        tokensIn: 100,
        tokensOut: 50,
        costUsd: 1,
      }),
    );
    repo.seed(
      dayRow({ uploads: 2, runs: 4, aiRequests: 5, tokensIn: 200, tokensOut: 25, costUsd: 2 }),
    );
    repo.seed(dayRow({ day: "2026-11-15", tokensIn: 9999, costUsd: 99 }));
    const service = makeService(repo, { monthlyBudgetUsd: 10 });

    const summary = await service.getSummary(USER_ID);

    expect(summary.runs).toBe(4);
    expect(summary.costUsd).toBe(2);
    expect(summary.monthly).toEqual({ tokensIn: 300, tokensOut: 75, costUsd: 3 });
    expect(summary.budget.state).toBe("ok");
  });
});
