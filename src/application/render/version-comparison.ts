import { createHash } from "node:crypto";

import type { ResumeRecord } from "@/domain/resume/types";
import type { ParsedDocument } from "@/domain/document/types";
import {
  compareFidelity,
  comparePdfFidelity,
  type FidelityReport,
} from "@/domain/document/fidelity";
import { diffDocuments, type DocumentDiff } from "@/domain/document/diff";
import type { BlobStore } from "@/ports/blob-store";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { ResumeVersionRecord, VersionRepository } from "@/ports/run-repository";
import { AppError } from "@/lib/errors";

/**
 * Version comparison use case (R-58, R-60).
 *
 * The comparison is built from the original bytes and the stored version bytes, both parsed
 * again here rather than trusting what the run reported at the time. A version whose checksum no
 * longer matches its record is refused (`ARTIFACT_CORRUPT`), and a version that no longer passes
 * the round-trip gate is returned with `fidelity.valid === false` so the review screen can say so
 * instead of presenting a damaged file as an ordinary change.
 */
export interface VersionComparisonDeps {
  resumes: ResumeRepository;
  versions: VersionRepository;
  blobStore: BlobStore;
  parse: (input: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  }) => Promise<ParsedDocument>;
}

export interface VersionComparisonInput {
  userId: string;
  resumeId: string;
  versionId: string;
}

export interface VersionComparison {
  resume: ResumeRecord;
  version: ResumeVersionRecord;
  diff: DocumentDiff;
  fidelity: FidelityReport;
}

function rewritesFromDiff(diff: DocumentDiff): Record<string, string> {
  const rewrites: Record<string, string> = {};
  for (const section of diff.sections) {
    for (const block of section.blocks) {
      if (block.status !== "changed") continue;
      const text = block.after
        .map((segment) => segment.text)
        .join("")
        .trim();
      if (text.length > 0) rewrites[block.id] = text;
    }
  }
  return rewrites;
}

export async function buildVersionComparison(
  deps: VersionComparisonDeps,
  input: VersionComparisonInput,
): Promise<VersionComparison | undefined> {
  const version = await deps.versions.findForUser(input.userId, input.versionId);
  if (version === undefined || version.resumeId !== input.resumeId) return undefined;

  const resume = await deps.resumes.findByUserAndId(input.userId, input.resumeId);
  if (resume === undefined || resume.deletedAt !== undefined) return undefined;

  const renderInput = {
    filename: resume.source.filename,
    mimeType: resume.source.mimeType,
  };

  const sourceBytes = await deps.blobStore.get(resume.source.key);
  const outputBytes = await deps.blobStore.get(version.blobKey);

  const checksum = createHash("sha256").update(outputBytes).digest("hex");
  if (checksum !== version.sha256) {
    throw new AppError("ARTIFACT_CORRUPT", "The stored version failed its checksum");
  }

  const source = await deps.parse({ ...renderInput, bytes: sourceBytes });
  const output = await deps.parse({ ...renderInput, bytes: outputBytes });
  const diff = diffDocuments(source, output);

  // PDFs are gated with the medium-fidelity comparator at run time (ADR-0004); the
  // comparison screen must judge by the same rule or every PDF version would be
  // reported as a round-trip failure. Rewrites are reconstructed from the diff's
  // changed blocks so the comparator expects the tailored text, not the original.
  const fidelity =
    source.format === "pdf"
      ? comparePdfFidelity(source, output, rewritesFromDiff(diff))
      : compareFidelity(source, output);

  return { resume, version, diff, fidelity };
}
