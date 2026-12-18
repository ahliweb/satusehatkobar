/**
 * The canonical form and the fingerprint of the content a round freezes
 * (ALG-002: "kunci JSON diurutkan, angka uang berupa string, tanpa spasi, UTF-8
 * NFC").
 *
 * `canonicalJson` writes a value with every object key in code unit order, no
 * whitespace, every string normalised to NFC, and integers as plain digits. A
 * number that is not a safe integer is refused: money is always text, so a binary
 * fraction can never reach a fingerprint. `contentSha256` is the lower-case hex
 * SHA-256 of that text encoded as UTF-8. Fixed test vectors (tests/ssk-duty-order-
 * snapshot.test.ts) keep a second implementation from drifting.
 *
 * Pure: no database and no clock.
 */
import { createHash } from "node:crypto";

export type CanonicalValue =
  | string
  | number
  | boolean
  | null
  | readonly CanonicalValue[]
  | { readonly [key: string]: CanonicalValue | undefined };

function quote(text: string): string {
  return JSON.stringify(text.normalize("NFC"));
}

export function canonicalJson(value: CanonicalValue): string {
  if (value === null) {
    return "null";
  }

  switch (typeof value) {
    case "string":
      return quote(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isSafeInteger(value)) {
        throw new Error(
          "ssk snapshot: only whole numbers are written as numbers; money is text"
        );
      }

      return String(value);
    default:
      break;
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item as CanonicalValue)).join(",")}]`;
  }

  const record = value as {
    readonly [key: string]: CanonicalValue | undefined;
  };
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return `{${keys
    .map(
      (key) => `${quote(key)}:${canonicalJson(record[key] as CanonicalValue)}`
    )
    .join(",")}}`;
}

export function contentSha256(value: CanonicalValue): string {
  return createHash("sha256")
    .update(canonicalJson(value), "utf8")
    .digest("hex");
}

/** An employee number with all but its last four characters hidden (REQ-035). Short values are hidden whole. */
export function maskEmployeeNumber(value: string | null): string | null {
  if (value === null || value.trim() === "") {
    return null;
  }

  const text = value.trim();

  if (text.length <= 8) {
    return "•".repeat(text.length);
  }

  return `${"•".repeat(text.length - 4)}${text.slice(-4)}`;
}
