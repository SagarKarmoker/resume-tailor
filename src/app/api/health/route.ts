import { getRateLimiter } from "@/adapters/limiter";
import { handler, jsonOk } from "@/lib/http";

/**
 * Health probe (R-85).
 *
 * Reports readiness of the dependencies that exist today. Database and storage checks are
 * added with the persistence layer; the shape of the payload stays as documented in
 * docs/04-quality/observability.md, and no configuration values are exposed.
 */
export const dynamic = "force-dynamic";

export const GET = handler(async (_request, _context, requestId) => {
  const cache = await getRateLimiter().health();
  const healthy = cache.ok;

  return jsonOk(
    {
      status: healthy ? "ok" : "degraded",
      checks: {
        cache: cache.ok ? "ok" : "fail",
      },
      uptimeSeconds: Math.floor(process.uptime()),
    },
    { status: healthy ? 200 : 503, requestId },
  );
});
