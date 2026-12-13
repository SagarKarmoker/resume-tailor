import { describe, expect, it, vi } from "vitest";

import {
  deleteAccount,
  purgeExpiredDeletions,
  retentionCutoff,
  type DeleteAccountDeps,
} from "@/application/account/delete-account";
import type { ResumeRecord } from "@/domain/resume/types";
import type { BlobStore } from "@/ports/blob-store";
import type { ChatMessageRecord, ChatRepository, ChatThreadRecord } from "@/ports/chat-repository";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { RunLockRepository } from "@/ports/run-lock-repository";
import type {
  ResumeVersionRecord,
  RunRepository,
  TailoringRunRecord,
  VersionRepository,
} from "@/ports/run-repository";
import type { UsageDailyRecord, UsageRepository } from "@/ports/usage-repository";

/**
 * US-05 / R-08 / NFR-09: in-memory fakes mirror the Mongo adapters' semantics (user-scoped
 * deletes returning the pre-delete rows, soft-delete via `deletedAt`) so both retention modes
 * are exercised without a database.
 */
const USER_ID = "64b7f9f0c2a4e1a0f0a1b2e1";
const OTHER_USER_ID = "64b7f9f0c2a4e1a0f0a1b2e2";
const T0 = new Date("2026-12-13T10:00:00.000Z");

function resumeRecord(id: string, userId: string, deletedAt?: Date): ResumeRecord {
  return {
    id,
    userId,
    label: "My CV",
    format: "docx",
    fidelity: "high",
    status: deletedAt ? "archived" : "ready",
    source: {
      key: `u/${userId}/r/${id}/source.docx`,
      sha256: "abc",
      bytes: 100,
      filename: "cv.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    },
    sectionCount: 3,
    blockCount: 10,
    createdAt: T0,
    updatedAt: T0,
    ...(deletedAt ? { deletedAt } : {}),
  };
}

class FakeResumeRepository implements ResumeRepository {
  readonly rows = new Map<string, ResumeRecord>();

  seed(record: ResumeRecord): void {
    this.rows.set(record.id, { ...record });
  }

  async create(): Promise<ResumeRecord> {
    throw new Error("not used");
  }
  async findByUserAndId(userId: string, id: string): Promise<ResumeRecord | undefined> {
    const row = this.rows.get(id);
    return row?.userId === userId ? { ...row } : undefined;
  }
  async listForUser(userId: string): Promise<ResumeRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.userId === userId && row.deletedAt === undefined)
      .map((row) => ({ ...row }));
  }
  async updateStatus(): Promise<void> {
    throw new Error("not used");
  }
  async softDelete(): Promise<void> {
    throw new Error("not used");
  }
  async listForUserIncludingDeleted(userId: string): Promise<ResumeRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.userId === userId)
      .map((row) => ({ ...row }));
  }
  async softDeleteForUser(userId: string, when: Date): Promise<ResumeRecord[]> {
    const affected: ResumeRecord[] = [];
    for (const row of this.rows.values()) {
      if (row.userId !== userId || row.deletedAt !== undefined) continue;
      const updated = { ...row, status: "archived" as const, deletedAt: when, updatedAt: when };
      this.rows.set(row.id, updated);
      affected.push({ ...updated });
    }
    return affected;
  }
  async listSoftDeletedOlderThan(cutoff: Date): Promise<ResumeRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.deletedAt !== undefined && row.deletedAt.getTime() < cutoff.getTime())
      .map((row) => ({ ...row }));
  }
  async deleteForUser(userId: string): Promise<ResumeRecord[]> {
    const deleted = [...this.rows.values()].filter((row) => row.userId === userId);
    for (const row of deleted) this.rows.delete(row.id);
    return deleted.map((row) => ({ ...row }));
  }
}

class FakeVersionRepository implements VersionRepository {
  readonly rows = new Map<string, ResumeVersionRecord>();

