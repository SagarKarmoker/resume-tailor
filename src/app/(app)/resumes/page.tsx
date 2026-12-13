import type { Metadata } from "next";
import { FileUp } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Resumes" };

export default function ResumesPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Resumes</h1>
        <p className="text-sm text-muted-foreground">
          Uploaded documents, their parse status, and the versions generated from them.
        </p>
      </div>

      <Alert variant="warning" title="Uploads are not wired yet">
        This screen is the shell from US-14. The upload path (US-20) needs the persistence decision
        recorded in <code className="font-mono text-xs">docs/00-vision/open-decisions.md</code>.
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">No resumes yet</CardTitle>
          <CardDescription>
            A resume is stored exactly as uploaded, so the original stays downloadable even after
            tailoring.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button disabled>
            <FileUp aria-hidden />
            Upload a resume
          </Button>
          <span className="text-sm text-muted-foreground">DOCX, PDF or LaTeX · up to 10 MB</span>
        </CardContent>
      </Card>
    </div>
  );
}
