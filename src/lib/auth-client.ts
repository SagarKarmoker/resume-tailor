"use client";

import { createAuthClient } from "better-auth/react";

/**
 * Browser auth client. Relative URL by design: cookies must be first-party, and the app is
 * served from the same origin as `/api/auth` (ADR-0007).
 */
export const authClient = createAuthClient();
