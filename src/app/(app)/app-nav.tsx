"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileStack, MessageSquare, MonitorSmartphone, Settings } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const navigation = [
  { href: "/resumes", label: "Resumes", icon: FileStack, available: true },
  { href: "/chat", label: "Chat", icon: MessageSquare, available: false },
  { href: "/settings", label: "Settings", icon: Settings, available: false },
  { href: "/settings/sessions", label: "Sessions", icon: MonitorSmartphone, available: true },
] as const;

/**
 * Main navigation for the app shell. Client component so the active item can
 * be marked with aria-current="page" from the current pathname; unavailable
 * items stay disabled placeholders.
 */
export function AppNav({ variant = "sidebar" }: { variant?: "sidebar" | "mobile" }) {
  const pathname = usePathname();
  const isMobile = variant === "mobile";

  return (
    <nav
      aria-label="Main"
      className={cn(isMobile ? "flex gap-1 overflow-x-auto" : "flex flex-col gap-1")}
    >
      {navigation.map(({ href, label, icon: Icon, available }) => {
        if (!available) {
          // Placeholders would crowd the small-screen row; they stay sidebar-only.
          if (isMobile) return null;
          return (
            <span
              key={href}
              aria-disabled="true"
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground",
                isMobile && "shrink-0 whitespace-nowrap",
              )}
            >
              <Icon aria-hidden className="size-4" />
              {label}
              {!isMobile ? (
                <Badge variant="muted" className="ml-auto">
                  later
                </Badge>
              ) : null}
            </span>
          );
        }

        const active = pathname === href || pathname.startsWith(`${href}/`);

        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-accent",
              active && "bg-accent text-accent-foreground",
              isMobile && "shrink-0 whitespace-nowrap",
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
