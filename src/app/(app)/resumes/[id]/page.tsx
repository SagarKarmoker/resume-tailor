import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { History } from "lucide-react";

import { hasRenderer } from "@/adapters/render";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoVersionRepository } from "@/adapters/persistence/mongo/run-repository";
import { ChatPanel } from "@/components/chat/chat-panel";
import { TailorForm } from "@/components/resumes/tailor-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageUser } from "@/lib/session";

export const metadata: Metadata = { title: "Resume" };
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

export default async function ResumeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  const { id } = await params;

  const resume = await new MongoResumeRepository().findByUserAndId(user.id, id);
  if (resume === undefined) notFound();

  const versions = await new MongoVersionRepository().listForResume(user.id, id);
  const exportAvailable = hasRenderer(resume.format);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 sm:gap-8">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            href="/resumes"
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            ← Resumes
          </Link>
          <h1 className="font-serif text-2xl tracking-tight break-words sm:text-3xl">
            {resume.label}
          </h1>
          <p className="text-sm text-muted-foreground">
            {formatLabel(resume.format)} · {resume.sectionCount} sections · {resume.blockCount}{" "}
            blocks · {resume.fidelity} fidelity · Updated {dateFormat.format(resume.updatedAt)}
          </p>
        </div>
        <Button asChild variant="secondary">
          <a href={`/api/resumes/${resume.id}/original`}>Download original</a>
        </Button>
      </header>

      <div className="grid items-start gap-6 sm:gap-8 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-6 sm:gap-8">
          {resume.format === "pdf" ? (
            <Alert variant="warning" title="PDF fidelity">
              PDF output is rebuilt from the extracted text — spacing and page breaks may shift.
              Your original file is always kept unchanged.
            </Alert>
          ) : null}

          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base">Tailor to a job</CardTitle>
              <CardDescription>
                The rewrite only uses facts already in this resume; the result is checked against
                the original structure before it is offered.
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
            <h2 id="versions-heading" className="text-base font-semibold">
              {versions.length === 0 ? "No versions yet" : `Versions (${versions.length})`}
            </h2>

            {versions.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-10 text-center">
                <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <History aria-hidden className="size-5" />
                </span>
                <p className="text-sm text-muted-foreground">
                  Tailored files appear here with their download link.
                </p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
                <ul className="divide-y divide-border">
                  {versions.map((version) => (
                    <li key={version.id} className="transition-colors hover:bg-accent/50">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-6">
                        <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                          <p className="truncate text-base font-medium">{version.label}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatLabel(version.format)} · {version.fidelity} fidelity ·{" "}
                            {dateFormat.format(version.createdAt)} ·{" "}
                            {Math.round(version.bytes / 1024)} KB
                          </p>
                          {version.format === "pdf" && resume.format !== "pdf" ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              PDF output is rebuilt from the extracted text — spacing and page
                              breaks may shift. Your original file is always kept unchanged.
                            </p>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/resumes/${resume.id}/versions/${version.id}`}>
                              Compare
                            </Link>
                          </Button>
                          <Button asChild variant="secondary" size="sm">
                            <a href={`/api/versions/${version.id}`}>Download</a>
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        <aside className="min-w-0 xl:sticky xl:top-6 xl:w-[400px]">
          <ChatPanel resumeId={resume.id} className="shadow-card" />
        </aside>
      </div>
    </div>
  );
}
