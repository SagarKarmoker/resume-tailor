import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getMailer, resetMailer } from "@/adapters/mail";
import {
  createSmtpMailerFromEnv,
  SmtpMailer,
  type SmtpTransportLike,
} from "@/adapters/mail/smtp-mailer";
import { AppError, isAppError } from "@/lib/errors";

/**
 * O-4 code side: the SMTP transport must hand a fully built message (from/to/subject/text,
 * with the action URL in the body) to the underlying transport, fail loudly when `SMTP_URL`
 * is missing, and surface delivery failures as `INTERNAL` AppErrors carrying the cause —
 * `sendAuthMail` in `src/lib/auth.ts` catches those, so signup never crashes on mail.
 */
describe("SmtpMailer", () => {
  it("captures from/to/subject/body including the url link line", async () => {
    const sendMail = vi.fn(async () => ({ messageId: "1" }));
    const transport: SmtpTransportLike = { sendMail };
    const mailer = new SmtpMailer({ transport, from: "no-reply@job-hunter.local" });

    await mailer.send({
      to: "user@example.com",
      subject: "Verify your email address",
      text: "Confirm your email address",
      url: "https://example.com/verify-email?token=abc",
    });

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith({
      from: "no-reply@job-hunter.local",
      to: "user@example.com",
      subject: "Verify your email address",
      text: "Confirm your email address\n\nhttps://example.com/verify-email?token=abc",
    });
  });

  it("does not duplicate the url when the body already contains it", async () => {
    const sendMail = vi.fn(async () => ({}));
    const mailer = new SmtpMailer({
      transport: { sendMail },
      from: "no-reply@job-hunter.local",
    });
    const url = "https://example.com/reset?token=xyz";
    const text = `Reset your password:\n\n${url}`;

    await mailer.send({ to: "user@example.com", subject: "Reset", text, url });

    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ text }));
  });

  it("sends the body unchanged when no url is supplied", async () => {
    const sendMail = vi.fn(async () => ({}));
    const mailer = new SmtpMailer({
      transport: { sendMail },
      from: "no-reply@job-hunter.local",
    });

    await mailer.send({ to: "user@example.com", subject: "Hi", text: "body" });

    expect(sendMail).toHaveBeenCalledWith({
      from: "no-reply@job-hunter.local",
      to: "user@example.com",
      subject: "Hi",
      text: "body",
    });
  });

  it("propagates transport rejections as an INTERNAL AppError with the cause", async () => {
    const failure = new Error("ECONNECTION refused");
    const sendMail = vi.fn(async () => {
      throw failure;
    });
    const mailer = new SmtpMailer({
      transport: { sendMail },
      from: "no-reply@job-hunter.local",
    });

    const error = await mailer
      .send({ to: "user@example.com", subject: "Hi", text: "body" })
      .catch((caught: unknown) => caught);

    expect(isAppError(error)).toBe(true);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("INTERNAL");
    expect((error as AppError).message).toBe("Mail delivery failed");
    expect((error as AppError).cause).toBe(failure);
  });
});

describe("createSmtpMailerFromEnv", () => {
  it("throws an INTERNAL not-configured error when SMTP_URL is missing", () => {
    const makeTransport = vi.fn(() => ({ sendMail: vi.fn(async () => ({})) }));

    expect(() => createSmtpMailerFromEnv({}, makeTransport)).toThrow(AppError);
    expect(() => createSmtpMailerFromEnv({}, makeTransport)).toThrow(/SMTP_URL is not configured/);
    expect(() => createSmtpMailerFromEnv({}, makeTransport)).toThrow(/O-4/);
    expect(makeTransport).not.toHaveBeenCalled();

    try {
      createSmtpMailerFromEnv({});
      expect.unreachable("missing SMTP_URL must throw");
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      expect((error as AppError).code).toBe("INTERNAL");
    }
  });

  it("passes SMTP_URL to the factory and defaults the from address", async () => {
    const sendMail = vi.fn(async () => ({}));
    const makeTransport = vi.fn(() => ({ sendMail }));
    const mailer = createSmtpMailerFromEnv(
      { SMTP_URL: "smtp://user:pass@smtp.example.com:587" },
      makeTransport,
    );

    expect(makeTransport).toHaveBeenCalledWith("smtp://user:pass@smtp.example.com:587");

    await mailer.send({ to: "user@example.com", subject: "Hi", text: "body" });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: "no-reply@job-hunter.local" }),
    );
  });

  it("uses MAIL_FROM when set", async () => {
    const sendMail = vi.fn(async () => ({}));
    const mailer = createSmtpMailerFromEnv(
      { SMTP_URL: "smtps://user:pass@smtp.example.com:465", MAIL_FROM: "from@example.com" },
      () => ({ sendMail }),
    );

    await mailer.send({ to: "user@example.com", subject: "Hi", text: "body" });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: "from@example.com" }));
  });
});

describe('getMailer("smtp")', () => {
  const originalSmtpUrl = process.env.SMTP_URL;
  const originalMailFrom = process.env.MAIL_FROM;

  beforeEach(() => {
    resetMailer();
  });

  afterEach(() => {
    if (originalSmtpUrl === undefined) {
      delete process.env.SMTP_URL;
    } else {
      process.env.SMTP_URL = originalSmtpUrl;
    }
    if (originalMailFrom === undefined) {
      delete process.env.MAIL_FROM;
    } else {
      process.env.MAIL_FROM = originalMailFrom;
    }
    resetMailer();
  });

  it("returns an SmtpMailer when SMTP_URL is set in the environment", () => {
    process.env.SMTP_URL = "smtp://user:pass@smtp.example.com:587";
    delete process.env.MAIL_FROM;

    const mailer = getMailer("smtp");

    expect(mailer).toBeInstanceOf(SmtpMailer);
  });

  it("throws a not-configured error when SMTP_URL is not set", () => {
    delete process.env.SMTP_URL;

    expect(() => getMailer("smtp")).toThrow(/SMTP_URL is not configured/);
    expect(() => getMailer("smtp")).toThrow(/O-4/);
  });

  it("caches per SMTP_URL so a changed URL yields a fresh mailer", () => {
    process.env.SMTP_URL = "smtp://user:pass@smtp.example.com:587";
    const first = getMailer("smtp");

    process.env.SMTP_URL = "smtps://user:pass@smtp.example.com:465";
    const second = getMailer("smtp");

    expect(second).toBeInstanceOf(SmtpMailer);
    expect(second).not.toBe(first);
  });
});
