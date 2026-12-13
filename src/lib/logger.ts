import pino from "pino";

/**
 * Structured JSON logs (docs/04-quality/observability.md).
 *
 * Content never reaches the log: resume text, prompts, completions, emails, tokens and
 * cookies are redacted here, and call sites pass ids and metrics only.
 */
const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
  "email",
  "*.email",
  "password",
  "*.password",
  "token",
  "*.token",
  "content",
  "*.content",
  "prompt",
  "*.prompt",
  "resumeText",
  "*.resumeText",
  "jobDescription",
  "*.jobDescription",
];

export const logger = pino({
  // Read NODE_ENV directly: logging must work before (and without) validated configuration,
  // otherwise importing a module at build time can fail the build.
  level: process.env.NODE_ENV === "production" ? "info" : "debug",
  base: { service: "job-hunter" },
  redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => ({ level: label }),
  },
});

export type Logger = typeof logger;

/** Child logger bound to a request id, so one request can be followed end to end. */
export function requestLogger(requestId: string, userId?: string): Logger {
  return logger.child({ requestId, ...(userId ? { userId } : {}) });
}
