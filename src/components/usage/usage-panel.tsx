"use client";

import { useEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * Today's usage (US-71, R-82).
 *
 * Reads `GET /api/me/usage`. Every field is optional-chained with a 0/"" fallback so the panel
 * renders safely even while the backend contract is still landing.
 */
interface UsageResponse {
  day?: string;
  uploads?: number;
  runs?: number;
  aiRequests?: number;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
  monthly?: {
    tokensIn?: number;
    tokensOut?: number;
    costUsd?: number;
  };
  caps?: {
    dailyRunCap?: number;
    dailyUploadCap?: number;
  };
  budget?: {
    monthlyBudgetUsd?: number;
    state?: "disabled" | "ok" | "warning" | "paused";
  };
  error?: {
    code?: string;
    message?: string;
  };
}

const numberFormat = new Intl.NumberFormat("en-US");

function formatCount(value: number | undefined): string {
  return numberFormat.format(value ?? 0);
}

function percentUsed(used: number, cap: number): number {
  if (cap <= 0) return 0;
  return Math.min(100, Math.max(0, (used / cap) * 100));
}

function ProgressBar({
  used,
  cap,
  tone = "default",
  label,
}: {
  used: number;
  cap: number;
  tone?: "default" | "warning" | "destructive";
  label: string;
}) {
  const percent = percentUsed(used, cap);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
    >
      <div
        className={cn(
          "h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none",
          {
            "bg-warning": tone === "warning",
            "bg-destructive": tone === "destructive",
          },
        )}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function StatRow({
  label,
  value,
  used,
  cap,
  tone,
}: {
  label: string;
  value: string;
  used?: number;
  cap?: number;
  tone?: "default" | "warning" | "destructive";
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="font-medium tabular-nums">{value}</dd>
      </div>
      {used !== undefined && cap !== undefined && cap > 0 ? (
        <ProgressBar used={used} cap={cap} tone={tone} label={label} />
      ) : null}
    </div>
  );
}

export function UsagePanel({ className }: { className?: string }) {
  const [data, setData] = useState<UsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/api/me/usage");
        const payload = (await response.json().catch(() => undefined)) as UsageResponse | undefined;

        if (cancelled) return;

        if (!response.ok) {
          setError(payload?.error?.message ?? "Usage could not be loaded. Try again.");
          return;
        }

        setData(payload ?? {});
      } catch {
        if (!cancelled) {
          setError("Usage could not be loaded. Check your connection and try again.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <Card className={cn("shadow-card", className)} aria-busy="true">
        <CardHeader>
          <CardTitle className="text-base">Today&apos;s usage</CardTitle>
          <CardDescription>Loading usage…</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-3" aria-hidden>
            <div className="flex items-center justify-between gap-4">
              <div className="h-4 w-24 rounded bg-muted motion-safe:animate-pulse" />
              <div className="h-4 w-16 rounded bg-muted motion-safe:animate-pulse" />
            </div>
            <div className="h-2 w-full rounded-full bg-muted" />
            <div className="flex items-center justify-between gap-4">
              <div className="h-4 w-20 rounded bg-muted motion-safe:animate-pulse" />
              <div className="h-4 w-10 rounded bg-muted motion-safe:animate-pulse" />
            </div>
            <div className="h-2 w-full rounded-full bg-muted" />
            <div className="flex items-center justify-between gap-4">
              <div className="h-4 w-28 rounded bg-muted motion-safe:animate-pulse" />
              <div className="h-4 w-20 rounded bg-muted motion-safe:animate-pulse" />
            </div>
          </div>
          <div className="flex flex-col gap-3 border-t border-border pt-4" aria-hidden>
            <div className="h-4 w-24 rounded bg-muted motion-safe:animate-pulse" />
            <div className="flex items-center justify-between gap-4">
              <div className="h-4 w-32 rounded bg-muted motion-safe:animate-pulse" />
              <div className="h-4 w-24 rounded bg-muted motion-safe:animate-pulse" />
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error !== undefined) {
    return (
      <Alert variant="destructive" title="Could not load usage" className={className}>
        {error}
      </Alert>
    );
  }

  const day = data?.day ?? "";
  const runs = data?.runs ?? 0;
  const uploads = data?.uploads ?? 0;
  const aiRequests = data?.aiRequests ?? 0;
  const tokensToday = (data?.tokensIn ?? 0) + (data?.tokensOut ?? 0);
  const costToday = data?.costUsd ?? 0;

  const dailyRunCap = data?.caps?.dailyRunCap ?? 0;
  const dailyUploadCap = data?.caps?.dailyUploadCap ?? 0;

  const monthlyTokensIn = data?.monthly?.tokensIn ?? 0;
  const monthlyTokensOut = data?.monthly?.tokensOut ?? 0;
  const monthlyTokens = monthlyTokensIn + monthlyTokensOut;
  const monthlyCost = data?.monthly?.costUsd ?? 0;

  const budgetUsd = data?.budget?.monthlyBudgetUsd ?? 0;
  const budgetState = data?.budget?.state ?? "disabled";
  const showBudget = budgetState !== "disabled" && budgetUsd > 0;
  const budgetTone =
    budgetState === "paused" ? "destructive" : budgetState === "warning" ? "warning" : "default";

  return (
    <Card className={cn("shadow-card", className)}>
      <CardHeader>
        <CardTitle className="text-base">Today&apos;s usage</CardTitle>
        {day ? <CardDescription>{day}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <dl className="flex flex-col gap-3">
          <StatRow
            label="Tailoring runs"
            value={
              dailyRunCap > 0
                ? `${formatCount(runs)} / ${formatCount(dailyRunCap)}`
                : formatCount(runs)
            }
            used={runs}
            cap={dailyRunCap}
          />
          <StatRow
            label="Uploads"
            value={
              dailyUploadCap > 0
                ? `${formatCount(uploads)} / ${formatCount(dailyUploadCap)}`
                : formatCount(uploads)
            }
            used={uploads}
            cap={dailyUploadCap}
          />
          <StatRow label="AI requests" value={formatCount(aiRequests)} />
          <StatRow
            label="Tokens"
            value={`${formatCount(tokensToday)} (${formatCount(data?.tokensIn ?? 0)} in + ${formatCount(data?.tokensOut ?? 0)} out)`}
          />
          <StatRow label="Est. cost today" value={`$${costToday.toFixed(4)}`} />
        </dl>

        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <h3 className="text-sm font-medium">This month</h3>
          <dl className="flex flex-col gap-3">
            <StatRow label="Tokens this month" value={formatCount(monthlyTokens)} />

            {showBudget ? (
              <>
                <StatRow
                  label="Monthly budget"
                  value={`$${monthlyCost.toFixed(2)} / $${budgetUsd.toFixed(2)}`}
                  used={monthlyCost}
                  cap={budgetUsd}
                  tone={budgetTone}
                />
                {budgetState === "warning" ? (
                  <p className="text-sm text-amber-700 dark:text-amber-400">
                    80% of monthly budget used
                  </p>
                ) : null}
                {budgetState === "paused" ? (
                  <Alert variant="destructive">
                    Monthly budget reached — AI features are paused until next month.
                  </Alert>
                ) : null}
              </>
            ) : monthlyCost > 0 ? (
              <StatRow label="Est. cost this month" value={`$${monthlyCost.toFixed(4)}`} />
            ) : null}
          </dl>
        </div>
      </CardContent>
    </Card>
  );
}
