import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";

import { createParserFor } from "@/adapters/parse";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoVersionRepository } from "@/adapters/persistence/mongo/run-repository";
import { getBlobStore } from "@/adapters/blob";
import { buildVersionComparison } from "@/application/render/version-comparison";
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
      <div className="flex max-w-3xl flex-col gap-4">
        <BackLink resumeId={id} label="← Back to resume" />
        <Alert variant="destructive" title="This version cannot be compared">
          {comparison.corrupt} The file is not offered for download either; re-run the tailoring to
          produce a verified copy.
        </Alert>
      </div>
    );
  }

  const { resume, version, diff, fidelity } = comparison;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <BackLink resumeId={id} label={`← ${resume.label}`} />
        <h1 className="text-2xl font-semibold tracking-tight">{version.label}</h1>
        <p className="text-sm text-muted-foreground">
          {version.format.toUpperCase()} · {version.fidelity} fidelity ·{" "}
          {Math.round(version.bytes / 1024)} KB · generated {dateFormat.format(version.createdAt)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={fidelity.valid ? "success" : "destructive"}>
          {fidelity.valid ? "Round trip passed" : "Round trip failed"}
        </Badge>
        <Button asChild variant="outline" size="sm">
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

      <VersionDiff diff={diff} />
    </div>
  );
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
