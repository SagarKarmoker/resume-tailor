import { pingMongo } from "@/adapters/persistence/mongo/db";
import { getBlobStore } from "@/adapters/blob";
import { getRateLimiter } from "@/adapters/limiter";
import { handler, jsonOk } from "@/lib/http";

/**
 * Health probe (R-85).
 *
 * Reports readiness of the dependencies that exist today: the limiter store, MongoDB and
 * artifact storage. A failed dependency makes the endpoint 503 so a load balancer stops
 * sending traffic; no configuration values or error details are exposed.
 */
export const dynamic = "force-dynamic";

export const GET = handler(async (_request, _context, requestId) => {
  const [cache, database, storage] = await Promise.all([
    getRateLimiter().health(),
    pingMongo(),
    getBlobStore().health(),
  ]);

  const checks = {
    cache: cache.ok ? "ok" : "fail",
    database: database.ok ? "ok" : "fail",
    storage: storage.ok ? "ok" : "fail",
  } as const;

  const healthy = cache.ok && database.ok && storage.ok;

  return jsonOk(
    {
      status: healthy ? "ok" : "degraded",
      checks,
      uptimeSeconds: Math.floor(process.uptime()),
    },
    { status: healthy ? 200 : 503, requestId },
  );
});
