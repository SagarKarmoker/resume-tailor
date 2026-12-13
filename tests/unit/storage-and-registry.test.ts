import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { FilesystemBlobStore } from "@/adapters/blob/filesystem-blob-store";
import { createParserFor, detectFormat } from "@/adapters/parse";

/**
 * TC-BLOB-01 (ADR-0008): artifacts are written atomically, verified by checksum, and the
 * storage adapter refuses keys that could escape its root.
 */
describe("filesystem blob store", () => {
  let root: string;
  let store: FilesystemBlobStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "job-hunter-blob-"));
    store = new FilesystemBlobStore({ root });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("stores and returns the same bytes with a checksum", async () => {
    const data = new TextEncoder().encode("tailored resume bytes");
    const reference = await store.put("u/user-1/r/resume-1/tailored.docx", data, {
      contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    expect(reference.bytes).toBe(data.byteLength);
    expect(reference.sha256).toMatch(/^[0-9a-f]{64}$/);

    const read = await store.get(reference.key);
    expect(Buffer.from(read).equals(Buffer.from(data))).toBe(true);
    expect(await store.exists(reference.key)).toBe(true);
  });

  it("overwrites atomically and produces a different checksum", async () => {
    const first = await store.put("u/u/r/x.txt", new TextEncoder().encode("v1"), {
      contentType: "text/plain",
    });
    const second = await store.put("u/u/r/x.txt", new TextEncoder().encode("v2"), {
      contentType: "text/plain",
    });

    expect(first.sha256).not.toBe(second.sha256);
    expect(new TextDecoder().decode(await store.get("u/u/r/x.txt"))).toBe("v2");
  });

  it("rejects traversal and absolute keys", async () => {
    for (const key of ["../escape.txt", "u/../../escape.txt", "/etc/passwd", "u//double.txt", ""]) {
      await expect(
        store.put(key, new TextEncoder().encode("x"), { contentType: "text/plain" }),
      ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    }
  });

  it("treats delete as idempotent and reports missing reads as NOT_FOUND", async () => {
    await expect(store.delete("u/u/r/missing.txt")).resolves.toBeUndefined();
    await expect(store.get("u/u/r/missing.txt")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("exposes a health result that never throws", async () => {
    await expect(store.health()).resolves.toEqual({ ok: true });
  });
});

describe("parser registry", () => {
  it("detects by extension first, then MIME type", () => {
    expect(detectFormat("Resume.DOCX", "application/octet-stream")).toBe("docx");
    expect(detectFormat("resume.tex", "text/plain")).toBe("latex");
    expect(detectFormat("file", "application/pdf")).toBe("pdf");
  });

  it("rejects unsupported formats with the documented code", () => {
    expect(() => detectFormat("resume.pages", "application/octet-stream")).toThrowError(
      expect.objectContaining({ code: "UNSUPPORTED_FORMAT" }),
    );
  });

  it("returns an adapter per format", () => {
    expect(createParserFor("resume.docx", "").format).toBe("docx");
    expect(createParserFor("resume.pdf", "").format).toBe("pdf");
    expect(createParserFor("resume.tex", "").format).toBe("latex");
  });
});
