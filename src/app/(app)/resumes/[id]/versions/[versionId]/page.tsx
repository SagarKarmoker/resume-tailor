import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";

import { createParserFor } from "@/adapters/parse";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoVersionRepository } from "@/adapters/persistence/mongo/run-repository";
import { getBlobStore } from "@/adapters/blob";
import { buildVersionComparison } from "@/application/render/version-comparison";
import { allBlocks } from "@/domain/document/types";
import { VersionDiff } from "@/components/resumes/version-diff";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isObjectIdHex } from "@/lib/ids";
import { isAppError } from "@/lib/errors";
import { requirePageUser } from "@/lib/session";

export const metadata: Metadata = { title: "Compare version" };
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

const formatLabels: Record<string, string> = {
  docx: "DOCX",
  pdf: "PDF",
  latex: "LaTeX",
};

function formatLabel(format: string): string {
  return formatLabels[format] ?? format.toUpperCase();
}

/**
 * Original vs generated, block by block (R-58, R-60).
 *
 * The comparison is rebuilt from stored bytes on every request, so it also doubles as an integrity
 * check: a version that no longer matches its checksum or its source structure is reported as such
 * instead of being shown as a harmless set of edits.
 */
export default async function VersionComparisonPage({
  params,
}: {
  params: Promise<{ id: string; versionId: string }>;
}) {
  const user = await requirePageUser();
  const { id, versionId } = await params;
  if (!isObjectIdHex(id) || !isObjectIdHex(versionId)) notFound();

  const comparison = await buildVersionComparison(
    {
      resumes: new MongoResumeRepository(),
      versions: new MongoVersionRepository(),
      blobStore: getBlobStore(),
      parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
    },
    { userId: user.id, resumeId: id, versionId },
  ).catch((error: unknown) => {
    if (isAppError(error) && error.code === "ARTIFACT_CORRUPT") {
      return { corrupt: error.message } as const;
    }
    throw error;
  });

  if (comparison === undefined) notFound();

  if ("corrupt" in comparison) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <BackLink resumeId={id} label="← Back to resume" />
        <Alert variant="destructive" title="This version cannot be compared">
          {comparison.corrupt} The file is not offered for download either; re-run the tailoring to
          produce a verified copy.
        </Alert>
      </div>
    );
  }

  const { resume, version, diff, fidelity } = comparison;

  const textPreviewBlocks =
    version.format === "pdf"
      ? undefined
      : await loadTextPreviewBlocks(
          user.id,
          version.id,
          resume.source.filename,
          resume.source.mimeType,
        ).catch(() => undefined);

  // Before-preview (R-58): the untouched original, parsed from its stored bytes.
  const originalTextPreviewBlocks =
    version.format === "pdf"
      ? undefined
      : await loadOriginalTextPreviewBlocks(
          resume.source.key,
          resume.source.filename,
          resume.source.mimeType,
        ).catch(() => undefined);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 sm:gap-8">
      <div className="flex flex-col gap-1">
        <BackLink resumeId={id} label={`← ${resume.label}`} />
        <h1 className="font-serif text-2xl tracking-tight break-words sm:text-3xl">
          {version.label}
        </h1>
        <p className="text-sm text-muted-foreground">
          {formatLabel(version.format)} · {version.fidelity} fidelity ·{" "}
          {Math.round(version.bytes / 1024)} KB · generated {dateFormat.format(version.createdAt)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={fidelity.valid ? "success" : "destructive"}>
          {fidelity.valid ? "Round trip passed" : "Round trip failed"}
        </Badge>
        <Button asChild>
          <a href={`/api/versions/${version.id}`}>
            <Download aria-hidden />
            Download
          </a>
        </Button>
      </div>

      {version.format === "pdf" ? (
        <Alert variant="warning" title="PDF fidelity">
          PDF output is rebuilt from the extracted text — spacing and page breaks may shift. Your
          original file is always kept unchanged.
        </Alert>
      ) : null}

      {!fidelity.valid ? (
        <Alert variant="destructive" title="The generated file no longer matches its source">
          Failed checks: {fidelity.failures.join(", ")}. Treat this version as unverified.
        </Alert>
      ) : null}

      <Alert variant="info" title="How to read this comparison">
        Text is compared block by block.{" "}
        {version.format === "pdf"
          ? "PDF has no editable structure, so spacing, columns and page breaks were rebuilt and are not part of the comparison."
          : `Formatting, spacing and page breaks are carried by the ${version.format.toUpperCase()} file itself and are not compared as text.`}{" "}
        The original file is unchanged and always available.
      </Alert>

      <section aria-labelledby="preview-heading" className="flex flex-col gap-3">
        <h2 id="preview-heading" className="text-base font-semibold">
          Preview — before &amp; after
        </h2>
        <p className="text-sm text-muted-foreground">
          Your original file beside the tailored version, in the same format.
        </p>
        {version.format === "pdf" ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <figure className="flex flex-col gap-2">
              <figcaption className="text-sm font-medium">Before — original</figcaption>
              <div className="rounded-xl border border-border bg-card p-2 shadow-card">
                {/* No sandbox attribute: Chrome's PDF viewer cannot run inside a
                    sandboxed iframe without allow-scripts (shows the blocked icon).
                    Framed content is our own generated PDF served inline. */}
                <iframe
                  title="Original preview"
                  src={`/api/resumes/${id}/original?inline=1`}
                  className="h-[60vh] w-full rounded-lg border-0 bg-card"
                />
              </div>
            </figure>
            <figure className="flex flex-col gap-2">
              <figcaption className="text-sm font-medium">After — tailored version</figcaption>
              <div className="rounded-xl border border-border bg-card p-2 shadow-card">
                <iframe
                  title="Version preview"
                  src={`/api/versions/${version.id}?inline=1`}
                  className="h-[60vh] w-full rounded-lg border-0 bg-card"
                />
              </div>
            </figure>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <section
              aria-label="Original preview"
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-card sm:p-6"
            >
              <h3 className="text-sm font-medium">Before — original</h3>
              {originalTextPreviewBlocks !== undefined && originalTextPreviewBlocks.length > 0 ? (
                <pre className="max-h-[60vh] flex-1 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/40 p-4 text-xs leading-relaxed break-words">
                  {originalTextPreviewBlocks
                    .map((block) => block.text)
                    .filter((text) => text.length > 0)
                    .join("\n\n")}
                </pre>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Text preview is unavailable for the original file. Use Download to open it.
                </p>
              )}
              <a
                href={`/api/resumes/${id}/original`}
                className="text-sm text-primary underline-offset-4 hover:underline"
              >
                Download original
              </a>
            </section>
            <section
              aria-label="Tailored version preview"
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-card sm:p-6"
            >
              <h3 className="text-sm font-medium">After — tailored version</h3>
              {textPreviewBlocks !== undefined && textPreviewBlocks.length > 0 ? (
                <pre className="max-h-[60vh] flex-1 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/40 p-4 text-xs leading-relaxed break-words">
                  {textPreviewBlocks
                    .map((block) => block.text)
                    .filter((text) => text.length > 0)
                    .join("\n\n")}
                </pre>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Text preview is unavailable for this version. Use Download to open the file.
                </p>
              )}
              <a
                href={`/api/versions/${version.id}`}
                className="text-sm text-primary underline-offset-4 hover:underline"
              >
                Download tailored version
              </a>
            </section>
          </div>
        )}
      </section>

      <VersionDiff diff={diff} />
    </div>
  );
}

async function loadOriginalTextPreviewBlocks(
  sourceKey: string,
  filename: string,
  mimeType: string,
) {
  const bytes = await getBlobStore().get(sourceKey);
  const parsed = await createParserFor(filename, mimeType).parse({ filename, mimeType, bytes });
  return allBlocks(parsed).slice(0, 40);
}

async function loadTextPreviewBlocks(
  userId: string,
  versionId: string,
  filename: string,
  mimeType: string,
) {
  const record = await new MongoVersionRepository().findForUser(userId, versionId);
  if (record === undefined) return undefined;
  const bytes = await getBlobStore().get(record.blobKey);
  const parsed = await createParserFor(filename, mimeType).parse({
    filename,
    mimeType,
    bytes,
  });
  return allBlocks(parsed).slice(0, 40);
}

function BackLink({ resumeId, label }: { resumeId: string; label: string }) {
  return (
    <Link
      href={`/resumes/${resumeId}`}
      className="text-sm text-muted-foreground underline-offset-4 hover:underline"
    >
      {label}
    </Link>
  );
}
