"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

/**
 * Sign-in / sign-up form (R-01, R-02).
 *
 * One component for both modes: the fields and validation differ only by the name input, and a
 * shared component keeps the error and pending behaviour identical.
 */
export function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const isSignUp = mode === "sign-up";

  async function submit(formData: FormData) {
    setError(undefined);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const name = String(formData.get("name") ?? "").trim();

    if (email.length === 0 || password.length === 0 || (isSignUp && name.length === 0)) {
      setError("Fill in every field.");
      return;
    }

    setBusy(true);
    try {
      const result = isSignUp
        ? await authClient.signUp.email({ name, email, password })
        : await authClient.signIn.email({ email, password });

      if (result.error) {
        setError(result.error.message ?? "That did not work. Check your details and try again.");
        return;
      }

      router.push("/resumes");
      router.refresh();
    } catch {
      setError("The request could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget));
      }}
    >
      {isSignUp ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            name="name"
            className="h-10"
            autoComplete="name"
            required
            disabled={busy}
          />
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          className="h-10"
          autoComplete="email"
          required
          disabled={busy}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          className="h-10"
          autoComplete={isSignUp ? "new-password" : "current-password"}
          minLength={isSignUp ? 12 : undefined}
          required
          disabled={busy}
          aria-describedby={isSignUp ? "password-hint" : undefined}
        />
        {isSignUp ? (
          <p id="password-hint" className="text-xs text-muted-foreground">
            At least 12 characters. Length beats complexity.
          </p>
        ) : null}
      </div>

      {error !== undefined ? (
        <Alert variant="destructive" title="Could not continue">
          {error}
        </Alert>
      ) : null}

      <Button type="submit" className="h-10 w-full" disabled={busy}>
        {busy ? <Loader2 aria-hidden className="animate-spin" /> : null}
        {isSignUp ? "Create account" : "Sign in"}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {isSignUp ? "Already have an account? " : "New here? "}
        <Link
          className="font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
          href={isSignUp ? "/sign-in" : "/sign-up"}
        >
          {isSignUp ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
