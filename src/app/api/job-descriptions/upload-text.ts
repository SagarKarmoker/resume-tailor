/** Helpers for the multipart job-description upload path (kept out of `route.ts`, whose
 * exports Next type-checks strictly). */

export function isTextUpload(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.endsWith(".txt") || lower.endsWith(".md");
}

/** Decode a `.txt`/`.md` upload as UTF-8. */
export function decodeTextUpload(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

/** Title derived from an upload filename: basename without its last extension. */
export function filenameTitle(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const withoutExt = base.replace(/\.[^.]+$/, "");
  return withoutExt.trim().length > 0 ? withoutExt.trim() : "Job description";
}
