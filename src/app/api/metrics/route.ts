import { timingSafeEqual } from "node:crypto";

import { AppError } from "@/lib/errors";
import { handler } from "@/lib/http";
import { renderPrometheus } from "@/lib/metrics";

/**
 * Prometheus scrape endpoint (US-73).
 *
 * The token is read directly from `METRICS_TOKEN` (not the validated server env) while
 * that module is owned elsewhere this round. When the variable is set, only
 * `Authorization: Bearer <token>` scrapes succeed; when it is unset the endpoint is
 * open and MUST be restricted at the reverse proxy / network layer instead — metrics
 * leak route and timing detail, so never expose an unauthenticated scrape publicly.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function tokenMatches(candidate: string, expected: string): boolean {
  const candidateBuffer = Buffer.from(candidate);
  const expectedBuffer = Buffer.from(expected);
  if (candidateBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(candidateBuffer, expectedBuffer);
}

export const GET = handler(async (request) => {
  const expected = process.env["METRICS_TOKEN"];
  if (expected) {
    const header = request.headers.get("authorization") ?? "";
    const candidate = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
    if (!candidate || !tokenMatches(candidate, expected)) {
      throw new AppError("UNAUTHENTICATED", "A valid metrics token is required.");
    }
  }

  return new Response(renderPrometheus(), {
    headers: {
      "content-type": "text/plain; version=0.0.4; charset=utf-8",
      "cache-control": "no-store",
    },
  });
});
