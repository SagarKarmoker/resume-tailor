import { createHash } from "node:crypto";

import type { ResumeRecord } from "@/domain/resume/types";
import type { ParsedDocument } from "@/domain/document/types";
import { compareFidelity, type FidelityReport } from "@/domain/document/fidelity";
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

  return {
    resume,
    version,
    diff: diffDocuments(source, output),
    fidelity: compareFidelity(source, output),
  };
}
