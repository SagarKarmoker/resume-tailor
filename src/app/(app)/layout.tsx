import Link from "next/link";

import { AppNav } from "@/app/(app)/app-nav";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { requirePageUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();

  return (
    <div className="flex min-h-dvh lg:flex-row">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-border bg-card/60 lg:flex">
        <div className="flex flex-col gap-1 px-6 pt-6 pb-4">
          <Link href="/" className="font-serif text-lg font-semibold tracking-tight">
            Job Hunter
          </Link>
          <p className="text-sm text-muted-foreground">Resume Modifier</p>
        </div>
        <div className="px-3">
          <AppNav />
        </div>
        <div className="mt-auto flex flex-col gap-1 border-t border-border px-3 py-4">
          <p className="truncate px-3 text-xs text-muted-foreground" title={user.email}>
            {user.email}
          </p>
          <SignOutButton className="w-full justify-start" />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 flex-col">
              <Link href="/" className="font-serif text-lg font-semibold tracking-tight">
                Job Hunter
              </Link>
              <p className="text-xs text-muted-foreground">Resume Modifier</p>
            </div>
            <SignOutButton />
          </div>
          <div className="px-4 pb-3 sm:px-6">
            <AppNav variant="mobile" />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
