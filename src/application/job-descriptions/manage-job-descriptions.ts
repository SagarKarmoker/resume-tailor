import type {
  JobDescriptionRecord,
  JobDescriptionRepository,
} from "@/ports/job-description-repository";
import { AppError } from "@/lib/errors";
import { newObjectIdHex } from "@/lib/ids";

/**
 * Saved job-description use cases (JD library).
 *
 * Validation mirrors the runs route's BodySchema (text 40..20000 after trim) so a description
 * that can be saved can always be used for a run, and vice versa. Title/company are trimmed
 * and capped at 120 characters; empty-after-trim values are stored as absent.
 */
export const JD_TEXT_MIN = 40;
export const JD_TEXT_MAX = 20_000;
export const JD_META_MAX = 120;

export interface ManageJobDescriptionsDeps {
  repo: JobDescriptionRepository;
  now?: () => Date;
}

export interface CreateJobDescriptionInput {
  userId: string;
  title?: string;
  company?: string;
  source?: string;
  text: string;
}

function validateMeta(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > JD_META_MAX) {
    throw new AppError("VALIDATION_FAILED", `${field} must be at most ${JD_META_MAX} characters`, {
      details: [{ field, reason: `must be at most ${JD_META_MAX} characters` }],
    });
  }
  return trimmed;
}

export function validateJobDescriptionText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length < JD_TEXT_MIN || trimmed.length > JD_TEXT_MAX) {
    throw new AppError(
      "VALIDATION_FAILED",
      `Job description text must be between ${JD_TEXT_MIN} and ${JD_TEXT_MAX} characters`,
      {
        details: [
          {
            field: "text",
            reason: `must be ${JD_TEXT_MIN}..${JD_TEXT_MAX} characters after trimming`,
          },
        ],
      },
    );
  }
  return trimmed;
}

export async function createJobDescription(
  deps: ManageJobDescriptionsDeps,
  input: CreateJobDescriptionInput,
): Promise<JobDescriptionRecord> {
  const text = validateJobDescriptionText(input.text);
  const title = validateMeta(input.title, "title");
  const company = validateMeta(input.company, "company");
  const now = (deps.now ?? (() => new Date()))();

  return deps.repo.create({
    id: newObjectIdHex(),
    userId: input.userId,
    ...(title !== undefined ? { title } : {}),
    ...(company !== undefined ? { company } : {}),
    text,
    source: input.source?.trim() ? input.source.trim() : "paste",
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Same creation path for pasted text (source "paste") and uploaded files (source "upload");
 * the route resolves uploaded bytes to text before calling this.
 */
export async function createJobDescriptionFromText(
  deps: ManageJobDescriptionsDeps,
  input: CreateJobDescriptionInput,
): Promise<JobDescriptionRecord> {
  return createJobDescription(deps, input);
}

export async function listJobDescriptions(
  deps: ManageJobDescriptionsDeps,
  userId: string,
  limit = 50,
): Promise<JobDescriptionRecord[]> {
  return deps.repo.listForUser(userId, limit);
}
