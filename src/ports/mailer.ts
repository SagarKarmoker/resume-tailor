/**
 * Outbound mail port (R-03, R-04, open decision O-4).
 *
 * Auth flows (email verification, password reset) hand a fully built message to this port; the
 * adapter decides delivery. `url` is optional metadata for transports that render a link
 * button (the log transport includes it so local development mail stays clickable).
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  url?: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
