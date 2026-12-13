/**
 * Artifact storage port (ADR-0008).
 *
 * Keys are opaque and caller-controlled (`u/{userId}/r/{resumeId}/source.docx`), so the
 * adapter is responsible for rejecting traversal and for making writes atomic. Implementations:
 * filesystem volume for the single-VPS MVP, object storage later without touching callers.
 */
export interface BlobRef {
  key: string;
  bytes: number;
  sha256: string;
  contentType: string;
}

export interface BlobStore {
  put(key: string, data: Uint8Array, options: { contentType: string }): Promise<BlobRef>;
  get(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** Readiness probe for /api/health. Never throws. */
  health(): Promise<{ ok: boolean }>;
}
