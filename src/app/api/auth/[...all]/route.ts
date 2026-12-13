import { toNextJsHandler } from "better-auth/next-js";

import { getAuth } from "@/lib/auth";

/**
 * better-auth catch-all route (R-01, R-02, R-04, R-09).
 *
 * The auth instance is resolved per request so the module can be imported while Next collects
 * route data at build time.
 */
export const { GET, POST } = toNextJsHandler((request: Request) => getAuth().handler(request));
