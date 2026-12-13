import type { Metadata } from "next";

import { SettingsPanel } from "@/components/settings/settings-panel";
import { requirePageUser } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-serif text-2xl tracking-tight sm:text-3xl">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Your profile, password, and account controls.
        </p>
      </header>

      <SettingsPanel user={{ id: user.id, name: user.name, email: user.email }} />
    </div>
  );
}
