import nodemailer from "nodemailer";

import { AppError } from "@/lib/errors";
import type { Mailer, MailMessage } from "@/ports/mailer";

/**
 * SMTP mail transport (O-4 code side).
 *
 * Delivery is delegated to a structural transport so tests can substitute a fake without a
 * server; a nodemailer `Transporter` satisfies this shape.
 */
export interface SmtpTransportLike {
  sendMail(message: { from: string; to: string; subject: string; text: string }): Promise<unknown>;
}

export class SmtpMailer implements Mailer {
  readonly #transport: SmtpTransportLike;
  readonly #from: string;

  constructor(options: { transport: SmtpTransportLike; from: string }) {
    this.#transport = options.transport;
    this.#from = options.from;
  }

  async send(message: MailMessage): Promise<void> {
    const text =
      message.url !== undefined && !message.text.includes(message.url)
        ? `${message.text}\n\n${message.url}`
        : message.text;
    try {
      await this.#transport.sendMail({
        from: this.#from,
        to: message.to,
        subject: message.subject,
        text,
      });
    } catch (error) {
      throw new AppError("INTERNAL", "Mail delivery failed", { cause: error });
    }
  }
}

type MakeTransport = (smtpUrl: string) => SmtpTransportLike;

/**
 * Default transport factory: nodemailer accepts a connection URL string directly.
 * `SMTP_URL` format: `smtp://user:pass@host:587` (STARTTLS, port 587) or
 * `smtps://user:pass@host:465` (implicit TLS, port 465).
 */
const defaultNodemailerFactory: MakeTransport = (smtpUrl) =>
  nodemailer.createTransport(smtpUrl) as unknown as SmtpTransportLike;

/**
 * Build an `SmtpMailer` from env. Throws a clear not-configured error when `SMTP_URL` is
 * absent so a misconfigured deployment fails loudly at the wiring site; the auth callbacks
 * catch this and fall back to the log mailer (see `src/lib/auth.ts`).
 */
export function createSmtpMailerFromEnv(
  env: { SMTP_URL?: string; MAIL_FROM?: string },
  makeTransport: MakeTransport = defaultNodemailerFactory,
): SmtpMailer {
  if (!env.SMTP_URL) {
    throw new AppError("INTERNAL", "SMTP_URL is not configured (O-4)");
  }
  return new SmtpMailer({
    transport: makeTransport(env.SMTP_URL),
    from: env.MAIL_FROM || "no-reply@job-hunter.local",
  });
}
