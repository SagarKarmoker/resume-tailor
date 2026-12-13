import { LogMailer } from "@/adapters/mail/log-mailer";
import { createSmtpMailerFromEnv } from "@/adapters/mail/smtp-mailer";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import type { Mailer } from "@/ports/mailer";

export type MailTransport = "log" | "smtp" | "api";

let cachedLogMailer: Mailer | undefined;
let cachedSmtpMailer: Mailer | undefined;
let cachedSmtpKey: string | undefined;

/**
 * Mailer factory (O-4). `log` is the development default; `smtp` builds a real SMTP mailer
 * from env (see `createSmtpMailerFromEnv`) and throws a clear "not configured" error when
 * `SMTP_URL` is absent; `api` (a provider-specific HTTP API) still throws that error because
 * the provider choice is open. The auth callbacks catch these throws and fall back to the
 * log mailer, so signup can never crash on mail configuration.
 *
 * `smtp` reads `process.env` directly rather than the validated `serverEnv()` cache: the
 * `SMTP_URL`/`MAIL_FROM` keys are being added to `env.ts` in parallel with the same names
 * and defaults, and reading the raw env keeps this adapter decoupled from that schema.
 * The SMTP mailer is cached per `SMTP_URL`/`MAIL_FROM` pair so a config change (or a test
 * mutating `process.env`) never reuses a stale transporter.
 */
export function getMailer(transport: MailTransport = serverEnv().MAILER_TRANSPORT): Mailer {
  if (transport === "log") {
    cachedLogMailer ??= new LogMailer();
    return cachedLogMailer;
  }
  if (transport === "smtp") {
    const key = `${process.env.SMTP_URL ?? ""}\0${process.env.MAIL_FROM ?? ""}`;
    if (cachedSmtpMailer === undefined || cachedSmtpKey !== key) {
      cachedSmtpMailer = createSmtpMailerFromEnv({
        SMTP_URL: process.env.SMTP_URL,
        MAIL_FROM: process.env.MAIL_FROM,
      });
      cachedSmtpKey = key;
    }
    return cachedSmtpMailer;
  }
  throw new AppError(
    "INTERNAL",
    `Mail transport "${transport}" is not configured: the production provider is an open decision (O-4). Use MAILER_TRANSPORT=log or smtp until it is chosen.`,
  );
}

/** Test seam: drops the cached mailers. */
export function resetMailer(): void {
  cachedLogMailer = undefined;
  cachedSmtpMailer = undefined;
  cachedSmtpKey = undefined;
}
