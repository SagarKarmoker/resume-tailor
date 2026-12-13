/**
 * Single-run guard (R-46).
 *
 * Acquiring the lock is an insert into `run_locks` whose `_id` is `${resumeId}:active`, so the
 * database's primary key enforces one active run per resume without a partial unique index.
 */
export interface RunLock {
  resumeId: string;
  runId: string;
  ttlSeconds: number;
}

export interface RunLockRepository {
  /** Returns false when another run already holds the lock. */
  acquire(lock: RunLock): Promise<boolean>;
  release(resumeId: string): Promise<void>;
  /** Removes expired locks; called before acquiring and by the cleanup job. */
  purgeExpired(now: Date): Promise<number>;
  /** Removes any locks held for the given resumes; returns how many were removed (US-05). */
  deleteForResumes(resumeIds: string[]): Promise<number>;
}
