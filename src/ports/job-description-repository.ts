/**
 * Saved job-description persistence port.
 *
 * A saved job description belongs to one user; every finder takes `userId` so isolation
 * cannot be forgotten at a call site. Records use hex-string ids and `Date`s exactly like
 * the run/resume repositories, so ObjectId never leaks into application code.
 */
export interface JobDescriptionRecord {
  id: string;
  userId: string;
  title?: string;
  company?: string;
  text: string;
  source: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewJobDescription {
  id: string;
  userId: string;
  title?: string;
  company?: string;
  text: string;
  source: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface JobDescriptionRepository {
  create(rec: NewJobDescription): Promise<JobDescriptionRecord>;
  listForUser(userId: string, limit?: number): Promise<JobDescriptionRecord[]>;
  findForUser(userId: string, id: string): Promise<JobDescriptionRecord | undefined>;
  /** Hard-deletes every saved job description for the user, returning the rows as they were. */
  deleteForUser(userId: string): Promise<JobDescriptionRecord[]>;
}
