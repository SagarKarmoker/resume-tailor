import type { Metadata } from "next";

import { SessionsPanel } from "@/components/auth/sessions-panel";

export const metadata: Metadata = { title: "Sessions" };

export default function SessionsPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Sessions</h1>
        <p className="text-sm text-muted-foreground">
          Devices currently signed in to your account.
        </p>
      </div>

      <SessionsPanel />
    </div>
  );
}
