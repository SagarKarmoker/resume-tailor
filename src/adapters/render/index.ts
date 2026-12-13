import type { DocumentFormat } from "@/domain/document/types";
import type { DocumentRenderer } from "@/ports/document-renderer";
import { AppError } from "@/lib/errors";

import { DocxRenderer } from "@/adapters/render/docx/renderer";
import { LatexRenderer } from "@/adapters/render/latex/renderer";

/**
 * Renderer registry (R-50).
 *
 * Formats land one at a time: DOCX and LaTeX today. Asking for a format without an adapter is an explicit
 * failure, not a silent fallback, because a resume in the wrong format is worse than an error.
 */
const RENDERERS: Partial<Record<DocumentFormat, () => DocumentRenderer>> = {
  docx: () => new DocxRenderer(),
  latex: () => new LatexRenderer(),
};

export function hasRenderer(format: DocumentFormat): boolean {
  return RENDERERS[format] !== undefined;
}

export function createRenderer(format: DocumentFormat): DocumentRenderer {
  const factory = RENDERERS[format];
  if (factory === undefined) {
    throw new AppError(
      "RENDER_FAILED",
      `Export for ${format.toUpperCase()} is not available yet. DOCX and LaTeX output are supported today.`,
      { details: { format } },
    );
  }
  return factory();
}

export function availableFormats(): DocumentFormat[] {
  return Object.keys(RENDERERS) as DocumentFormat[];
}
