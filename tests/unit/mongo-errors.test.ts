import { describe, expect, it } from "vitest";

import { isDuplicateKey } from "@/adapters/persistence/mongo/errors";

/**
 * Duplicate-key detection drives RUN_CONFLICT (R-46) and the unique-day usage upsert (R-83).
 * MongoDB reports it as driver error code 11000, which must not leak into the API.
 */
describe("mongo error mapping", () => {
  it("recognises the driver duplicate-key code", () => {
    expect(isDuplicateKey(Object.assign(new Error("E11000 duplicate key"), { code: 11000 }))).toBe(
      true,
    );
  });

  it("ignores unrelated failures", () => {
    expect(isDuplicateKey(new Error("connection reset"))).toBe(false);
    expect(isDuplicateKey(Object.assign(new Error("not authorised"), { code: 13 }))).toBe(false);
    expect(isDuplicateKey("E11000")).toBe(false);
    expect(isDuplicateKey(null)).toBe(false);
  });
});
