import type { BlobStore } from "@/ports/blob-store";
import type { ChatRepository } from "@/ports/chat-repository";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { RunLockRepository } from "@/ports/run-lock-repository";
import type { RunRepository, VersionRepository } from "@/ports/run-repository";
import type { UsageRepository } from "@/ports/usage-repository";

/**
 * Account deletion (US-05, R-08, NFR-09).
 *
 * Retention is governed by `RETENTION_DAYS` (open decision O-9):
 * - `0` — immediate purge: blobs are deleted best-effort, every repository row for the user
 *   is hard-deleted, run locks released, and finally the auth user is removed.
 * - `> 0` — the account closes now (resumes soft-deleted, auth user removed) but blobs and
 *   repository rows are retained until `purgeExpiredDeletions` runs past the window.
 *
 * Blob deletion is best-effort per key: one failing delete never aborts the purge, because
 * orphaned bytes are recoverable by a later sweep while a half-deleted account is not.
 * The auth user is deleted last in both modes, so a failure mid-purge can be retried.
 */
export interface DeleteAccountDeps {
  resumes: ResumeRepository;
  versions: VersionRepository;
  runs: RunRepository;
  locks: RunLockRepository;
  chats: ChatRepository;
  /** Optional until every wiring provides it; when present, saved job descriptions are purged too. */
  jobDescriptions?: { deleteForUser(userId: string): Promise<unknown> };
  usage: UsageRepository;
  blobStore: BlobStore;
  now?: () => Date;
  retentionDays: number;
  deleteAuthUser: (userId: string) => Promise<void>;
  /** Called for each blob whose deletion failed; the purge continues regardless. */
  onBlobDeleteError?: (key: string, error: unknown) => void;
}

export interface DeleteSummary {
  resumes: number;
  versions: number;
  runs: number;
  threads: number;
  messages: number;
  /** Saved job descriptions deleted; absent when no JD repository was wired. */
  jobDescriptions?: number;
  blobsDeleted: number;
  blobsFailed: number;
}

export interface DeleteAccountResult {
  mode: "purged" | "softDeleted";
  summary: DeleteSummary;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function emptySummary(): DeleteSummary {
  return {
    resumes: 0,
    versions: 0,
    runs: 0,
    threads: 0,
    messages: 0,
    blobsDeleted: 0,
    blobsFailed: 0,
  };
}

async function deleteBlobsBestEffort(
  deps: DeleteAccountDeps,
  keys: Iterable<string>,
  summary: DeleteSummary,
): Promise<void> {
  const unique = [...new Set(keys)];
  for (const key of unique) {
    try {
      await deps.blobStore.delete(key);
      summary.blobsDeleted += 1;
    } catch (error) {
      summary.blobsFailed += 1;
      deps.onBlobDeleteError?.(key, error);
    }
  }
}

/**
 * Hard-purges one user's data: blobs first (best-effort), then versions, runs, chats, usage,
 * locks and resumes, and finally the auth user. Counts come from the repository deletes, and
 * any rows the collect step saw but a concurrent writer added are still removed because the
 * deletes are user-scoped.
 */
async function purgeUserData(
  deps: DeleteAccountDeps,
  userId: string,
  summary: DeleteSummary,
): Promise<void> {
  const resumes = await deps.resumes.listForUserIncludingDeleted(userId);
  const versions = await deps.versions.listForUser(userId);
  await deleteBlobsBestEffort(
    deps,
    [...resumes.map((resume) => resume.source.key), ...versions.map((version) => version.blobKey)],
    summary,
  );

  summary.versions += (await deps.versions.deleteForUser(userId)).length;
  summary.runs += (await deps.runs.deleteForUser(userId)).length;
  const chats = await deps.chats.deleteForUser(userId);
  summary.threads += chats.threads.length;
  summary.messages += chats.messages.length;
  if (deps.jobDescriptions !== undefined) {
    const deleted = await deps.jobDescriptions.deleteForUser(userId);
    // The Mongo adapter returns the deleted rows; tolerate a bare count from other adapters.
    summary.jobDescriptions =
      (summary.jobDescriptions ?? 0) + (Array.isArray(deleted) ? deleted.length : 0);
  }
  await deps.usage.deleteForUser(userId);
  await deps.locks.deleteForResumes(resumes.map((resume) => resume.id));
  summary.resumes += (await deps.resumes.deleteForUser(userId)).length;

  await deps.deleteAuthUser(userId);
}

/** Deletes a user account and all of its data, honoring the configured retention window. */
export async function deleteAccount(
  deps: DeleteAccountDeps,
  userId: string,
): Promise<DeleteAccountResult> {
  const summary = emptySummary();

  if (deps.retentionDays > 0) {
    const when = (deps.now ?? (() => new Date()))();
    const softDeleted = await deps.resumes.softDeleteForUser(userId, when);
    summary.resumes = softDeleted.length;
    // The account closes immediately; the retained rows/blobs are purged later by
    // `purgeExpiredDeletions`. No new data can appear under this user id afterwards
    // (a fresh signup gets a fresh id), which is what makes the user-scoped purge safe then.
    await deps.deleteAuthUser(userId);
    return { mode: "softDeleted", summary };
  }

  await purgeUserData(deps, userId, summary);
  return { mode: "purged", summary };
}

/**
 * Hard-purges data retained by the retention path once it is older than `cutoff`
 * (typically `now - RETENTION_DAYS`). Precondition: each affected user's auth account was
 * already deleted by `deleteAccount`, so no live data can exist under those user ids and
 * user-scoped deletes cannot touch a resumable account.
 */
export async function purgeExpiredDeletions(
  deps: DeleteAccountDeps,
  cutoff: Date,
): Promise<DeleteSummary> {
  const summary = emptySummary();
  const expired = await deps.resumes.listSoftDeletedOlderThan(cutoff);
  const userIds = [...new Set(expired.map((resume) => resume.userId))];
  for (const userId of userIds) {
    await purgeUserData(deps, userId, summary);
  }
  return summary;
}

/** Convenience cutoff for the retention purger: `now` minus the configured window. */
export function retentionCutoff(retentionDays: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - retentionDays * DAY_MS);
}
