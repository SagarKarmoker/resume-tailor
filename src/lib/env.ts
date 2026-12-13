import { z } from "zod";

/**
 * Server configuration.
 *
 * Rule: the app fails fast at boot on invalid configuration (docs/02-architecture/lld.md).
 * Secret values are never logged, only their presence.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),

  DATABASE_URL: z.string().startsWith("mongodb", {
    message: "DATABASE_URL must be a mongodb:// connection string",
  }),
  REDIS_URL: z.string().startsWith("redis").default("redis://localhost:6379"),

  AUTH_SECRET: z.string().min(32),
  AUTH_REQUIRE_VERIFICATION: z.enum(["true", "false"]).default("false"),

  ARTIFACT_DIR: z.string().default("./data/artifacts"),

  /** `openai-compatible` covers OpenAI, DeepSeek proxies, vLLM, Ollama and similar gateways. */
  LLM_PROVIDER: z.enum(["openai-compatible", "fake"]).default("openai-compatible"),
  LLM_BASE_URL: z.url().default("http://localhost:20128/v1"),
  /** Never logged, never sent to the browser; empty means "not configured yet". */
  LLM_API_KEY: z.string().default(""),
  LLM_MODEL_ANALYSIS: z.string().default("DeepSeek-V4.1-Flash"),
  LLM_MODEL_REWRITE: z.string().default("DeepSeek-V4.1-Flash"),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  LLM_MAX_TOKENS_PER_RUN: z.coerce.number().int().positive().default(120_000),
  MONTHLY_BUDGET_USD: z.coerce.number().nonnegative().default(0),
  /** Estimated USD per 1k tokens for usage accounting (0 = cost unknown, guard counts tokens only). */
  LLM_INPUT_USD_PER_1K: z.coerce.number().nonnegative().default(0),
  LLM_OUTPUT_USD_PER_1K: z.coerce.number().nonnegative().default(0),

  RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(10),
  DAILY_RUN_CAP: z.coerce.number().int().positive().default(30),
  DAILY_UPLOAD_CAP: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_DRIVER: z.enum(["redis", "memory"]).default("redis"),

  MAILER_TRANSPORT: z.enum(["log", "smtp", "api"]).default("log"),
  /** SMTP connection URL for the smtp mailer transport ("" = not configured). */
  SMTP_URL: z.string().default(""),
  MAIL_FROM: z.string().default("no-reply@job-hunter.local"),
  PARSE_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  /**
   * Account-deletion retention window in days (open decision O-9).
   * `0` (default) purges everything immediately; `> 0` soft-deletes resumes at request time
   * and hard-purges the retained data once it is older than this many days.
   */
  RETENTION_DAYS: z.coerce.number().int().nonnegative().default(0),

  FEATURE_CHAT_APPLY: z.enum(["true", "false"]).default("true"),
  FEATURE_PDF_OUTPUT: z.enum(["true", "false"]).default("true"),
  FEATURE_TEX_COMPILE: z.enum(["true", "false"]).default("false"),
  FEATURE_EMAIL_VERIFICATION: z.enum(["true", "false"]).default("false"),
});

export type ServerEnv = z.infer<typeof EnvSchema>;

let cached: ServerEnv | undefined;

/** Parse an env bag. Throws a readable error listing missing or invalid keys. */
export function parseEnv(source: NodeJS.ProcessEnv): ServerEnv {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server configuration — ${details}`);
  }
  return result.data;
}

/** Validated server env, parsed once. Server-only: never import from a client component. */
export function serverEnv(): ServerEnv {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Test helper: forget the cached env after mutating process.env. */
export function resetEnvCache(): void {
  cached = undefined;
}
