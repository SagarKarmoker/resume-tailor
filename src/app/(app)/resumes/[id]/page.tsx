import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { hasRenderer } from "@/adapters/render";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoVersionRepository } from "@/adapters/persistence/mongo/run-repository";
import { ChatPanel } from "@/components/chat/chat-panel";
import { TailorForm } from "@/components/resumes/tailor-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageUser } from "@/lib/session";

export const metadata: Metadata = { title: "Resume" };
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

export default async function ResumeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;

  const resume = await new MongoResumeRepository().findByUserAndId(user.id, id);
  if (resume === undefined) notFound();

  const versions = await new MongoVersionRepository().listForResume(user.id, id);
  const exportAvailable = hasRenderer(resume.format);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link
          href="/resumes"
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Resumes
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{resume.label}</h1>
        <p className="text-sm text-muted-foreground">
          {resume.format.toUpperCase()} · {resume.sectionCount} sections · {resume.blockCount}{" "}
          blocks · {resume.fidelity} fidelity · updated {dateFormat.format(resume.updatedAt)}
        </p>
        <p>
          <a
            href={`/api/resumes/${resume.id}/original`}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Download original
          </a>
        </p>
      </div>

      {resume.format === "pdf" ? (
        <Alert variant="warning" title="PDF fidelity">
          PDF output is rebuilt from the extracted text — spacing and page breaks may shift. Your
          original file is always kept unchanged.
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Tailor to a job</CardTitle>
          <CardDescription>
            The rewrite only uses facts already in this resume; the result is checked against the
            original structure before it is offered.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TailorForm
            resumeId={resume.id}
            {...(exportAvailable
              ? {}
              : {
                  disabledReason: `Export for ${resume.format.toUpperCase()} is not available yet.`,
                })}
          />
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3" aria-labelledby="versions-heading">
        <h2 id="versions-heading" className="text-sm font-medium text-muted-foreground">
          {versions.length === 0 ? "No versions yet" : `Versions (${versions.length})`}
        </h2>

        {versions.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            Tailored files appear here with their download link.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {versions.map((version) => (
              <li key={version.id}>
                <Card>
                  <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{version.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {version.format.toUpperCase()} · {Math.round(version.bytes / 1024)} KB ·{" "}
                        {dateFormat.format(version.createdAt)}
                      </p>
                      {version.format === "pdf" && resume.format !== "pdf" ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          PDF output is rebuilt from the extracted text — spacing and page breaks
                          may shift. Your original file is always kept unchanged.
                        </p>
                      ) : null}
                    </div>
                    <Badge variant="outline">{version.fidelity} fidelity</Badge>
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/resumes/${resume.id}/versions/${version.id}`}>Compare</Link>
                    </Button>
                    <Button asChild variant="outline" size="sm">
                      <a href={`/api/versions/${version.id}`}>Download</a>
                    </Button>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ChatPanel resumeId={resume.id} />
    </div>
  );
}
