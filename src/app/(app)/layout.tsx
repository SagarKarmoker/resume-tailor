import Link from "next/link";
import { FileStack, MessageSquare, MonitorSmartphone, Settings } from "lucide-react";

import { SignOutButton } from "@/components/auth/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { requirePageUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const navigation = [
  { href: "/resumes", label: "Resumes", icon: FileStack, available: true },
  { href: "/chat", label: "Chat", icon: MessageSquare, available: false },
  { href: "/settings", label: "Settings", icon: Settings, available: false },
  { href: "/settings/sessions", label: "Sessions", icon: MonitorSmartphone, available: true },
] as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <aside className="flex shrink-0 flex-col gap-6 border-b border-border px-4 py-4 lg:w-64 lg:border-b-0 lg:border-r lg:px-5 lg:py-6">
        <Link href="/" className="text-base font-semibold tracking-tight">
          Resume Modifier
        </Link>
        <nav aria-label="Main" className="flex gap-1 lg:flex-col">
          {navigation.map(({ href, label, icon: Icon, available }) =>
            available ? (
              <Link
                key={href}
                href={href}
                className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                <Icon aria-hidden className="size-4" />
                {label}
              </Link>
            ) : (
              <span
                key={href}
                aria-disabled="true"
                className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground"
              >
                <Icon aria-hidden className="size-4" />
                {label}
                <Badge variant="muted" className="ml-auto">
                  later
                </Badge>
              </span>
            ),
          )}
        </nav>
        <div className="mt-auto flex flex-col gap-1 border-t border-border pt-4">
          <p className="truncate px-3 text-xs text-muted-foreground" title={user.email}>
            {user.email}
          </p>
          <SignOutButton />
        </div>
      </aside>
      <main className="flex-1 px-4 py-6 sm:px-8">{children}</main>
    </div>
  );
}
