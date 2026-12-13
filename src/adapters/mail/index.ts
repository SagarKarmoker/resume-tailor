import { LogMailer } from "@/adapters/mail/log-mailer";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import type { Mailer } from "@/ports/mailer";

export type MailTransport = "log" | "smtp" | "api";

let cachedLogMailer: Mailer | undefined;

/**
 * Mailer factory (O-4). Only the log transport exists today: `smtp`/`api` throw a clear
 * "not configured" error so a misconfigured deployment fails loudly at the wiring site
 * instead of silently dropping verification/reset mail. The auth callbacks catch this and
 * fall back to the log mailer, so signup can never crash on mail configuration.
 */
export function getMailer(transport: MailTransport = serverEnv().MAILER_TRANSPORT): Mailer {
  if (transport === "log") {
    cachedLogMailer ??= new LogMailer();
    return cachedLogMailer;
  }
  throw new AppError(
    "INTERNAL",
    `Mail transport "${transport}" is not configured: the production provider is an open decision (O-4). Use MAILER_TRANSPORT=log until it is chosen.`,
  );
}

/** Test seam: drops the cached log mailer. */
export function resetMailer(): void {
  cachedLogMailer = undefined;
}
