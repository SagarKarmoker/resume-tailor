"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** Sign-out control (R-09): revokes the session server-side, then returns to the landing page. */
export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await authClient.signOut().catch(() => undefined);
        router.push("/");
        router.refresh();
      }}
    >
      <LogOut aria-hidden />
      {busy ? "Signing out…" : "Sign out"}
    </Button>
  );
}
