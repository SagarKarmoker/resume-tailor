"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MonitorSmartphone, Smartphone } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";

/**
 * Active sessions (US-04).
 *
 * Uses the better-auth client's inferred session endpoints: `listSessions()`
 * (`GET /list-sessions`) for the list and `revokeSession({ token })`
 * (`POST /revoke-session`) to sign out another session. The current session is
 * identified via `useSession()` and cannot be revoked from here — use the
 * regular sign-out control for that.
 */
interface SessionRow {
  id?: string;
  token?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt?: Date | string;
  expiresAt?: Date | string;
}

const dateTimeFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDateTime(value: Date | string | null | undefined): string {
  if (value === undefined || value === null || value === "") return "—";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : dateTimeFormat.format(date);
}

const MOBILE_USER_AGENT = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

function isMobileUserAgent(userAgent: string | null | undefined): boolean {
  return userAgent !== undefined && userAgent !== null && MOBILE_USER_AGENT.test(userAgent);
}

export function SessionsPanel() {
  const { data: sessionData } = authClient.useSession();
  const currentToken = sessionData?.session?.token;
  const currentId = sessionData?.session?.id;

  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const [revokingToken, setRevokingToken] = useState<string | undefined>();

  const loadSessions = useCallback(async () => {
    try {
      const result = await authClient.listSessions();
      if (result.error) {
        setError(result.error.message ?? "Sessions could not be loaded. Try again.");
        setSessions([]);
        return;
      }
      setError(undefined);
      setSessions((result.data ?? []) as unknown as SessionRow[]);
    } catch {
      setError("Sessions could not be loaded. Check your connection and try again.");
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function revoke(token: string) {
    setError(undefined);
    setRevokingToken(token);
    try {
      const result = await authClient.revokeSession({ token });
      if (result.error) {
        setError(result.error.message ?? "That session could not be signed out. Try again.");
        return;
      }
      await loadSessions();
    } catch {
      setError("That session could not be signed out. Check your connection and try again.");
    } finally {
      setRevokingToken(undefined);
    }
  }

  return (
    <Card className="shadow-card">
      <CardHeader>
        <CardTitle className="text-base">Active sessions</CardTitle>
        <CardDescription>
          Devices signed in to your account. Sign out a session to revoke it on that device.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error !== undefined ? (
          <Alert variant="destructive" title="Sessions">
            {error}
          </Alert>
        ) : null}

        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-busy="true">
            <Loader2 aria-hidden className="animate-spin" />
            Loading sessions…
          </p>
        ) : sessions === null || sessions.length === 0 ? (
          <div className="flex flex-col gap-1 py-2">
            <p className="text-sm font-medium">No active sessions found.</p>
            <p className="text-sm text-muted-foreground">
              Sign in from a phone or another browser and that device will appear here, where you
              can sign it out.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {sessions.map((session, index) => {
              const isCurrent =
                (currentToken !== undefined && session.token === currentToken) ||
                (currentId !== undefined && session.id === currentId);
              const token = session.token;
              const busy = token !== undefined && revokingToken === token;
              const DeviceIcon = isMobileUserAgent(session.userAgent)
                ? Smartphone
                : MonitorSmartphone;

              return (
                <li
                  key={session.id ?? token ?? index}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border px-4 py-3"
                >
                  <span
                    aria-hidden
                    className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
                  >
                    <DeviceIcon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {session.userAgent ? (
                        <span className="min-w-0 truncate">{session.userAgent}</span>
                      ) : (
                        <span>Unknown device</span>
                      )}
                      {isCurrent ? <Badge variant="success">this device</Badge> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {session.ipAddress ? `${session.ipAddress} · ` : ""}
                      Signed in {formatDateTime(session.createdAt)}
                      {session.expiresAt ? ` · expires ${formatDateTime(session.expiresAt)}` : ""}
                    </p>
                  </div>
                  {isCurrent || token === undefined ? null : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || revokingToken !== undefined}
                      aria-label={`Revoke session from ${session.ipAddress ?? session.userAgent ?? "unknown device"}`}
                      onClick={() => void revoke(token)}
                    >
                      {busy ? "Signing out…" : "Sign out"}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
