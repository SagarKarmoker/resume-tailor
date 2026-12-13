import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthForm } from "@/components/auth/auth-form";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function SignInPage() {
  const session = await getSession();
  if (session?.user) redirect("/resumes");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-2xl tracking-tight">Sign in</h1>
        <p className="text-sm text-muted-foreground">Email and password, nothing else.</p>
      </header>
      <AuthForm mode="sign-in" />
    </div>
  );
}
