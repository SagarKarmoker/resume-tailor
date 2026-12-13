import { describe, expect, it } from "vitest";

import { AppError, toPublicError } from "@/lib/errors";

/**
 * The error envelope is part of the public API contract, so its shape and the absence of
 * internal detail are asserted rather than assumed.
 */
describe("error envelope (api-contract.md)", () => {
  it("maps a known code to its documented status", () => {
    const { status, body } = toPublicError(
      new AppError("LIMIT_EXCEEDED", "Too many requests"),
      "req_abc12345",
    );

    expect(status).toBe(429);
    expect(body.error).toMatchObject({
      code: "LIMIT_EXCEEDED",
      message: "Too many requests",
      requestId: "req_abc12345",
    });
  });

  it("carries response headers such as Retry-After", () => {
    const { headers } = toPublicError(
      new AppError("LIMIT_EXCEEDED", "Too many requests", {
        headers: { "Retry-After": "6" },
      }),
      "req_abc12345",
    );

    expect(headers).toEqual({ "Retry-After": "6" });
  });

  it("hides unknown failures behind INTERNAL and never leaks the cause", () => {
    const { status, body } = toPublicError(
      new Error("mongodb://user:secret@host failed at line 42"),
      "req_abc12345",
    );

    expect(status).toBe(500);
    expect(body.error).toMatchObject({ code: "INTERNAL", requestId: "req_abc12345" });
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("keeps validation details for field-level feedback", () => {
    const { status, body } = toPublicError(
      new AppError("VALIDATION_FAILED", "Invalid resume payload", {
        details: [{ field: "label", reason: "too long" }],
      }),
      "req_abc12345",
    );

    expect(status).toBe(400);
    expect(body.error.details).toEqual([{ field: "label", reason: "too long" }]);
  });
});
