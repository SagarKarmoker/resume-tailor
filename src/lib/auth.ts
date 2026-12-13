import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { nextCookies } from "better-auth/next-js";

import { getMailer } from "@/adapters/mail";
import { LogMailer } from "@/adapters/mail/log-mailer";
import { getMongoClient, mongoBundle } from "@/adapters/persistence/mongo/db";
import { serverEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { Mailer, MailMessage } from "@/ports/mailer";

/**
 * better-auth server instance (ADR-0007: email + password only).
 *
 * Built lazily so importing this module never needs configuration (Next collects route data at
 * build time). The adapter receives the same `MongoClient` the ORM uses, so auth and application
 * documents share one pool; better-auth creates its own collections and indexes on first use.
 */
type Auth = ReturnType<typeof buildAuth>;

let instance: Auth | undefined;

function buildAuth() {
  const env = serverEnv();
  const client = getMongoClient();

  // Mail transport (O-4): an `smtp` selection without `SMTP_URL` (or the not-yet-chosen
  // `api` provider) makes `getMailer` throw, so fall back to the log mailer with a loud boot
  // warning instead of failing auth construction — verification/reset mail must still be
  // observable in dev. Send failures are likewise swallowed by `sendAuthMail` below.
  let mailer: Mailer;
  try {
    mailer = getMailer(env.MAILER_TRANSPORT);
  } catch (error) {
    logger.warn(
      { err: error, transport: env.MAILER_TRANSPORT },
      "Mail transport unavailable; falling back to the log mailer",
    );
    mailer = new LogMailer();
  }

  // Auth mail must never crash signup or password reset: delivery failures are logged and
  // swallowed, because the account/token already exists by the time the callback runs.
  const sendAuthMail = async (message: MailMessage): Promise<void> => {
    try {
      await mailer.send(message);
    } catch (error) {
      logger.error(
        { err: error, to: message.to, subject: message.subject },
        "Failed to send auth email",
      );
    }
  };

  // Verification is enforced only when BOTH the feature flag and the auth requirement are on;
  // with either off (the default) signup/sign-in behave exactly as before.
  const requireEmailVerification =
    env.FEATURE_EMAIL_VERIFICATION === "true" && env.AUTH_REQUIRE_VERIFICATION === "true";

  return betterAuth({
    appName: "Resume Modifier",
    secret: env.AUTH_SECRET,
    baseURL: env.APP_URL,
    trustedOrigins: [env.APP_URL],
    database: mongodbAdapter(client.db(mongoBundle().dbName), { client }),
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) =>
        sendAuthMail({
          to: user.email,
          subject: "Verify your email address",
          text: `Welcome to Resume Modifier. Confirm your email address to finish setting up your account:\n\n${url}\n\nIf you did not create this account, you can ignore this email.`,
          url,
        }),
      sendOnSignUp: requireEmailVerification,
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification,
      sendResetPassword: async ({ user, url }) =>
        sendAuthMail({
          to: user.email,
          subject: "Reset your password",
          text: `We received a request to reset your Resume Modifier password:\n\n${url}\n\nIf you did not request this, you can ignore this email — your password will not change.`,
          url,
        }),
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: {
      // 7-day rolling session: active users stay signed in, idle sessions expire (R-02).
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      // Built-in per-IP limits cover credential stuffing (R-06) on a single VPS. The shared Redis
      // limiter adds per-email accounting once the auth limits story lands.
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
      },
    },
    advanced: {
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: env.NODE_ENV === "production",
      },
    },
    plugins: [nextCookies()],
  });
}

export function getAuth(): Auth {
  instance ??= buildAuth();
  return instance;
}

/** Test seam: drops the cached instance after environment changes. */
export function resetAuth(): void {
  instance = undefined;
}
