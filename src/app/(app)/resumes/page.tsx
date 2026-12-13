import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { requirePageUser } from "@/lib/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { UploadForm } from "@/components/resumes/upload-form";
import { UsagePanel } from "@/components/usage/usage-panel";
import type { ResumeRecord } from "@/domain/resume/types";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Resumes" };
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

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

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Resumes</h1>
        <p className="text-sm text-muted-foreground">
          Uploaded documents, their parse status, and the versions generated from them.
        </p>
      </div>

      <Card>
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
        <h2 id="resume-list-heading" className="text-sm font-medium text-muted-foreground">
          {resumes.length === 0
            ? "No resumes yet"
            : `${resumes.length} resume${resumes.length === 1 ? "" : "s"}`}
        </h2>

        {resumes.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            Upload a DOCX, PDF or .tex resume to get started.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {resumes.map((resume) => (
              <li key={resume.id}>
                <Card>
                  <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{resume.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {resume.format.toUpperCase()} · {resume.blockCount} blocks ·{" "}
                        {resume.sectionCount} sections · updated{" "}
                        {dateFormat.format(resume.updatedAt)}
                      </p>
                    </div>
                    <Badge variant="outline">{resume.fidelity} fidelity</Badge>
                    {statusBadge(resume)}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled
                      title="Tailoring arrives with the run pipeline"
                    >
                      Tailor
                    </Button>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <UsagePanel />
    </div>
  );
}
