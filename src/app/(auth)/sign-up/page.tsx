import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthForm } from "@/components/auth/auth-form";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Create account" };
export const dynamic = "force-dynamic";

export default async function SignUpPage() {
  const session = await getSession();
  if (session?.user) redirect("/resumes");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-2xl tracking-tight">Create your account</h1>
        <p className="text-sm text-muted-foreground">
          One account holds your resumes, versions and conversations.
        </p>
      </header>
      <AuthForm mode="sign-up" />
    </div>
  );
}
