"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Gauge, KeyRound, Loader2, MonitorSmartphone, Trash2, User } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

interface SettingsPanelProps {
  user: { id: string; name: string; email: string };
}

interface DeleteErrorEnvelope {
  error?: { message?: string };
}

/**
 * Account settings (profile, password, explore, danger zone).
 *
 * Profile and password go through the better-auth client (`updateUser` /
 * `changePassword`), whose `{ data, error }` results carry server messages.
 * Account deletion uses `DELETE /api/me`, which purges the user and all of
 * their data server-side.
 */
export function SettingsPanel({ user }: SettingsPanelProps) {
  const router = useRouter();

  const [name, setName] = useState(user.name);
  const [namePending, setNamePending] = useState(false);
  const [nameSuccess, setNameSuccess] = useState<string | undefined>();
  const [nameError, setNameError] = useState<string | undefined>();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();

  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>();

  async function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setNameSuccess(undefined);
      setNameError("Enter a name.");
      return;
    }

    setNamePending(true);
    setNameSuccess(undefined);
    setNameError(undefined);
    try {
      const result = await authClient.updateUser({ name: trimmed });
      if (result.error) {
        setNameError(result.error.message ?? "Your name could not be updated. Try again.");
        return;
      }
      setNameSuccess("Name updated.");
      router.refresh();
    } catch {
      setNameError("Your name could not be updated. Check your connection and try again.");
    } finally {
      setNamePending(false);
    }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordSuccess(undefined);
    setPasswordError(undefined);

    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }

    setPasswordPending(true);
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: false,
      });
      if (result.error) {
        setPasswordError(result.error.message ?? "Your password could not be changed. Try again.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess("Password changed.");
    } catch {
      setPasswordError("Your password could not be changed. Check your connection and try again.");
    } finally {
      setPasswordPending(false);
    }
  }

  async function deleteAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleteConfirm !== "DELETE" || deletePending) return;

    setDeletePending(true);
    setDeleteError(undefined);
    try {
      const response = await fetch("/api/me", { method: "DELETE" });
      if (!response.ok) {
        const payload = (await response.json().catch(() => undefined)) as
          DeleteErrorEnvelope | undefined;
        setDeleteError(payload?.error?.message ?? "Your account could not be deleted. Try again.");
        return;
      }

      await authClient.signOut().catch(() => undefined);
      router.push("/sign-in");
      router.refresh();
    } catch {
      setDeleteError("Your account could not be deleted. Check your connection and try again.");
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <User aria-hidden className="size-4" />
            Profile
          </CardTitle>
          <CardDescription>Your name and email as they appear on your account.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={(event) => void saveName(event)}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-email">Email</Label>
              <Input id="settings-email" type="email" value={user.email} readOnly />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-name">Name</Label>
              <Input
                id="settings-name"
                name="name"
                autoComplete="name"
                value={name}
                disabled={namePending}
                onChange={(event) => setName(event.target.value)}
              />
            </div>

            {nameError !== undefined ? (
              <Alert variant="destructive" title="Name not updated">
                {nameError}
              </Alert>
            ) : null}
            {nameSuccess !== undefined ? (
              <p role="status" className="text-sm text-success">
                {nameSuccess}
              </p>
            ) : null}

            <div>
              <Button type="submit" disabled={namePending}>
                {namePending ? <Loader2 aria-hidden className="animate-spin" /> : null}
                {namePending ? "Saving…" : "Save name"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound aria-hidden className="size-4" />
            Password
          </CardTitle>
          <CardDescription>Change the password you sign in with.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={(event) => void changePassword(event)}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-current-password">Current password</Label>
              <Input
                id="settings-current-password"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                disabled={passwordPending}
                required
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-new-password">New password</Label>
              <Input
                id="settings-new-password"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                disabled={passwordPending}
                required
                onChange={(event) => setNewPassword(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">At least 8 characters.</p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-confirm-password">Confirm new password</Label>
              <Input
                id="settings-confirm-password"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                disabled={passwordPending}
                required
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </div>

            {passwordError !== undefined ? (
              <Alert variant="destructive" title="Password not changed">
                {passwordError}
              </Alert>
            ) : null}
            {passwordSuccess !== undefined ? (
              <p role="status" className="text-sm text-success">
                {passwordSuccess}
              </p>
            ) : null}

            <div>
              <Button type="submit" disabled={passwordPending}>
                {passwordPending ? <Loader2 aria-hidden className="animate-spin" /> : null}
                {passwordPending ? "Changing…" : "Change password"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base">Explore</CardTitle>
          <CardDescription>More of your account, in one place.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2">
            <li>
              <Link
                href="/settings/sessions"
                className="flex items-center gap-3 rounded-lg border border-border px-4 py-3 transition-colors hover:bg-accent/50"
              >
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
                >
                  <MonitorSmartphone className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">Sessions</span>
                  <span className="block text-sm text-muted-foreground">
                    See where you&apos;re signed in and revoke other sessions.
                  </span>
                </span>
              </Link>
            </li>
            <li>
              <Link
                href="/resumes"
                className="flex items-center gap-3 rounded-lg border border-border px-4 py-3 transition-colors hover:bg-accent/50"
              >
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
                >
                  <Gauge className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">Usage &amp; limits</span>
                  <span className="block text-sm text-muted-foreground">
                    Daily caps and budget status live with your resumes.
                  </span>
                </span>
              </Link>
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card className="border-destructive/40 shadow-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-destructive">
            <Trash2 aria-hidden className="size-4" />
            Delete account
          </CardTitle>
          <CardDescription>
            This permanently deletes your account, resumes, versions, chats and usage. This cannot
            be undone.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={(event) => void deleteAccount(event)}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-delete-confirm">Type DELETE to confirm</Label>
              <Input
                id="settings-delete-confirm"
                name="deleteConfirm"
                value={deleteConfirm}
                disabled={deletePending}
                placeholder="Type DELETE to confirm"
                autoComplete="off"
                onChange={(event) => setDeleteConfirm(event.target.value)}
              />
            </div>

            {deleteError !== undefined ? (
              <Alert variant="destructive" title="Account not deleted">
                {deleteError}
              </Alert>
            ) : null}

            <div>
              <Button
                type="submit"
                variant="destructive"
                disabled={deleteConfirm !== "DELETE" || deletePending}
              >
                {deletePending ? <Loader2 aria-hidden className="animate-spin" /> : null}
                {deletePending ? "Deleting…" : "Delete account"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
