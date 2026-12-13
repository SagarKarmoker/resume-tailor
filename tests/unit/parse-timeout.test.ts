import { describe, expect, it } from "vitest";

import { withParseTimeout } from "@/adapters/parse";
import { AppError } from "@/lib/errors";

/**
 * TC-PARSE-01 (R-18): a parse that outlives its deadline fails fast with PARSE_FAILED instead
 * of holding the request, and its late settlement cannot leak an unhandled rejection.
 */
describe("withParseTimeout", () => {
  it("resolves with the parse result when it finishes inside the deadline", async () => {
    const result = await withParseTimeout(async () => "parsed", 1_000);

    expect(result).toBe("parsed");
  });

  it("rejects with PARSE_FAILED when the parse is too slow", async () => {
    const slow = () =>
      new Promise<string>((resolve) => {
        setTimeout(() => resolve("too late"), 60);
      });

    await expect(withParseTimeout(slow, 5)).rejects.toMatchObject({
      code: "PARSE_FAILED",
      message: expect.stringContaining("timed out"),
    });
  });

  it("propagates an underlying parse failure that beats the deadline", async () => {
    const failing = async () => {
      throw new AppError("PARSE_FAILED", "not a real resume");
    };

    await expect(withParseTimeout(failing, 1_000)).rejects.toMatchObject({
      code: "PARSE_FAILED",
      message: "not a real resume",
    });
  });

  it("does not leak an unhandled rejection when a timed-out parse later fails", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", listener);

    try {
      const lateFailure = () =>
        new Promise<string>((_resolve, reject) => {
          setTimeout(() => reject(new Error("late boom")), 30);
        });

      await expect(withParseTimeout(lateFailure, 5)).rejects.toMatchObject({
        code: "PARSE_FAILED",
      });

      // Give the underlying promise time to reject after the race was lost.
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });
});
