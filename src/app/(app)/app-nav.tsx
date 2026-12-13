"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileStack, MessageSquare, MonitorSmartphone, ScanSearch, Settings } from "lucide-react";

import { cn } from "@/lib/utils";

const navigation = [
  { href: "/resumes", label: "Resumes", icon: FileStack },
  { href: "/chat", label: "Chat", icon: MessageSquare },
  { href: "/ats-checker", label: "ATS Checker", icon: ScanSearch },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/settings/sessions", label: "Sessions", icon: MonitorSmartphone },
] as const;

/**
 * Main navigation for the app shell. Client component so the active item can
 * be marked with aria-current="page" from the current pathname.
 */
export function AppNav({ variant = "sidebar" }: { variant?: "sidebar" | "mobile" }) {
  const pathname = usePathname();
  const isMobile = variant === "mobile";
  // Longest matching href wins, so /settings/sessions marks only Sessions active.
  const activeHref = navigation
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav
      aria-label="Main"
      className={cn(isMobile ? "flex gap-1 overflow-x-auto" : "flex flex-col gap-1")}
    >
      {navigation.map(({ href, label, icon: Icon }) => {
        const active = href === activeHref;

        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium hover:bg-accent sm:px-3",
              active && "bg-accent text-accent-foreground",
              // Compact mobile row: icons hide on very small screens so all five fit.
              isMobile && "shrink-0 whitespace-nowrap max-sm:[&_svg]:hidden",
            )}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
