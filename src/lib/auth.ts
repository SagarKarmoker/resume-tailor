import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { nextCookies } from "better-auth/next-js";

import { getMongoClient, mongoBundle } from "@/adapters/persistence/mongo/db";
import { serverEnv } from "@/lib/env";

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

  return betterAuth({
    appName: "Resume Modifier",
    secret: env.AUTH_SECRET,
    baseURL: env.APP_URL,
    trustedOrigins: [env.APP_URL],
    database: mongodbAdapter(client.db(mongoBundle().dbName), { client }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: env.AUTH_REQUIRE_VERIFICATION === "true",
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
