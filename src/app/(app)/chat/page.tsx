import type { Metadata } from "next";
import Link from "next/link";

import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { ChatPanel } from "@/components/chat/chat-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Chat" };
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

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ resume?: string | string[] }>;
}) {
  const user = await requirePageUser();
  const resumes = await new MongoResumeRepository().listForUser(user.id, { limit: 50 });

  const { resume: resumeParam } = await searchParams;
  const requestedId = Array.isArray(resumeParam) ? resumeParam[0] : resumeParam;
  const selected = resumes.find((resume) => resume.id === requestedId) ?? resumes[0];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-serif text-2xl tracking-tight sm:text-3xl">Chat</h1>
        <p className="text-sm text-muted-foreground">
          Talk through a resume and its job description. Answers stay grounded in your documents.
        </p>
      </header>

      {selected === undefined ? (
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base">Upload a resume first</CardTitle>
            <CardDescription>
              Chat needs a resume to talk through. Upload one and it will appear here, ready to
              discuss.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href="/resumes">Go to your resumes</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
          <nav aria-label="Your resumes" className="min-w-0">
            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
              <ul className="divide-y divide-border">
                {resumes.map((resume) => {
                  const isSelected = resume.id === selected.id;
                  return (
                    <li key={resume.id}>
                      <Link
                        href={`/chat?resume=${resume.id}`}
                        aria-current={isSelected ? "page" : undefined}
                        className={cn(
                          "block px-4 py-3 transition-colors hover:bg-accent/50",
                          isSelected && "bg-accent text-accent-foreground",
                        )}
                      >
                        <span className="block truncate text-sm font-medium">{resume.label}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {formatLabel(resume.format)} · {dateFormat.format(resume.updatedAt)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </nav>

          <div className="min-w-0">
            <ChatPanel
              key={selected.id}
              resumeId={selected.id}
              className="max-h-[calc(100dvh-220px)]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