  seed(record: ResumeVersionRecord): void {
    this.rows.set(record.id, { ...record });
  }
  async create(): Promise<ResumeVersionRecord> {
    throw new Error("not used");
  }
  async findForUser(userId: string, id: string): Promise<ResumeVersionRecord | undefined> {
    const row = this.rows.get(id);
    return row?.userId === userId ? { ...row } : undefined;
  }
  async listForResume(userId: string, resumeId: string): Promise<ResumeVersionRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.userId === userId && row.resumeId === resumeId)
      .map((row) => ({ ...row }));
  }
  async listForUser(userId: string): Promise<ResumeVersionRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.userId === userId)
      .map((row) => ({ ...row }));
  }
  async deleteForUser(userId: string): Promise<ResumeVersionRecord[]> {
    const deleted = [...this.rows.values()].filter((row) => row.userId === userId);
    for (const row of deleted) this.rows.delete(row.id);
    return deleted.map((row) => ({ ...row }));
  }
}

class FakeRunRepository implements RunRepository {
  readonly rows = new Map<string, TailoringRunRecord>();

  seed(record: TailoringRunRecord): void {
    this.rows.set(record.id, { ...record });
  }
  async create(): Promise<TailoringRunRecord> {
    throw new Error("not used");
  }
  async findForUser(): Promise<TailoringRunRecord | undefined> {
    return undefined;
  }
  async listForResume(): Promise<TailoringRunRecord[]> {
    return [];
  }
  async findLatestCompletedForResume(): Promise<TailoringRunRecord | undefined> {
    return undefined;
  }
  async findByIdempotencyKey(): Promise<TailoringRunRecord | undefined> {
    return undefined;
  }
  async markRunning(): Promise<void> {
    throw new Error("not used");
  }
  async markCompleted(): Promise<void> {
    throw new Error("not used");
  }
  async markFailed(): Promise<void> {
    throw new Error("not used");
  }
  async deleteForUser(userId: string): Promise<TailoringRunRecord[]> {
    const deleted = [...this.rows.values()].filter((row) => row.userId === userId);
    for (const row of deleted) this.rows.delete(row.id);
    return deleted.map((row) => ({ ...row }));
  }
}

class FakeChatRepository implements ChatRepository {
  readonly threads = new Map<string, ChatThreadRecord>();
  readonly messages = new Map<string, ChatMessageRecord>();

  seedThread(record: ChatThreadRecord): void {
    this.threads.set(record.id, { ...record });
  }
  seedMessage(record: ChatMessageRecord): void {
    this.messages.set(record.id, { ...record });
  }
  async createThread(): Promise<ChatThreadRecord> {
    throw new Error("not used");
  }
  async findThreadForUser(): Promise<ChatThreadRecord | undefined> {
    return undefined;
  }
  async findLatestThreadForUser(): Promise<ChatThreadRecord | undefined> {
    return undefined;
  }
  async appendMessage(): Promise<ChatMessageRecord> {
    throw new Error("not used");
  }
  async listMessages(): Promise<ChatMessageRecord[]> {
    return [];
  }
  async touchThread(): Promise<void> {
    throw new Error("not used");
  }
  async deleteForUser(
    userId: string,
  ): Promise<{ threads: ChatThreadRecord[]; messages: ChatMessageRecord[] }> {
    const threads = [...this.threads.values()].filter((row) => row.userId === userId);
    const messages = [...this.messages.values()].filter((row) => row.userId === userId);
    for (const row of threads) this.threads.delete(row.id);
    for (const row of messages) this.messages.delete(row.id);
    return { threads, messages };
  }
}

class FakeUsageRepository implements UsageRepository {
  readonly rows = new Map<string, UsageDailyRecord>();

  seed(record: UsageDailyRecord): void {
    this.rows.set(`${record.userId}:${record.day}`, { ...record });
  }
  async getDaily(): Promise<UsageDailyRecord | undefined> {
    return undefined;
  }
  async increment(): Promise<UsageDailyRecord> {
    throw new Error("not used");
  }
  async sumSince(): Promise<{
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    aiRequests: number;
  }> {
    return { tokensIn: 0, tokensOut: 0, costUsd: 0, aiRequests: 0 };
  }
  async deleteForUser(userId: string): Promise<number> {
    let count = 0;
    for (const [key, row] of [...this.rows.entries()]) {
      if (row.userId !== userId) continue;
      this.rows.delete(key);
      count += 1;
    }
    return count;
  }
}

class FakeRunLockRepository implements RunLockRepository {
  readonly locks = new Set<string>();

  async acquire(): Promise<boolean> {
    return true;
  }
  async release(): Promise<void> {
    return undefined;
  }
  async purgeExpired(): Promise<number> {
    return 0;
  }
  async deleteForResumes(resumeIds: string[]): Promise<number> {
    let count = 0;
    for (const resumeId of resumeIds) {
      if (this.locks.delete(resumeId)) count += 1;
    }
    return count;
  }
}

