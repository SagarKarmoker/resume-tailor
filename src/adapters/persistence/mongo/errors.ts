/**
 * Driver error classification, kept free of runtime imports so it is safe to unit test.
 *
 * MongoDB reports duplicate-key violations with driver error code 11000. Mapping it here (rather
 * than at call sites) keeps the HTTP edge from ever seeing a driver error.
 */
export function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}
