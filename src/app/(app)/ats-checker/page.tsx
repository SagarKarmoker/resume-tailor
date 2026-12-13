import type { Metadata } from "next";

import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { AtsCheckerPanel } from "@/components/ats/ats-checker-panel";
import { requirePageUser } from "@/lib/session";

export const metadata: Metadata = { title: "ATS Checker" };
export const dynamic = "force-dynamic";

export default async function AtsCheckerPage() {
  const user = await requirePageUser();
  const resumes = await new MongoResumeRepository().listForUser(user.id, { limit: 50 });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-serif text-2xl tracking-tight sm:text-3xl">ATS Checker</h1>
        <p className="text-sm text-muted-foreground">
          Check how readable your resume is for applicant tracking systems — and, with a job
          description, how well it matches.
        </p>
      </header>

      <AtsCheckerPanel
        resumes={resumes.map((resume) => ({
          id: resume.id,
          label: resume.label,
          format: resume.format,
        }))}
      />
    </div>
  );
}
