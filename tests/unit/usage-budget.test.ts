import { describe, expect, it } from "vitest";

import { budgetState, dayKey, estimateCostUsd, monthStartDayKey } from "@/domain/usage/budget";

/**
 * US-71/US-72 (R-81, R-83): UTC day keys drive the daily buckets, the budget state machine is
 * disabled at a 0 budget, warns from 80%, and pauses at 100%.
 */
describe("dayKey", () => {
  it("formats the UTC calendar day as YYYY-MM-DD", () => {
    expect(dayKey(new Date("2026-12-13T10:24:00.000Z"))).toBe("2026-12-13");
  });

  it("uses UTC, not local time, at the day boundary", () => {
    // 2026-12-13T23:30Z is already the 14th in UTC+1 and still the 13th in UTC.
    expect(dayKey(new Date("2026-12-13T23:30:00.000Z"))).toBe("2026-12-13");
    expect(dayKey(new Date("2026-01-01T00:00:00.000Z"))).toBe("2026-01-01");
  });

  it("zero-pads month and day", () => {
    expect(dayKey(new Date("2026-03-05T12:00:00.000Z"))).toBe("2026-03-05");
  });
});

describe("monthStartDayKey", () => {
  it("returns the first of the UTC month", () => {
    expect(monthStartDayKey(new Date("2026-12-13T10:00:00.000Z"))).toBe("2026-12-01");
    expect(monthStartDayKey(new Date("2026-12-01T00:00:00.000Z"))).toBe("2026-12-01");
    expect(monthStartDayKey(new Date("2026-02-28T23:59:59.000Z"))).toBe("2026-02-01");
  });
});

describe("budgetState", () => {
  it("is disabled when the budget is 0, whatever was spent", () => {
    expect(budgetState(0, 0)).toBe("disabled");
    expect(budgetState(999, 0)).toBe("disabled");
  });

  it("is ok below 80% of the budget", () => {
    expect(budgetState(0, 10)).toBe("ok");
    expect(budgetState(7.99, 10)).toBe("ok");
  });

  it("warns at exactly 80% and above, below 100%", () => {
    expect(budgetState(8, 10)).toBe("warning");
    expect(budgetState(9.99, 10)).toBe("warning");
  });

  it("pauses at exactly 100% and above", () => {
    expect(budgetState(10, 10)).toBe("paused");
    expect(budgetState(25, 10)).toBe("paused");
  });
});

describe("estimateCostUsd", () => {
  it("prices input and output tokens at per-1k rates", () => {
    const cost = estimateCostUsd(
      { tokensIn: 2000, tokensOut: 500 },
      { inputUsdPer1k: 0.001, outputUsdPer1k: 0.002 },
    );
    expect(cost).toBeCloseTo(2 * 0.001 + 0.5 * 0.002, 12);
  });

  it("is zero when usage or rates are zero", () => {
    expect(
      estimateCostUsd({ tokensIn: 1000, tokensOut: 1000 }, { inputUsdPer1k: 0, outputUsdPer1k: 0 }),
    ).toBe(0);
    expect(
      estimateCostUsd({ tokensIn: 0, tokensOut: 0 }, { inputUsdPer1k: 1, outputUsdPer1k: 1 }),
    ).toBe(0);
  });
});
