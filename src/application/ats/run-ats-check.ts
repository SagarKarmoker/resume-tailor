import { analyzeAts, type AtsAnalysis, type AtsVerdict } from "@/domain/ats/checks";
import type { ParsedDocument } from "@/domain/document/types";
import type { Requirements } from "@/domain/tailoring/change-plan";
import type { RunAnalysis } from "@/domain/tailoring/coverage";
import { AppError } from "@/lib/errors";
import type { BlobStore } from "@/ports/blob-store";
import type { ResumeRepository } from "@/ports/resume-repository";

/**
 * ATS check orchestration.
 *
 * The resume must exist and belong to the user before anything is read. The
 * job-description extractor (an LLM call) runs only when a job description was
 * supplied, and only after the resume has been parsed, so an unparseable file
 * never spends a model call.
 */
export interface RunAtsCheckDeps {
  resumes: ResumeRepository;
  blobStore: BlobStore;
  parse: (input: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  }) => Promise<ParsedDocument>;
  extractRequirements?: (jobDescription: string) => Promise<Requirements>;
}

export interface RunAtsCheckInput {
  userId: string;
  resumeId: string;
  jobDescription?: string;
}

export interface AtsCheckReport {
  resume: { id: string; label: string; format: string };
  jobDescriptionProvided: boolean;
  score: number;
  verdict: AtsVerdict;
  checks: AtsAnalysis["checks"];
  coverage: RunAnalysis | null;
}

export type RunAtsCheckOutput = AtsCheckReport;

export async function runAtsCheck(
  deps: RunAtsCheckDeps,
  input: RunAtsCheckInput,
): Promise<AtsCheckReport> {
  const resume = await deps.resumes.findByUserAndId(input.userId, input.resumeId);
  if (resume === undefined || resume.deletedAt !== undefined) {
    throw new AppError("NOT_FOUND", "Resume not found");
  }

  const bytes = await deps.blobStore.get(resume.source.key);
  const document = await deps.parse({
    filename: resume.source.filename,
    mimeType: resume.source.mimeType,
    bytes: bytes.slice(),
  });

  const jobDescription = input.jobDescription?.trim();
  const jobDescriptionProvided = jobDescription !== undefined && jobDescription.length > 0;

  let requirements: Requirements | undefined;
  if (jobDescriptionProvided) {
    if (deps.extractRequirements === undefined) {
      throw new AppError("INTERNAL", "Job description analysis is unavailable");
    }
    requirements = await deps.extractRequirements(jobDescription);
  }

  const analysis = analyzeAts(document, requirements);

  return {
    resume: { id: resume.id, label: resume.label, format: resume.format },
    jobDescriptionProvided,
    score: analysis.score,
    verdict: analysis.verdict,
    checks: analysis.checks,
    coverage: analysis.coverage,
  };
}
