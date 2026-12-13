/**
 * Boot-time configuration check.
 *
 * Next calls `register` once per server start, which is where the app refuses to run on
 * invalid configuration instead of failing on the first request.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Static generation runs `register` inside the build; only a real server start should
  // depend on production configuration.
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const { serverEnv } = await import("@/lib/env");
  const env = serverEnv();

  const { logger } = await import("@/lib/logger");
  logger.info(
    {
      nodeEnv: env.NODE_ENV,
      rateLimitDriver: env.RATE_LIMIT_DRIVER,
      mailer: env.MAILER_TRANSPORT,
      llmProvider: env.LLM_PROVIDER,
    },
    "configuration loaded",
  );
}
