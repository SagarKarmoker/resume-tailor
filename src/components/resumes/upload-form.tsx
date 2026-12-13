"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Upload control (US-20).
 *
 * The browser sends the file untouched; the server decides what it is. Errors are rendered from
 * the shared error envelope so messages match the API contract.
 */
export function UploadForm() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function submit(formData: FormData) {
    setError(undefined);
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setError("Choose a DOCX, PDF or .tex file first.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/resumes", { method: "POST", body: formData });
      const payload = (await response.json().catch(() => undefined)) as
        { error?: { message?: string } } | undefined;

      if (!response.ok) {
        setError(payload?.error?.message ?? "The upload failed. Try again.");
        return;
      }

      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    } catch {
      setError("The upload could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget));
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="resume-file">Resume file</Label>
        <Input
          ref={inputRef}
          id="resume-file"
          name="file"
          type="file"
          accept=".docx,.pdf,.tex,.latex"
          disabled={busy}
          aria-describedby="resume-file-hint"
        />
        <p id="resume-file-hint" className="text-xs text-muted-foreground">
          DOCX, PDF or LaTeX · up to 10 MB. The original is stored unchanged.
        </p>
      </div>

      {error !== undefined ? (
        <Alert variant="destructive" title="Upload failed">
          {error}
        </Alert>
      ) : null}

      <div>
        <Button type="submit" disabled={busy}>
          <FileUp aria-hidden />
          {busy ? "Uploading…" : "Upload resume"}
        </Button>
      </div>
    </form>
  );
}
