import { describe, expect, it } from "vitest";

import { isContactText } from "@/domain/document/locked";

describe("identity contact detection", () => {
  it("locks genuine phone numbers", () => {
    expect(isContactText("+1 555 010 2030")).toBe(true);
    expect(isContactText("Call me at +1 (512) 555-0148 anytime")).toBe(true);
  });

  it("does not lock paragraphs whose years and metrics merely add up to many digits", () => {
    expect(
      isContactText("Acme Corp - Senior Engineer, 2021-2024. Reduced latency by 40 percent"),
    ).toBe(false);
    expect(isContactText("Backend Engineer (2019 - 2022)")).toBe(false);
  });
});
