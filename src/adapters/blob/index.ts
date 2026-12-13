import { FilesystemBlobStore } from "@/adapters/blob/filesystem-blob-store";
import type { BlobStore } from "@/ports/blob-store";
import { serverEnv } from "@/lib/env";

let store: BlobStore | undefined;

/** One store per process; the root comes from validated configuration (ADR-0008). */
export function getBlobStore(): BlobStore {
  if (store === undefined) {
    store = new FilesystemBlobStore({ root: serverEnv().ARTIFACT_DIR });
  }
  return store;
}

/** Test seam: drops the cached instance so a new root can be picked up. */
export function resetBlobStore(): void {
  store = undefined;
}
