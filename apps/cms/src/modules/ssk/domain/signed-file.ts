/**
 * What the upload of a signed scan checks before anything is stored (REQ-027, NFR-07,
 * THR-011; contract `sskSignedFileUpload`). Pure: bytes in, a verdict out.
 *
 *   - the declared type must be `application/pdf` (`415 UNSUPPORTED_FILE` otherwise);
 *   - the size is at most 10 MiB, and the body is read under that ceiling, never
 *     whole (`413 PAYLOAD_TOO_LARGE`);
 *   - the TYPE IS DECIDED FROM THE CONTENT, never from the name or the header: a PDF
 *     starts with `%PDF-` at byte zero and ends with an `%%EOF` marker. A text file
 *     named `scan.pdf` is refused and nothing is stored;
 *   - the SHA-256 is computed here, from the bytes the server received, and is the
 *     fingerprint the operator sees.
 *
 * Whether the content is malicious is a different question and belongs to the scanner
 * (S1/21): passing these checks only means "this is shaped like a PDF". What the uploader
 * is told when the check rejects a file is `rejectionReasonOf`.
 */
import type { PdfRefusal } from "./pdf-inspection";

/** NFR-07: the largest scan accepted, in bytes (10 MiB). */
export const MAX_SIGNED_FILE_BYTES = 10 * 1024 * 1024;

export const SIGNED_FILE_CONTENT_TYPE = "application/pdf";

/** How far from the end the `%%EOF` marker may sit (trailing newlines, padding). */
const EOF_WINDOW_BYTES = 2048;

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // "%PDF-"
const EOF_MARKER = [0x25, 0x25, 0x45, 0x4f, 0x46] as const; // "%%EOF"

/** `application/pdf`, with or without parameters, in any letter case; nothing else. */
export function isPdfContentType(header: string | null): boolean {
  if (header === null) {
    return false;
  }

  const mediaType = header.split(";", 1)[0]?.trim().toLowerCase();

  return mediaType === SIGNED_FILE_CONTENT_TYPE;
}

function startsWithPdfMagic(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_MAGIC.length + 3) {
    return false;
  }

  for (let index = 0; index < PDF_MAGIC.length; index += 1) {
    if (bytes[index] !== PDF_MAGIC[index]) {
      return false;
    }
  }

  // `%PDF-1.7`, `%PDF-2.0`: a digit, a dot, a digit.
  const major = bytes[5]!;
  const dot = bytes[6]!;
  const minor = bytes[7]!;

  return (
    major >= 0x31 &&
    major <= 0x32 &&
    dot === 0x2e &&
    minor >= 0x30 &&
    minor <= 0x39
  );
}

function endsWithEofMarker(bytes: Uint8Array): boolean {
  const from = Math.max(PDF_MAGIC.length, bytes.length - EOF_WINDOW_BYTES);

  for (
    let start = bytes.length - EOF_MARKER.length;
    start >= from;
    start -= 1
  ) {
    let match = true;

    for (let index = 0; index < EOF_MARKER.length; index += 1) {
      if (bytes[start + index] !== EOF_MARKER[index]) {
        match = false;
        break;
      }
    }

    if (match) {
      return true;
    }
  }

  return false;
}

export type SignedFileVerdict =
  | { ok: true; byteSize: number }
  | { ok: false; reason: "empty" | "too_large" | "not_pdf" };

/** Why a file was rejected, as far as its uploader can act on it (contract `SignedFile`). */
export type RejectionReason =
  "encrypted" | "active_content" | "damaged" | "infected";

/**
 * The codes the check gives by itself (`application/file-scan.ts`). Keyed by their types, so
 * a check that learns to refuse something else does not compile before it says what the
 * uploader is told.
 */
const CHECK_CODES: Record<
  | PdfRefusal
  | `type_${Extract<SignedFileVerdict, { ok: false }>["reason"]}`
  | "fingerprint_mismatch",
  RejectionReason
> = {
  encrypted: "encrypted",
  script: "active_content",
  launch_action: "active_content",
  embedded_file: "active_content",
  rich_media: "active_content",
  form_submission: "active_content",
  type_empty: "damaged",
  type_too_large: "damaged",
  type_not_pdf: "damaged",
  fingerprint_mismatch: "damaged"
};

/**
 * Every other code is a finding of the scanner. Its name for it helps nobody who only wants
 * to upload a letter, so it stays in the database and in the log.
 */
export function rejectionReasonOf(code: string | null): RejectionReason {
  return code !== null && Object.hasOwn(CHECK_CODES, code)
    ? CHECK_CODES[code as keyof typeof CHECK_CODES]
    : "infected";
}

/** Decides, from the content alone, whether the bytes are shaped like a PDF within the ceiling. */
export function judgeSignedFile(bytes: Uint8Array): SignedFileVerdict {
  if (bytes.length === 0) {
    return { ok: false, reason: "empty" };
  }

  if (bytes.length > MAX_SIGNED_FILE_BYTES) {
    return { ok: false, reason: "too_large" };
  }

  if (!startsWithPdfMagic(bytes) || !endsWithEofMarker(bytes)) {
    return { ok: false, reason: "not_pdf" };
  }

  return { ok: true, byteSize: bytes.length };
}

/** Lower-case hexadecimal SHA-256 of the bytes. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);

  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

/**
 * A new object key: random, lower case, and naming nobody. The tenant id is a prefix
 * for the operator's housekeeping only; it is not a secret and it is not personal
 * data. The key never carries a file name, a number or a person.
 */
export function newStorageKey(tenantId: string): string {
  return `ssk-files/${tenantId}/${crypto.randomUUID()}`;
}
