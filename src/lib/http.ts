import { randomUUID } from "node:crypto";

import { AppError, toPublicError } from "@/lib/errors";
import { requestLogger } from "@/lib/logger";
import { recordRequest } from "@/lib/metrics";
import { getRateLimiter } from "@/adapters/limiter";
import { serverEnv } from "@/lib/env";
import type { RateLimitResult } from "@/ports/rate-limiter";

/**
 * HTTP edge helpers.
 *
 * Route handlers stay thin (docs/02-architecture/lld.md): they assign a request id, check
 * limits, call one use case, and map errors. Everything shared lives here so the error
 * envelope and rate-limit headers are identical on every route.
 */

export const REQUEST_ID_HEADER = "x-request-id";

export function resolveRequestId(request: Request): string {
  const incoming = request.headers.get(REQUEST_ID_HEADER);
  // Only accept ids we could have issued, so a client cannot forge log fields with junk.
  if (incoming && /^[A-Za-z0-9_-]{8,64}$/.test(incoming)) return incoming;
  return `req_${randomUUID().replaceAll("-", "")}`;
}

export function jsonOk<T>(data: T, init?: ResponseInit & { requestId?: string }): Response {
  const headers = new Headers(init?.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  if (init?.requestId) headers.set(REQUEST_ID_HEADER, init.requestId);
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function jsonError(error: unknown, requestId: string): Response {
  const { status, headers: extraHeaders, body } = toPublicError(error, requestId);
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      [REQUEST_ID_HEADER]: requestId,
      ...extraHeaders,
    },
  });
}

/** Headers required by R-80 so clients can back off without guessing. */
export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "RateLimit-Limit": String(result.limit),
    "RateLimit-Remaining": String(result.remaining),
    "RateLimit-Reset": String(result.resetSeconds),
  };
  if (!result.allowed) headers["Retry-After"] = String(Math.max(1, result.retryAfterSeconds));
  return headers;
}

export interface RateLimitOutcome {
  result: RateLimitResult;
  headers: Record<string, string>;
}

/**
 * Consume one token for an AI route. Fails closed when the limiter store is unreachable:
 * a broken limiter must not become an uncapped spend path (ADR-0006).
 */
export async function takeAiToken(userId: string): Promise<RateLimitOutcome> {
  const env = serverEnv();
  const limiter = getRateLimiter();

  let result: RateLimitResult;
  try {
    result = await limiter.consume(`ai:${userId}`, {
      limit: env.RATE_LIMIT_PER_MIN,
      windowSeconds: 60,
    });
  } catch (error) {
    throw new AppError(
      "LIMIT_UNAVAILABLE",
      "The request limit service is unavailable. Try again shortly.",
      {
        cause: error,
      },
    );
  }

  const headers = rateLimitHeaders(result);
  if (!result.allowed) {
    throw new AppError("LIMIT_EXCEEDED", "You have reached the request limit. Try again shortly.", {
      details: {
        limit: result.limit,
        windowSeconds: 60,
        retryAfterSeconds: result.retryAfterSeconds,
      },
      headers,
    });
  }

  return { result, headers };
}

/**
 * Wrap a route handler so every response carries a request id and every thrown error is
 * mapped once. `request.headers` stays readable for the handler.
 */
function requestPathname(request: Request): string {
  try {
    return new URL(request.url).pathname || "/";
  } catch {
    return "/";
  }
}

export function handler<Ctx>(
  fn: (request: Request, context: Ctx, requestId: string) => Promise<Response>,
): (request: Request, context: Ctx) => Promise<Response> {
  return async (request: Request, context: Ctx) => {
    const requestId = resolveRequestId(request);
    const log = requestLogger(requestId);
    const startedAt = Date.now();
    const path = requestPathname(request);

    try {
      const response = await fn(request, context, requestId);
      response.headers.set(REQUEST_ID_HEADER, requestId);
      const durationMs = Date.now() - startedAt;
      recordRequest({ method: request.method, path, status: response.status, durationMs });
      log.info(
        { method: request.method, status: response.status, durationMs },
        "request completed",
      );
      return response;
    } catch (error) {
      const response = jsonError(error, requestId);
      const code = error instanceof AppError ? error.code : "INTERNAL";
      const durationMs = Date.now() - startedAt;
      recordRequest({ method: request.method, path, status: response.status, durationMs });
      const fields = {
        method: request.method,
        status: response.status,
        code,
        durationMs,
      };
      if (response.status >= 500) {
        log.error(fields, "request failed");
      } else {
        log.warn(fields, "request failed");
      }
      return response;
    }
  };
}
