import { randomBytes } from "node:crypto";

/**
 * 24 hex characters, the shape MongoDB expects for an `ObjectId`.
 *
 * Application code needs the id before the document exists (artifacts are stored under
 * `u/<userId>/r/<resumeId>/…`), so ids are generated here instead of by the database.
 */
export function newObjectIdHex(): string {
  return randomBytes(12).toString("hex");
}

export function isObjectIdHex(value: string): boolean {
  return /^[0-9a-f]{24}$/.test(value);
}
