/**
 * Model output contracts (R-41, R-43).
 *
 * The model never edits a document directly: it returns a change plan, which is parsed here and
 * then validated against the source by the deterministic checks in `claims.ts`.
 */
import { z } from "zod";

import { AppError } from "@/lib/errors";

export const RequirementsSchema = z.object({
  must: z.array(z.string().min(1).max(80)).max(40),
  nice: z.array(z.string().min(1).max(80)).max(40),
});

export type Requirements = z.infer<typeof RequirementsSchema>;

export const ChangeSchema = z.object({
  blockId: z.string().min(1).max(40),
  text: z.string().min(1).max(2_000),
  /** Why this block was changed, shown in the review UI (R-43). */
  rationale: z.string().min(1).max(400),
});

export const ChangePlanSchema = z.object({
  rewrites: z.array(ChangeSchema).max(120),
});

export type Change = z.infer<typeof ChangeSchema>;
export type ChangePlan = z.infer<typeof ChangePlanSchema>;

/** Models like to wrap JSON in prose or fences; strip the wrappers, then validate strictly. */
export function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = (fenced?.[1] ?? trimmed).trim();
  const start = candidate.search(/[[{]/);
  const end = Math.max(candidate.lastIndexOf("}"), candidate.lastIndexOf("]"));

  if (start === -1 || end <= start) {
    throw new AppError("MODEL_OUTPUT_INVALID", "The model did not return JSON");
  }

  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new AppError("MODEL_OUTPUT_INVALID", "The model returned malformed JSON");
  }
}

export function parseRequirements(raw: string): Requirements {
  const parsed = RequirementsSchema.safeParse(extractJson(raw));
  if (!parsed.success) {
    throw new AppError("MODEL_OUTPUT_INVALID", "The model returned an unusable job analysis", {
      details: { issues: parsed.error.issues.slice(0, 5).map((issue) => issue.path.join(".")) },
    });
  }
  return parsed.data;
}

export function parseChangePlan(raw: string): ChangePlan {
  const parsed = ChangePlanSchema.safeParse(extractJson(raw));
  if (!parsed.success) {
    throw new AppError("MODEL_OUTPUT_INVALID", "The model returned an unusable change plan", {
      details: { issues: parsed.error.issues.slice(0, 5).map((issue) => issue.path.join(".")) },
    });
  }

  const seen = new Set<string>();
  const rewrites = parsed.data.rewrites.filter((change) => {
    if (seen.has(change.blockId)) return false;
    seen.add(change.blockId);
    return true;
  });

  return { rewrites };
}
