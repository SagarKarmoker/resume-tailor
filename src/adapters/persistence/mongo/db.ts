import { MongoClient } from "mongodb";
import mongo from "@prisma/orm-mongo/runtime";
import { contractFromJson } from "@prisma/orm-mongo/static";

import type { Contract } from "@prisma-contract/schema";
import schemaJson from "@prisma-contract/schema.json";

import { AppError } from "@/lib/errors";
import { isDuplicateKey } from "@/adapters/persistence/mongo/errors";

export { isDuplicateKey };
import { serverEnv } from "@/lib/env";

/**
 * Prisma 8 MongoDB runtime (ADR-0010).
 *
 * One process-wide client, created lazily so importing this module never needs configuration
 * (the Next build and unit tests import it through other modules). The `MongoClient` is ours,
 * not the ORM's: better-auth and multi-document transactions need the driver directly, and
 * `db.close()` must not tear down a client another component still uses.
 */
export const contract = contractFromJson<Contract>(schemaJson);

function databaseName(connection: string): string {
  try {
    const path = new URL(connection).pathname.replace(/^\//, "");
    if (path.length === 0) {
      throw new AppError("INTERNAL", "DATABASE_URL must include a database name");
    }
    return path;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("INTERNAL", "DATABASE_URL is not a valid connection string", {
      cause: error,
    });
  }
}

function createOrm(client: MongoClient, dbName: string) {
  return mongo({ contract, mongoClient: client, dbName });
}

export type MongoOrm = ReturnType<typeof createOrm>;

interface Bundle {
  client: MongoClient;
  orm: MongoOrm;
  dbName: string;
}

let bundle: Bundle | undefined;

export function mongoBundle(): Bundle {
  if (bundle === undefined) {
    const { DATABASE_URL } = serverEnv();
    const dbName = databaseName(DATABASE_URL);
    const client = new MongoClient(DATABASE_URL, {
      maxPoolSize: 10,
      minPoolSize: 0,
      retryWrites: true,
      appName: "resume-modifier",
    });
    bundle = { client, orm: createOrm(client, dbName), dbName };
  }
  return bundle;
}

export function getOrm(): MongoOrm {
  return mongoBundle().orm;
}

/** Native driver handle for better-auth, transactions and index management. */
export function getMongoClient(): MongoClient {
  return mongoBundle().client;
}

/** Readiness probe for /api/health. Never throws and never leaks the connection string. */
export async function pingMongo(): Promise<{ ok: boolean }> {
  try {
    await mongoBundle().client.db().command({ ping: 1 });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** Only for scripts and tests: the HTTP server keeps the client for the process lifetime. */
export async function closeMongo(): Promise<void> {
  if (bundle === undefined) return;
  const current = bundle;
  bundle = undefined;
  await current.client.close();
}
