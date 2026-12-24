/**
 * The pure rules of the document screens (issue S1/18): what a signed file must
 * look like before the screen sends it, which documents can be revoked and
 * uploaded to, and how a size is written. The server checks all of it again (size,
 * type from the content, scan, binding to the issued document); these only keep
 * the screen from sending what it already knows will be refused. The browser side
 * of each TST scenario is in `tests/ssk-mock/ssk-document.e2e.ts`.
 */
import type {
  SskDocument,
  SskDutyOrder,
  SskSignedFile
} from "./ssk-api-client";

/** NFR-07: a signed file is at most 10 MB (`awcms_ssk_document_files.byte_size`). */
export const MAX_SIGNED_FILE_BYTES = 10_485_760;

/** The first bytes of every PDF: `%PDF-`. */
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

export type FileProblem = "empty" | "too_large" | "not_pdf";

/**
 * What is wrong with the chosen file, judged from its content and not from its
 * name: a file called `scan.pdf` that does not start with `%PDF-` is not a PDF
 * (TST-027-2).
 */
export async function checkSignedFile(file: Blob): Promise<FileProblem | null> {
  if (file.size === 0) return "empty";
  if (file.size > MAX_SIGNED_FILE_BYTES) return "too_large";

  const head = new Uint8Array(
    await file.slice(0, PDF_MAGIC.length).arrayBuffer()
  );

  return PDF_MAGIC.every((byte, index) => head[index] === byte)
    ? null
    : "not_pdf";
}

/** `2,3 MB`, `340 KB`: the size of a stored file as a person reads it. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) {
    const size = (bytes / 1_048_576).toFixed(1);

    return `${size.replace(".0", "").replace(".", ",")} MB`;
  }
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;

  return `${bytes} B`;
}

/** An ST is revoked by its final approver and takes its SPD with it (ALG-002 invariant 5). */
export function canRevoke(document: SskDocument): boolean {
  return document.documentType === "st" && document.status !== "revoked";
}

/** A revoked letter takes no file; any other can take one, a new file replaces the old. */
export function canUpload(document: SskDocument): boolean {
  return document.status !== "revoked";
}

/** How many of each kind a set of documents holds. */
export function countByType(documents: readonly SskDocument[]): {
  st: number;
  spd: number;
} {
  return {
    st: documents.filter((document) => document.documentType === "st").length,
    spd: documents.filter((document) => document.documentType === "spd").length
  };
}

/**
 * How often the letter screen looks for the result of a check, and how many times: until
 * the monitoring calls the scan late (`SSK_METRIC_LIMITS.pendingScanSeconds`).
 */
export const LOOK_EVERY_MS = 10_000;
export const LOOKS = 90;

export type FileOfLetter = { document: SskDocument; file: SskSignedFile };

/** Not those of a revoked letter: the scan leaves them as they are (TST-027-6). */
const filesThatCount = (documents: readonly SskDocument[]): FileOfLetter[] =>
  documents
    .filter(({ status }) => status !== "revoked")
    .flatMap((document) =>
      [document.signedFile, document.replacement].flatMap((file) =>
        file ? { document, file } : []
      )
    );

/** The files that still wait for their check. */
export function waitingFiles(
  documents: readonly SskDocument[]
): SskSignedFile[] {
  return filesThatCount(documents)
    .map(({ file }) => file)
    .filter(({ scanStatus }) => scanStatus === "pending");
}

/** The files of `awaited` whose check has ended. */
export function judgedFiles(
  documents: readonly SskDocument[],
  awaited: ReadonlySet<string>
): FileOfLetter[] {
  return filesThatCount(documents).filter(
    ({ file }) => file.scanStatus !== "pending" && awaited.has(file.id)
  );
}

/**
 * Whether the duty order was read before its ST last changed: the two are signed together
 * and revoked together (ALG-002), so the ST with another status is the newer answer.
 */
export function orderIsBehind(
  order: Pick<SskDutyOrder, "status">,
  documents: readonly SskDocument[]
): boolean {
  return documents.some(
    ({ documentType, status }) =>
      documentType === "st" && status !== order.status
  );
}

/** A calendar day in the form the contract sends: `2027-02-03`. */
export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
