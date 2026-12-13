import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuth } from "@/lib/auth";
import { AppError } from "@/lib/errors";

/**
 * Session helpers.
 *
 * `requireUser()` is the only way a route learns who is calling: it throws `UNAUTHENTICATED`
 * so the shared handler turns that into a 401 envelope, and it never accepts a user id from the
 * request (R-07).
 */
export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export async function getSession() {
  return getAuth().api.getSession({ headers: await headers() });
}

export async function requireUser(): Promise<SessionUser> {
  const session = await getSession();
  if (!session?.user) {
    throw new AppError("UNAUTHENTICATED", "Sign in to continue");
  }

  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
  };
}

/** Page-level guard: redirects instead of throwing, for server components. */
export async function requirePageUser(): Promise<SessionUser> {
  const session = await getSession();
  if (!session?.user) redirect("/sign-in");

  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
  };
}
