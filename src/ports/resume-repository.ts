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
}
