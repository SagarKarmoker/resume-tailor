import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { requirePageUser } from "@/lib/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FileUp } from "lucide-react";
import Link from "next/link";

import { UploadForm } from "@/components/resumes/upload-form";
import { UsagePanel } from "@/components/usage/usage-panel";
import type { ResumeRecord } from "@/domain/resume/types";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Resumes" };
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

const formatLabels: Record<string, string> = {
  docx: "DOCX",
  pdf: "PDF",
  latex: "LaTeX",
};

function formatLabel(format: string): string {
  return formatLabels[format] ?? format.toUpperCase();
}

function statusBadge(resume: ResumeRecord) {
  switch (resume.status) {
    case "ready":
      return <Badge variant="success">ready</Badge>;
    case "parse_failed":
      return <Badge variant="destructive">parse failed</Badge>;
    case "archived":
      return <Badge variant="muted">archived</Badge>;
    case "uploaded":
      return <Badge variant="outline">uploaded</Badge>;
    default:
      return <Badge variant="success">parsed</Badge>;
  }
}

export default async function ResumesPage() {
  const user = await requirePageUser();
  const resumes = await new MongoResumeRepository().listForUser(user.id, { limit: 50 });
  const countLabel = `${resumes.length} resume${resumes.length === 1 ? "" : "s"}`;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 sm:gap-8">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-serif text-2xl tracking-tight sm:text-3xl">Resumes</h1>
          <p className="text-sm text-muted-foreground">
            Uploaded documents, their parse status, and the versions generated from them.
          </p>
        </div>
        <p className="text-sm text-muted-foreground">{countLabel}</p>
      </header>

      <Card id="add-resume" className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base">Add a resume</CardTitle>
          <CardDescription>
            A resume is stored exactly as uploaded, so the original stays downloadable even after
            tailoring.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <UploadForm />
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3" aria-labelledby="resume-list-heading">
        <h2
          id="resume-list-heading"
          className={resumes.length === 0 ? "text-base font-semibold" : "sr-only"}
        >
          {resumes.length === 0 ? "No resumes yet" : countLabel}
        </h2>

        {resumes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-10 text-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <FileUp aria-hidden className="size-5" />
            </span>
            <p className="text-sm text-muted-foreground">
              Upload a DOCX, PDF or .tex resume to get started.
            </p>
            <Button asChild variant="secondary" size="sm">
              <a href="#add-resume">Upload a resume</a>
            </Button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <ul className="divide-y divide-border">
              {resumes.map((resume) => (
                <li key={resume.id} className="transition-colors hover:bg-accent/50">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-6">
                    <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                      <Link
                        href={`/resumes/${resume.id}`}
                        className="block truncate text-base font-medium underline-offset-4 hover:underline"
                      >
                        {resume.label}
                      </Link>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatLabel(resume.format)} · {resume.blockCount} blocks ·{" "}
                        {resume.sectionCount} sections · Updated{" "}
                        {dateFormat.format(resume.updatedAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{resume.fidelity} fidelity</Badge>
                      {statusBadge(resume)}
                      <Button asChild variant="secondary" size="sm">
                        <Link href={`/resumes/${resume.id}`}>Open</Link>
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <UsagePanel />
    </div>
  );
}