class FakeBlobStore implements BlobStore {
  readonly keys = new Set<string>();
  readonly failKeys = new Set<string>();

  async put(): Promise<never> {
    throw new Error("not used");
  }
  async get(): Promise<Uint8Array> {
    throw new Error("not used");
  }
  async delete(key: string): Promise<void> {
    if (this.failKeys.has(key)) throw new Error(`blob delete failed: ${key}`);
    this.keys.delete(key);
  }
  async exists(key: string): Promise<boolean> {
    return this.keys.has(key);
  }
  async health(): Promise<{ ok: boolean }> {
    return { ok: true };
  }
}

interface Harness {
  deps: DeleteAccountDeps;
  resumes: FakeResumeRepository;
  versions: FakeVersionRepository;
  runs: FakeRunRepository;
  chats: FakeChatRepository;
  usage: FakeUsageRepository;
  locks: FakeRunLockRepository;
  blobStore: FakeBlobStore;
  deleteAuthUser: ReturnType<typeof vi.fn<(userId: string) => Promise<void>>>;
  blobErrors: string[];
  setNow: (when: Date) => void;
}

function buildHarness(retentionDays: number): Harness {
  const resumes = new FakeResumeRepository();
  const versions = new FakeVersionRepository();
  const runs = new FakeRunRepository();
  const chats = new FakeChatRepository();
  const usage = new FakeUsageRepository();
  const locks = new FakeRunLockRepository();
  const blobStore = new FakeBlobStore();
  const blobErrors: string[] = [];
  let now = T0;

  resumes.seed(resumeRecord("r1", USER_ID));
  resumes.seed(resumeRecord("r2", USER_ID));
  resumes.seed(resumeRecord("r-other", OTHER_USER_ID));
  for (const id of ["v1", "v2", "v3"]) {
    versions.seed({
      id,
      resumeId: id === "v3" ? "r2" : "r1",
      userId: USER_ID,
      label: "tailored",
      format: "docx",
      fidelity: "high",
      blobKey: `u/${USER_ID}/r/x/${id}.docx`,
      sha256: "def",
      bytes: 10,
      createdAt: T0,
    });
  }
  runs.seed({
    id: "run1",
    resumeId: "r1",
    userId: USER_ID,
    status: "completed",
    jobDescription: "job",
    model: "m",
    promptVersion: "1",
    attempts: 1,
    tokensIn: 1,
    tokensOut: 1,
    costUsd: 0,
    repairPasses: 0,
    createdAt: T0,
  });
  chats.seedThread({
    id: "t1",
    resumeId: "r1",
    userId: USER_ID,
    title: "chat",
    createdAt: T0,
    updatedAt: T0,
  });
  chats.seedMessage({
    id: "m1",
    threadId: "t1",
    userId: USER_ID,
    role: "user",
    content: "hi",
    createdAt: T0,
  });
  chats.seedMessage({
    id: "m2",
    threadId: "t1",
    userId: USER_ID,
    role: "assistant",
    content: "hello",
    createdAt: T0,
  });
  usage.seed({
    userId: USER_ID,
    day: "2026-12-13",
    uploads: 1,
    runs: 1,
    aiRequests: 1,
    tokensIn: 1,
    tokensOut: 1,
    costUsd: 0,
  });
  locks.locks.add("r1");

  for (const row of resumes.rows.values()) blobStore.keys.add(row.source.key);
  for (const row of versions.rows.values()) blobStore.keys.add(row.blobKey);

  const deleteAuthUser = vi.fn<(userId: string) => Promise<void>>(async () => undefined);

  const deps: DeleteAccountDeps = {
    resumes,
    versions,
    runs,
    locks,
    chats,
    usage,
    blobStore,
    now: () => now,
    retentionDays,
    deleteAuthUser,
    onBlobDeleteError: (key) => {
      blobErrors.push(key);
    },
  };

  return {
    deps,
    resumes,
    versions,
    runs,
    chats,
    usage,
    locks,
    blobStore,
    deleteAuthUser,
    blobErrors,
    setNow: (when) => {
      now = when;
    },
  };
}

