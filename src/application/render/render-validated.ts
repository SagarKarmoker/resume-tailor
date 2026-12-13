import {
  compareFidelity,
  comparePdfFidelity,
  type FidelityReport,
} from "@/domain/document/fidelity";
import type { ParsedDocument } from "@/domain/document/types";
import type { DocumentRenderer, RenderRequest, RenderResult } from "@/ports/document-renderer";
import { AppError } from "@/lib/errors";

/**
 * Round-trip gate (R-51, R-56).
 *
 * A rendered file is only accepted after it has been parsed again and compared with the source
 * structure. A renderer that drops a section or rewrites an identity block fails here, so a broken
 * artifact is never offered for download.
 *
 * PDF is the exception (ADR-0004): a re-rendered PDF legitimately changes page sections and
 * block segmentation, so it is judged by the disclosed MEDIUM comparator instead of the strict
 * structural one.
 */
export interface RenderValidatedDeps {
  renderer: DocumentRenderer;
  /** Re-reads rendered bytes with the parser for the same format. */
  reparse: (bytes: Uint8Array) => Promise<ParsedDocument>;
}

export interface ValidatedRender {
  result: RenderResult;
  roundTrip: ParsedDocument;
  fidelity: FidelityReport;
}

export async function renderValidated(
  deps: RenderValidatedDeps,
  request: RenderRequest,
): Promise<ValidatedRender> {
  const result = await deps.renderer.render(request);

  let roundTrip: ParsedDocument;
  try {
    roundTrip = await deps.reparse(result.bytes);
  } catch (error) {
    throw new AppError("RENDER_FAILED", "The rendered file could not be read back", {
      cause: error,
    });
  }

  const fidelity =
    request.document.format === "pdf"
      ? comparePdfFidelity(request.document, roundTrip, request.rewrites)
      : compareFidelity(request.document, roundTrip);
  if (!fidelity.valid) {
    throw new AppError("RENDER_FAILED", "The rendered file did not survive the round-trip check", {
      details: { failures: fidelity.failures, score: fidelity.score },
    });
  }

  return { result, roundTrip, fidelity };
}
