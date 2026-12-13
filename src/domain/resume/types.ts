import type { DocumentFormat, FidelityClass } from "@/domain/document/types";

/**
 * Resume aggregate as the application sees it (docs/02-architecture/data-model.md).
 *
 * Identifiers are hex strings at this boundary: Mongo's `ObjectId` never leaks into domain
 * or application code, which keeps the model usable from pure tests.
 */
export type ResumeStatus = "uploaded" | "parsed" | "ready" | "parse_failed" | "archived";

export interface ResumeSource {
  /** Blob key of the immutable original (R-51). */
  key: string;
  sha256: string;
  bytes: number;
  filename: string;
  mimeType: string;
}

export interface ResumeRecord {
  id: string;
  userId: string;
  label: string;
  format: DocumentFormat;
  fidelity: FidelityClass;
  status: ResumeStatus;
  source: ResumeSource;
  sectionCount: number;
  blockCount: number;
  currentVersionId?: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date;
}

export interface NewResume {
  userId: string;
  label: string;
  format: DocumentFormat;
  fidelity: FidelityClass;
  status: ResumeStatus;
  source: ResumeSource;
  sectionCount: number;
  blockCount: number;
}

/** Statuses that may be shown in the library; archived records stay for audit only. */
export const VISIBLE_STATUSES: readonly ResumeStatus[] = [
  "uploaded",
  "parsed",
  "ready",
  "parse_failed",
];
