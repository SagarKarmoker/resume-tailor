/**
 * Usage budget arithmetic (US-71, US-72, R-81, R-83, NFR-14).
 *
 * Pure functions over UTC day keys ("YYYY-MM-DD") and USD amounts. The day key is the
 * `UsageDaily.day` value in storage, so UTC is part of the contract: a cap resets at UTC
 * midnight everywhere, regardless of server or user timezone.
 */

export type BudgetState = "disabled" | "ok" | "warning" | "paused";

export interface TokenUsage {
  tokensIn: number;
  tokensOut: number;
}

export interface CostRates {
  /** USD per 1,000 input (prompt) tokens. */
  inputUsdPer1k: number;
  /** USD per 1,000 output (completion) tokens. */
  outputUsdPer1k: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** UTC calendar day of `date` as "YYYY-MM-DD" — the `UsageDaily.day` key. */
export function dayKey(date: Date): string {
  return [
    String(date.getUTCFullYear()).padStart(4, "0"),
    pad2(date.getUTCMonth() + 1),
    pad2(date.getUTCDate()),
  ].join("-");
}

/** First day of `date`'s UTC month as "YYYY-MM-01" — the `sumSince` bound for monthly totals. */
export function monthStartDayKey(date: Date): string {
  return [String(date.getUTCFullYear()).padStart(4, "0"), pad2(date.getUTCMonth() + 1), "01"].join(
    "-",
  );
}

/**
 * Monthly budget state (R-83). A budget of 0 disables the guard entirely; at 80% of the
 * budget the caller should warn, and at 100% AI work pauses.
 */
export function budgetState(monthCostUsd: number, budgetUsd: number): BudgetState {
  if (budgetUsd <= 0) return "disabled";
  if (monthCostUsd >= budgetUsd) return "paused";
  if (monthCostUsd >= budgetUsd * 0.8) return "warning";
  return "ok";
}

/** Estimated USD cost of one model's worth of token usage at per-1k rates. */
export function estimateCostUsd(usage: TokenUsage, rates: CostRates): number {
  return (
    (usage.tokensIn / 1000) * rates.inputUsdPer1k + (usage.tokensOut / 1000) * rates.outputUsdPer1k
  );
}
