import { ObjectId } from "mongodb";
import { getCookies } from "better-auth/cookies";

import { getBlobStore } from "@/adapters/blob";
import { MongoChatRepository } from "@/adapters/persistence/mongo/chat-repository";
import { getMongoClient, mongoBundle } from "@/adapters/persistence/mongo/db";
import { MongoJobDescriptionRepository } from "@/adapters/persistence/mongo/job-description-repository";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoRunLockRepository } from "@/adapters/persistence/mongo/run-lock-repository";
import {
  MongoRunRepository,
  MongoVersionRepository,
} from "@/adapters/persistence/mongo/run-repository";
import { MongoUsageRepository } from "@/adapters/persistence/mongo/usage-repository";
import {
  deleteAccount,
  purgeExpiredDeletions,
  retentionCutoff,
  type DeleteAccountDeps,
} from "@/application/account/delete-account";
import { serverEnv } from "@/lib/env";
import { handler, jsonOk } from "@/lib/http";
import { isObjectIdHex } from "@/lib/ids";
import { requestLogger } from "@/lib/logger";
import { requireUser } from "@/lib/session";
import { getAuth } from "@/lib/auth";

/**
 * The caller's own account (US-05, R-08): `GET` returns the session identity, `DELETE`
 * permanently deletes the account and all of its data. The user id always comes from the
 * session, never the request — a user can only ever delete themselves.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Removes the better-auth documents for a user through the native driver.
 *
 * Chosen over `auth.api.deleteUser` deliberately: that endpoint demands a fresh session or
 * the account password and is keyed to the caller's request headers, which makes it brittle
 * as the final step of a purge (a stale session would fail after the data is already gone).
 * The native delete is idempotent, deterministic, and covers every auth collection.
 */
async function deleteAuthUser(userId: string): Promise<void> {
  const db = getMongoClient().db(mongoBundle().dbName);
  const oid = isObjectIdHex(userId) ? new ObjectId(userId) : undefined;
  // better-auth's Mongo adapter stores ids as ObjectIds; tolerate the string form too.
  const idValues: Array<ObjectId | string> = oid !== undefined ? [oid, userId] : [userId];

  await db.collection("session").deleteMany({ userId: { $in: idValues } });
  await db.collection("account").deleteMany({ userId: { $in: idValues } });
  // Verification rows carry the user id as `value` (reset/delete tokens), not a userId field.
  const valueIds: Array<ObjectId | string> = oid !== undefined ? [oid, userId] : [userId];
  await db.collection("verification").deleteMany({ value: { $in: valueIds } });
  await db.collection<{ _id: ObjectId | string }>("user").deleteMany({ _id: { $in: idValues } });
}

function buildDeps(log: ReturnType<typeof requestLogger>): DeleteAccountDeps {
  return {
    resumes: new MongoResumeRepository(),
    versions: new MongoVersionRepository(),
    runs: new MongoRunRepository(),
    locks: new MongoRunLockRepository(),
    chats: new MongoChatRepository(),
    jobDescriptions: new MongoJobDescriptionRepository(),
    usage: new MongoUsageRepository(),
    blobStore: getBlobStore(),
    now: () => new Date(),
    retentionDays: serverEnv().RETENTION_DAYS,
    deleteAuthUser,
    onBlobDeleteError: (key, error) =>
      log.warn({ err: error, key }, "Failed to delete blob during account purge; continuing"),
  };
}

/** Expired-session cookies for the response, derived from the live auth configuration. */
function expiredSessionCookies(): string[] {
  const cookies = getCookies(getAuth().options);
  const entries = [cookies.sessionToken, cookies.sessionData, cookies.dontRememberToken];
  const headers: string[] = [];
  for (const entry of entries) {
    if (!entry?.name) continue;
    const { name, attributes } = entry;
    const parts = [
      `${name}=`,
      `Path=${attributes.path ?? "/"}`,
      "Max-Age=0",
      "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    ];
    if (attributes.domain) parts.push(`Domain=${attributes.domain}`);
    if (attributes.httpOnly) parts.push("HttpOnly");
    if (attributes.secure) parts.push("Secure");
    headers.push(parts.join("; "));
  }
  return headers;
}

export const GET = handler(async (_request, _context, requestId) => {
  const user = await requireUser();
  return jsonOk({ id: user.id, email: user.email, name: user.name }, { requestId });
});

export const DELETE = handler(async (_request, _context, requestId) => {
  const user = await requireUser();
  const log = requestLogger(requestId, user.id);
  const deps = buildDeps(log);

  // Best-effort janitor pass: hard-purge retention-expired deletions from earlier requests.
  // A failure here never blocks the caller's own deletion.
  if (deps.retentionDays > 0) {
    try {
      const summary = await purgeExpiredDeletions(deps, retentionCutoff(deps.retentionDays));
      if (summary.resumes > 0) log.info({ summary }, "Purged expired account deletions");
    } catch (error) {
      log.warn({ err: error }, "Expired-deletion purge failed; continuing with account deletion");
    }
  }

  const result = await deleteAccount(deps, user.id);
  log.info({ mode: result.mode, summary: result.summary, userId: user.id }, "Account deleted");

  // The auth rows are gone server-side, so any leftover cookie is inert; still expire the
  // session cookies so the browser drops them immediately.
  const headers = new Headers();
  for (const cookie of expiredSessionCookies()) headers.append("set-cookie", cookie);

  return jsonOk(
    { deleted: true, mode: result.mode, summary: result.summary },
    { requestId, headers },
  );
});