describe("deleteAccount (immediate purge, RETENTION_DAYS=0)", () => {
  it("deletes blobs, every repository row and the auth user, and reports counts", async () => {
    const h = buildHarness(0);

    const result = await deleteAccount(h.deps, USER_ID);

    expect(result.mode).toBe("purged");
    expect(result.summary).toEqual({
      resumes: 2,
      versions: 3,
      runs: 1,
      threads: 1,
      messages: 2,
      blobsDeleted: 5,
      blobsFailed: 0,
    });
    expect(h.resumes.rows.has("r1")).toBe(false);
    expect(h.resumes.rows.has("r2")).toBe(false);
    expect(h.versions.rows.size).toBe(0);
    expect(h.runs.rows.size).toBe(0);
    expect(h.chats.threads.size).toBe(0);
    expect(h.chats.messages.size).toBe(0);
    expect(h.usage.rows.size).toBe(0);
    expect(h.locks.locks.has("r1")).toBe(false);
    // The other user's resume and blob are untouched.
    expect(h.resumes.rows.has("r-other")).toBe(true);
    expect(h.blobStore.keys.has(`u/${OTHER_USER_ID}/r/r-other/source.docx`)).toBe(true);
    expect(h.blobStore.keys.size).toBe(1);
    expect(h.deleteAuthUser).toHaveBeenCalledTimes(1);
    expect(h.deleteAuthUser).toHaveBeenCalledWith(USER_ID);
  });

  it("a failing blob delete does not abort the purge", async () => {
    const h = buildHarness(0);
    const failingKey = `u/${USER_ID}/r/r1/source.docx`;
    h.blobStore.failKeys.add(failingKey);

    const result = await deleteAccount(h.deps, USER_ID);

    expect(result.summary.blobsFailed).toBe(1);
    expect(result.summary.blobsDeleted).toBe(4);
    expect(h.blobErrors).toEqual([failingKey]);
    expect(h.blobStore.keys.has(failingKey)).toBe(true);
    expect(h.resumes.rows.has("r1")).toBe(false);
    expect(h.deleteAuthUser).toHaveBeenCalledWith(USER_ID);
  });
});

describe("deleteAccount (retention window, RETENTION_DAYS>0)", () => {
  it("soft-deletes resumes and closes the account without deleting blobs or rows", async () => {
    const h = buildHarness(30);

    const result = await deleteAccount(h.deps, USER_ID);

    expect(result.mode).toBe("softDeleted");
    expect(result.summary.resumes).toBe(2);
    expect(result.summary.blobsDeleted).toBe(0);
    expect(h.blobStore.keys.size).toBe(6);
    expect(h.versions.rows.size).toBe(3);
    expect(h.runs.rows.size).toBe(1);
    const r1 = h.resumes.rows.get("r1");
    expect(r1?.status).toBe("archived");
    expect(r1?.deletedAt?.getTime()).toBe(T0.getTime());
    // Soft-deleted resumes disappear from the library listing.
    expect(await h.resumes.listForUser(USER_ID)).toEqual([]);
    expect(h.deleteAuthUser).toHaveBeenCalledWith(USER_ID);
  });

  it("purgeExpiredDeletions hard-purges only once the retention window has passed", async () => {
    const h = buildHarness(30);
    await deleteAccount(h.deps, USER_ID);
    h.deleteAuthUser.mockClear();

    // Two days in: nothing is old enough yet.
    const early = await purgeExpiredDeletions(
      h.deps,
      retentionCutoff(30, new Date(T0.getTime() + 2 * 24 * 60 * 60 * 1000)),
    );
    expect(early.resumes).toBe(0);
    expect(h.resumes.rows.has("r1")).toBe(true);
    expect(h.blobStore.keys.size).toBe(6);

    // 31 days after the soft-delete: the retained data is purged.
    const later = new Date(T0.getTime() + 31 * 24 * 60 * 60 * 1000);
    h.setNow(later);
    const summary = await purgeExpiredDeletions(h.deps, retentionCutoff(30, later));

    expect(summary).toEqual({
      resumes: 2,
      versions: 3,
      runs: 1,
      threads: 1,
      messages: 2,
      blobsDeleted: 5,
      blobsFailed: 0,
    });
    expect(h.resumes.rows.has("r1")).toBe(false);
    expect(h.versions.rows.size).toBe(0);
    expect(h.blobStore.keys.size).toBe(1);
    expect(h.deleteAuthUser).toHaveBeenCalledWith(USER_ID);
  });
});
