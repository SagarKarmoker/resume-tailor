import type { NewResume, ResumeRecord, ResumeStatus } from "@/domain/resume/types";

/**
 * Resume persistence port (R-15, R-17, R-07).
 *
 * Every user-scoped query takes `userId` so isolation cannot be forgotten at a call site,
 * and repositories never decide authorization: they filter.
 */
export interface ResumeRepository {
  create(input: NewResume): Promise<ResumeRecord>;
  findByUserAndId(userId: string, id: string): Promise<ResumeRecord | undefined>;
  listForUser(userId: string, options?: { limit?: number }): Promise<ResumeRecord[]>;
  updateStatus(
    userId: string,
    id: string,
    status: ResumeStatus,
    patch?: { sectionCount?: number; blockCount?: number; currentVersionId?: string },
  ): Promise<void>;
  softDelete(userId: string, id: string, when: Date): Promise<void>;
  /** Every resume for the user, including soft-deleted ones. Used by account deletion (US-05). */
  listForUserIncludingDeleted(userId: string): Promise<ResumeRecord[]>;
  /**
   * Soft-deletes every not-yet-deleted resume for the user (retention path, R-08) and returns
   * the affected rows as they were before the update.
   */
  softDeleteForUser(userId: string, when: Date): Promise<ResumeRecord[]>;
  /** Resumes whose `deletedAt` is older than `cutoff`, oldest first. Drives the retention purger. */
  listSoftDeletedOlderThan(cutoff: Date, limit?: number): Promise<ResumeRecord[]>;
  /**
   * Hard-deletes every resume for the user and returns the rows as they were before deletion,
   * so the caller can remove their blobs (US-05).
   */
  deleteForUser(userId: string): Promise<ResumeRecord[]>;
}
