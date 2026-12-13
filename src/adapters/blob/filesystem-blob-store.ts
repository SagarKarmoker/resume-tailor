import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

import type { BlobRef, BlobStore } from "@/ports/blob-store";
import { AppError } from "@/lib/errors";

/**
 * Filesystem blob store for the single-VPS deployment (ADR-0008, O-6).
 *
 * Guarantees: keys are validated (no traversal, no absolute paths), writes are atomic
 * (temp file + rename), and every write returns a SHA-256 so an artifact can be verified
 * before it is served.
 */
const KEY = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,255}$/;

export class FilesystemBlobStore implements BlobStore {
  readonly #root: string;

  constructor(options: { root: string }) {
    this.#root = resolve(options.root);
  }

  #pathFor(key: string): string {
    if (!KEY.test(key) || key.includes("..") || key.includes("//") || key.endsWith("/")) {
      throw new AppError("VALIDATION_FAILED", "Invalid storage key", { details: { key } });
    }
    const target = resolve(join(this.#root, key));
    if (target !== this.#root && !target.startsWith(this.#root + sep)) {
      throw new AppError("VALIDATION_FAILED", "Invalid storage key", { details: { key } });
    }
    return target;
  }

  async put(key: string, data: Uint8Array, options: { contentType: string }): Promise<BlobRef> {
    const target = this.#pathFor(key);
    await mkdir(dirname(target), { recursive: true });

    const temporary = `${target}.tmp-${randomUUID()}`;
    try {
      await writeFile(temporary, data, { flag: "wx" });
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw new AppError("INTERNAL", "Could not store the artifact", { cause: error });
    }

    return {
      key,
      bytes: data.byteLength,
      sha256: createHash("sha256").update(data).digest("hex"),
      contentType: options.contentType,
    };
  }

  async get(key: string): Promise<Uint8Array> {
    const target = this.#pathFor(key);
    try {
      const buffer = await readFile(target);
      return new Uint8Array(buffer);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new AppError("NOT_FOUND", "Artifact not found");
      }
      throw new AppError("INTERNAL", "Could not read the artifact", { cause: error });
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.#pathFor(key), { force: true });
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.#pathFor(key));
      return true;
    } catch {
      return false;
    }
  }

  async health(): Promise<{ ok: boolean }> {
    try {
      await mkdir(this.#root, { recursive: true });
      await stat(this.#root);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }
}
