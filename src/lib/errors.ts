/**
 * Error taxonomy from docs/02-architecture/api-contract.md.
 *
 * Domain and application code signal failure with these codes; only the HTTP edge maps
 * them to status codes and user-facing copy, so messages stay consistent.
 */
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_FAILED"
  | "UNSUPPORTED_FORMAT"
  | "PARSE_FAILED"
  | "LIMIT_EXCEEDED"
  | "LIMIT_UNAVAILABLE"
  | "QUOTA_EXCEEDED"
  | "RUN_CONFLICT"
  | "MODEL_UNAVAILABLE"
  | "MODEL_OUTPUT_INVALID"
  | "RENDER_FAILED"
  | "ARTIFACT_CORRUPT"
  | "INTERNAL";

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  UNSUPPORTED_FORMAT: 415,
  PARSE_FAILED: 422,
  LIMIT_EXCEEDED: 429,
  LIMIT_UNAVAILABLE: 503,
  QUOTA_EXCEEDED: 409,
  RUN_CONFLICT: 409,
  MODEL_UNAVAILABLE: 503,
  MODEL_OUTPUT_INVALID: 502,
  RENDER_FAILED: 500,
  ARTIFACT_CORRUPT: 500,
  INTERNAL: 500,
};

export type ErrorDetail = { field: string; reason: string };

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: ErrorDetail[] | Record<string, unknown>;
  /** Extra response headers, e.g. Retry-After on a 429. */
  readonly headers?: Record<string, string>;

  constructor(
    code: ErrorCode,
    message: string,
    options?: {
      details?: ErrorDetail[] | Record<string, unknown>;
      headers?: Record<string, string>;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = options?.details;
    this.headers = options?.headers;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** Build the public payload. Never exposes stack traces, provider text, or internal causes. */
export function toPublicError(
  error: unknown,
  requestId: string,
): {
  status: number;
  headers?: Record<string, string>;
  body: { error: Record<string, unknown> };
} {
  if (isAppError(error)) {
    return {
      status: error.status,
      ...(error.headers ? { headers: error.headers } : {}),
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
          requestId,
        },
      },
    };
  }

  return {
    status: 500,
    body: {
      error: {
        code: "INTERNAL",
        message: "Something went wrong. Quote the request id when reporting it.",
        requestId,
      },
    },
  };
}
