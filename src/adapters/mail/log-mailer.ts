import type { Logger } from "@/lib/logger";
import { logger } from "@/lib/logger";
import type { Mailer, MailMessage } from "@/ports/mailer";

/**
 * Log mail transport (development default, O-4).
 *
 * Delivery is an info log line carrying recipient, subject and — when the caller supplied
 * one — the action URL, which is the entire point of a log transport in local development.
 * The message body is deliberately not logged beyond that link.
 */
export class LogMailer implements Mailer {
  readonly #log: Pick<Logger, "info">;

  constructor(log: Pick<Logger, "info"> = logger) {
    this.#log = log;
  }

  async send(message: MailMessage): Promise<void> {
    this.#log.info(
      {
        to: message.to,
        subject: message.subject,
        ...(message.url !== undefined ? { url: message.url } : {}),
      },
      "mail (log transport)",
    );
  }
}
