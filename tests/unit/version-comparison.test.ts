import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { LatexRenderer } from "@/adapters/render/latex/renderer";
import { parseLatex } from "@/adapters/parse/latex/parser";
import { buildVersionComparison } from "@/application/render/version-comparison";
import type { ResumeRecord } from "@/domain/resume/types";
import type { BlobStore } from "@/ports/blob-store";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { ResumeVersionRecord, VersionRepository } from "@/ports/run-repository";
import { RESUME_TEX, TEX_BYTES } from "../fixtures/latex";

/**
 * TC-VER-04 (R-58, R-60, R-51): the comparison is rebuilt from stored bytes, refuses a version
 * whose checksum no longer matches, and shows the real edit instead of trusting the run report.
 */
const RESUME: ResumeRecord = {
  id: "66f1a2c3d4e5f6a7b8c9d0e1",
  userId: "user-1",
  label: "LaTeX resume",
  format: "latex",
  fidelity: "high",
  status: "ready",
  source: {
    key: "u/user-1/r/66f1a2c3d4e5f6a7b8c9d0e1/source.tex",
    sha256: "0".repeat(64),
    bytes: TEX_BYTES.byteLength,
    filename: "resume.tex",
    mimeType: "application/x-tex",
  },
  sectionCount: 3,
  blockCount: 5,
  createdAt: new Date("2026-12-13T10:00:00Z"),
  updatedAt: new Date("2026-12-13T10:00:00Z"),
};

async function buildOutput(): Promise<Uint8Array> {
  const document = parseLatex(RESUME_TEX);
  const bullet = document.sections
    .flatMap((section) => section.blocks)
    .find((block) => block.text.includes("Reduced latency"));
  if (bullet === undefined) throw new Error("Fixture lost its bullet");

  const result = await new LatexRenderer().render({
    document,
    sourceBytes: TEX_BYTES,
    rewrites: { [bullet.id]: "Cut latency by 40% across 3 services" },
  });
  return result.bytes;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function depsFor(output: Uint8Array, overrides: Partial<ResumeVersionRecord> = {}) {
  const version: ResumeVersionRecord = {
    id: "66f2b3c4d5e6f7a8b9c0d1e2",
    resumeId: RESUME.id,
    userId: RESUME.userId,
    label: "Senior Backend Engineer",
    format: "latex",
    fidelity: "high",
    blobKey: "u/user-1/v/66f2b3c4d5e6f7a8b9c0d1e2/output.tex",
    sha256: sha256(output),
    bytes: output.byteLength,
    createdAt: new Date("2026-12-13T10:05:00Z"),
    ...overrides,
  };

  const blobs = new Map<string, Uint8Array>([
    [RESUME.source.key, TEX_BYTES],
    [version.blobKey, output],
  ]);

  const blobStore: BlobStore = {
    put: async () => {
      throw new Error("not used");
    },
    get: async (key) => {
      const bytes = blobs.get(key);
      if (bytes === undefined) throw new Error(`missing blob ${key}`);
      return bytes;
    },
    delete: async () => undefined,
    exists: async (key) => blobs.has(key),
    health: async () => ({ ok: true }),
  };

  const resumes: ResumeRepository = {
    create: async () => {
      throw new Error("not used");
    },
    findByUserAndId: async (userId, id) =>
      userId === RESUME.userId && id === RESUME.id ? RESUME : undefined,
    listForUser: async () => [RESUME],
    updateStatus: async () => undefined,
    softDelete: async () => undefined,
    listForUserIncludingDeleted: async () => [RESUME],
    softDeleteForUser: async () => [],
    listSoftDeletedOlderThan: async () => [],
    deleteForUser: async () => [],
  };

  const versions: VersionRepository = {
    create: async () => {
      throw new Error("not used");
    },
    findForUser: async (userId, id) =>
      userId === version.userId && id === version.id ? version : undefined,
    listForResume: async () => [version],
    listForUser: async () => [version],
    deleteForUser: async () => [],
  };

  return {
    deps: {
      resumes,
      versions,
      blobStore,
      parse: async (input: { filename: string; mimeType: string; bytes: Uint8Array }) => {
        expect(input.filename).toBe("resume.tex");
        return parseLatex(new TextDecoder().decode(input.bytes));
      },
    },
    version,
    input: { userId: RESUME.userId, resumeId: RESUME.id, versionId: version.id },
  };
}

describe("version comparison", () => {
  it("shows the rendered edit as changed and leaves the rest untouched", async () => {
    const output = await buildOutput();
    const { deps, input } = depsFor(output);

    const comparison = await buildVersionComparison(deps, input);
    expect(comparison).toBeDefined();
    if (comparison === undefined) return;

    expect(comparison.fidelity.valid).toBe(true);
    expect(comparison.diff.stats.changedBlocks).toBe(1);
    expect(comparison.diff.stats.unchangedBlocks).toBeGreaterThan(0);
    expect(comparison.diff.stats.removedBlocks).toBe(0);

    const changed = comparison.diff.sections
      .flatMap((section) => section.blocks)
      .find((block) => block.status === "changed");
    expect(changed?.after.map((segment) => segment.text).join("")).toContain(
      "Cut latency by 40% across 3 services",
    );
  });

  it("hides a foreign version and a missing resume behind undefined", async () => {
    const output = await buildOutput();
    const { deps, input } = depsFor(output);

    expect(
      await buildVersionComparison(deps, { ...input, userId: "someone-else" }),
    ).toBeUndefined();
    expect(
      await buildVersionComparison(deps, { ...input, resumeId: "0".repeat(24) }),
    ).toBeUndefined();
    expect(
      await buildVersionComparison(deps, { ...input, versionId: "f".repeat(24) }),
    ).toBeUndefined();
  });

  it("refuses a version whose checksum no longer matches", async () => {
    const output = await buildOutput();
    const { deps, input } = depsFor(output, { sha256: "a".repeat(64) });

    await expect(buildVersionComparison(deps, input)).rejects.toMatchObject({
      code: "ARTIFACT_CORRUPT",
    });
  });
});
