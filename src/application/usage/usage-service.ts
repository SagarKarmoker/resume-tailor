import {
  budgetState,
  dayKey,
  estimateCostUsd,
  monthStartDayKey,
  type BudgetState,
} from "@/domain/usage/budget";
import type { UsageRepository } from "@/ports/usage-repository";
import { AppError } from "@/lib/errors";
import { newObjectIdHex } from "@/lib/ids";

/**
 * Daily caps and the monthly cost guard (US-71, US-72, R-81, R-83, NFR-14, R-19).
 *
 * The routes call the `assert*` methods before spending (a run, a chat completion, an upload)
 * and the `record*` methods only after the work succeeded — a failed run or chat therefore
 * never consumes quota or budget here, even though the interrupted model call may have cost
 * tokens upstream. Month cost is always the sum of daily buckets since the UTC month start, so
 * the guard needs no separate monthly document.
 */
export interface UsageServiceDeps {
  usage: UsageRepository;
  now?: () => Date;
  dailyRunCap: number;
  dailyUploadCap: number;
  monthlyBudgetUsd: number;
  inputUsdPer1k: number;
  outputUsdPer1k: number;
  warn?: (msg: string, fields: Record<string, unknown>) => void;
}

export interface UsageSummary {
  day: string;
  uploads: number;
  runs: number;
  aiRequests: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  monthly: { tokensIn: number; tokensOut: number; costUsd: number };
  caps: { dailyRunCap: number; dailyUploadCap: number };
  budget: { monthlyBudgetUsd: number; state: BudgetState };
}

const EMPTY_DAY = { uploads: 0, runs: 0, aiRequests: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };

export class UsageService {
  readonly #deps: UsageServiceDeps;

  constructor(deps: UsageServiceDeps) {
    this.#deps = deps;
  }

  #now(): Date {
    return (this.#deps.now ?? (() => new Date()))();
  }

  #rates() {
    return { inputUsdPer1k: this.#deps.inputUsdPer1k, outputUsdPer1k: this.#deps.outputUsdPer1k };
  }

  async #monthBudgetState(userId: string, now: Date): Promise<BudgetState> {
    if (this.#deps.monthlyBudgetUsd <= 0) return "disabled";
    const monthly = await this.#deps.usage.sumSince(userId, monthStartDayKey(now));
    const state = budgetState(monthly.costUsd, this.#deps.monthlyBudgetUsd);
    if (state === "warning") {
      this.#deps.warn?.("monthly budget at 80% or more", {
        userId,
        monthCostUsd: monthly.costUsd,
        monthlyBudgetUsd: this.#deps.monthlyBudgetUsd,
      });
    }
    return state;
  }

  /**
   * Gate a tailoring run: today's run count against the daily cap, then the monthly budget.
   * Returns the budget state so the route can surface it (e.g. `x-budget-state`).
   */
  async assertRunAllowed(userId: string): Promise<BudgetState> {
    const now = this.#now();
    const today = await this.#deps.usage.getDaily(userId, dayKey(now));
    if (today !== undefined && today.runs >= this.#deps.dailyRunCap) {
      throw new AppError(
        "LIMIT_EXCEEDED",
        "You have reached the daily tailoring limit for today. Try again tomorrow.",
        { details: { dailyRunCap: this.#deps.dailyRunCap, runs: today.runs } },
      );
    }
    const state = await this.#monthBudgetState(userId, now);
    if (state === "paused") {
      throw new AppError(
        "LIMIT_EXCEEDED",
        "You have reached the monthly budget for this month. AI features are paused until next month.",
        { details: { monthlyBudgetUsd: this.#deps.monthlyBudgetUsd } },
      );
    }
    return state;
  }

  /** Gate a chat completion: only the monthly budget applies — the daily run cap is for runs. */
  async assertChatAllowed(userId: string): Promise<BudgetState> {
    const state = await this.#monthBudgetState(userId, this.#now());
    if (state === "paused") {
      throw new AppError(
        "LIMIT_EXCEEDED",
        "You have reached the monthly budget for this month. AI features are paused until next month.",
        { details: { monthlyBudgetUsd: this.#deps.monthlyBudgetUsd } },
      );
    }
    return state;
  }

  /** Gate a resume upload against today's upload count (R-19). */
  async assertUploadAllowed(userId: string): Promise<void> {
    const today = await this.#deps.usage.getDaily(userId, dayKey(this.#now()));
    if (today !== undefined && today.uploads >= this.#deps.dailyUploadCap) {
      throw new AppError(
        "LIMIT_EXCEEDED",
        "You have reached the daily upload limit for today. Try again tomorrow.",
        { details: { dailyUploadCap: this.#deps.dailyUploadCap, uploads: today.uploads } },
      );
    }
  }

  async recordRun(userId: string, tokensIn: number, tokensOut: number): Promise<void> {
    await this.#deps.usage.increment(
      userId,
      dayKey(this.#now()),
      {
        runs: 1,
        aiRequests: 1,
        tokensIn,
        tokensOut,
        costUsd: estimateCostUsd({ tokensIn, tokensOut }, this.#rates()),
      },
      newObjectIdHex,
    );
  }

  async recordChat(userId: string, tokensIn: number, tokensOut: number): Promise<void> {
    await this.#deps.usage.increment(
      userId,
      dayKey(this.#now()),
      {
        aiRequests: 1,
        tokensIn,
        tokensOut,
        costUsd: estimateCostUsd({ tokensIn, tokensOut }, this.#rates()),
      },
      newObjectIdHex,
    );
  }

  async recordUpload(userId: string): Promise<void> {
    await this.#deps.usage.increment(userId, dayKey(this.#now()), { uploads: 1 }, newObjectIdHex);
  }

  /** Today plus month-to-date totals for `/api/me/usage`; zeros when nothing was recorded today. */
  async getSummary(userId: string): Promise<UsageSummary> {
    const now = this.#now();
    const day = dayKey(now);
    const [today, monthly] = await Promise.all([
      this.#deps.usage.getDaily(userId, day),
      this.#deps.usage.sumSince(userId, monthStartDayKey(now)),
    ]);
    const counts = today ?? { userId, day, ...EMPTY_DAY };

    return {
      day,
      uploads: counts.uploads,
      runs: counts.runs,
      aiRequests: counts.aiRequests,
      tokensIn: counts.tokensIn,
      tokensOut: counts.tokensOut,
      costUsd: counts.costUsd,
      monthly: {
        tokensIn: monthly.tokensIn,
        tokensOut: monthly.tokensOut,
        costUsd: monthly.costUsd,
      },
      caps: { dailyRunCap: this.#deps.dailyRunCap, dailyUploadCap: this.#deps.dailyUploadCap },
      budget: {
        monthlyBudgetUsd: this.#deps.monthlyBudgetUsd,
        state: budgetState(monthly.costUsd, this.#deps.monthlyBudgetUsd),
      },
    };
  }
}
