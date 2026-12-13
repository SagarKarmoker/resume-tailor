import { describe, expect, it, vi } from "vitest";

import { getMailer } from "@/adapters/mail";
import { LogMailer } from "@/adapters/mail/log-mailer";

/**
 * O-4 code side: the log transport is the only implemented provider. It must deliver
 * (resolve) without external services, and unconfigured transports must fail loudly with a
 * clear "not configured" error so deployment misconfiguration is visible, not silent.
 */
describe("LogMailer", () => {
  it("logs recipient, subject and url, and resolves", async () => {
    const info = vi.fn();
    const mailer = new LogMailer({ info });

    await expect(
      mailer.send({
        to: "user@example.com",
        subject: "Verify your email address",
        text: "Confirm: https://example.com/verify-email?token=abc",
        url: "https://example.com/verify-email?token=abc",
      }),
    ).resolves.toBeUndefined();

    expect(info).toHaveBeenCalledTimes(1);
    const [fields, message] = info.mock.calls[0] as [Record<string, unknown>, string];
    expect(fields).toMatchObject({
      to: "user@example.com",
      subject: "Verify your email address",
      url: "https://example.com/verify-email?token=abc",
    });
    expect(message).toContain("log transport");
  });

  it("logs without a url when the caller did not supply one", async () => {
    const info = vi.fn();
    const mailer = new LogMailer({ info });

    await mailer.send({ to: "user@example.com", subject: "Hi", text: "body" });

    const [fields] = info.mock.calls[0] as [Record<string, unknown>];
    expect(fields).toEqual({ to: "user@example.com", subject: "Hi" });
  });
});

describe("getMailer", () => {
  it("returns the log mailer for the log transport", async () => {
    const mailer = getMailer("log");
    expect(mailer).toBeInstanceOf(LogMailer);
    await expect(
      mailer.send({ to: "user@example.com", subject: "Hi", text: "body" }),
    ).resolves.toBeUndefined();
  });

  it.each(["smtp", "api"] as const)("throws a clear not-configured error for %s", (transport) => {
    expect(() => getMailer(transport)).toThrow(/not configured/);
    expect(() => getMailer(transport)).toThrow(/O-4/);
  });
});
