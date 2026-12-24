/**
 * Signed scans of issued documents (S1/20; REQ-027, ALG-002, THR-011, THR-012;
 * contract operations `sskSignedFileUpload` and `sskSignedFileDownload`).
 *
 * The private store is called between two transactions, never inside one (ADR-SSK-0015):
 * it may take seconds, and a transaction would hold a connection and the document that
 * long. The routes own that order; the functions here are the steps.
 *
 * The upload, so that a refusal leaves no bytes behind:
 *
 *   1. `checkSignedFileUpload`, in the first transaction: a document outside the caller's
 *      scope is `not_found`, a revoked one is `state_conflict`, and the same bytes
 *      uploaded before for this document are `duplicate` (the replay refusal; the unique
 *      key of `sql/9023` is the second copy);
 *   2. the bytes go to the store under a fresh random key;
 *   3. `recordSignedFile`, in the second transaction: step 1 once more, because the
 *      document may have changed meanwhile, then the row, bound to the content
 *      fingerprint of the issued document, after the older files that were never clean
 *      are marked superseded. When it is refused, the route removes the object.
 *
 * An object without a row remains when the process ends between the steps, or when nobody
 * can tell whether the second transaction was committed. It is an orphan; housekeeping
 * lists the store against the table (docs/ssk/penerapan.md).
 *
 * The download finds a file only when its scan is `clean` (THR-011) and checks the
 * SHA-256 of what the store returned against the one on record before a byte leaves
 * (integrity, THR-012 neighbours: a swapped object is never served).
 */
import { scopePredicate } from "./duty-order-directory";
import type { SskActorContext } from "./ssk-actor-context";
import { SskFileStoreError, type SskFileStore } from "./file-store";
import {
  MAX_SIGNED_FILE_BYTES,
  rejectionReasonOf,
  sha256Hex,
  type RejectionReason
} from "../domain/signed-file";

export type ScanStatus = "pending" | "clean" | "rejected";

export type SignedFileView = {
  id: string;
  fileSha256: string;
  byteSize: number;
  scanStatus: ScanStatus;
  /** `null` unless the check rejected the file. */
  rejectionReason: RejectionReason | null;
  uploadedAt: string;
};

type FileRow = {
  id: string;
  file_sha256: string;
  byte_size: number;
  scan_status: ScanStatus;
  scan_reason: string | null;
  created_at: Date | string;
};

function viewOf(row: FileRow): SignedFileView {
  return {
    id: row.id,
    fileSha256: row.file_sha256,
    byteSize: row.byte_size,
    scanStatus: row.scan_status,
    rejectionReason:
      row.scan_status === "rejected"
        ? rejectionReasonOf(row.scan_reason)
        : null,
    uploadedAt: new Date(row.created_at).toISOString()
  };
}

/** What a document shows of its files (REQ-027). */
export type DocumentFiles = {
  /** The clean one if there is one, else the newest that is not superseded. */
  signedFile: SignedFileView | null;
  /** Next to a clean one: the newest that has not come into force, waiting or rejected. */
  replacement: SignedFileView | null;
};

/**
 * The files each document shows; a document without any is not in the answer. Read under
 * the caller's own row level security (the policy of `sql/9024` follows the document). One
 * query for any number of documents.
 */
export async function liveSignedFiles(
  tx: Bun.SQL,
  tenantId: string,
  documentIds: readonly string[]
): Promise<Map<string, DocumentFiles>> {
  const live = new Map<string, DocumentFiles>();

  if (documentIds.length === 0) {
    return live;
  }

  const rows = (await tx`
    SELECT DISTINCT ON (f.document_id, (f.scan_status = 'clean'))
           f.document_id, f.id, f.file_sha256, f.byte_size, f.scan_status,
           f.scan_reason, f.created_at
    FROM awcms_ssk_document_files f
    WHERE f.tenant_id = ${tenantId}
      AND f.document_id = ANY(${tx.array([...documentIds], "uuid")})
      AND f.superseded_at IS NULL
    ORDER BY f.document_id, (f.scan_status = 'clean') DESC, f.created_at DESC, f.id DESC
  `) as (FileRow & { document_id: string })[];

  for (const row of rows) {
    const inForce = live.get(row.document_id);

    // The clean file of a document comes first.
    if (inForce) {
      inForce.replacement = viewOf(row);
    } else {
      live.set(row.document_id, {
        signedFile: viewOf(row),
        replacement: null
      });
    }
  }

  return live;
}

// --- upload ----------------------------------------------------------------------------------

export type UploadRefusal =
  "not_found" | "state_conflict" | "duplicate" | "scope_denied";

export type UploadOutcome =
  { outcome: "ok"; file: SignedFileView } | { outcome: UploadRefusal };

type PgErrorShape = {
  errno?: string | number;
  message?: string;
  constraint?: string;
};

/** Reads what the guards and keys of `sql/9023` and `sql/9024` refuse; `null` for anything else. */
export function classifyFileError(error: unknown): UploadRefusal | null {
  if (!(error instanceof Bun.SQL.PostgresError)) {
    return null;
  }

  const pg = error as unknown as PgErrorShape;
  const tag = /\[([A-Z_]+)\]/.exec(pg.message ?? "")?.[1] ?? null;

  switch (tag) {
    case "STATE_CONFLICT":
    case "CONTENT_MISMATCH":
    case "DOCUMENT_NOT_FOUND":
      return "state_conflict";
    default:
      break;
  }

  if (
    String(pg.errno ?? "") === "23505" &&
    pg.constraint === "awcms_ssk_document_files_replay_key"
  ) {
    return "duplicate";
  }

  if (String(pg.errno ?? "") === "42501") {
    return "scope_denied";
  }

  return null;
}

/** Whether the caller may add this file to this document now. It locks the document. */
export async function checkSignedFileUpload(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  documentId: string,
  fileSha256: string
): Promise<
  { outcome: "ok"; contentSha256: string } | { outcome: UploadRefusal }
> {
  const documents = (await tx`
    SELECT doc.status, doc.content_sha256
    FROM awcms_ssk_documents doc
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = doc.tenant_id AND d.id = doc.duty_order_id
    WHERE doc.tenant_id = ${ctx.tenantId} AND doc.id = ${documentId}::uuid
      AND ${scopePredicate(tx, ctx)}
    FOR UPDATE OF doc
  `) as { status: string; content_sha256: string }[];
  const document = documents[0];

  if (!document) {
    return { outcome: "not_found" };
  }

  if (document.status !== "issued" && document.status !== "signed") {
    return { outcome: "state_conflict" };
  }

  const earlier = (await tx`
    SELECT 1 AS found FROM awcms_ssk_document_files
    WHERE tenant_id = ${ctx.tenantId} AND document_id = ${documentId}::uuid
      AND file_sha256 = ${fileSha256}
  `) as unknown[];

  return earlier.length > 0
    ? { outcome: "duplicate" }
    : { outcome: "ok", contentSha256: document.content_sha256 };
}

/** Records a file that is in the store under `storageKey`, as pending. */
export async function recordSignedFile(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  documentId: string,
  file: { storageKey: string; fileSha256: string; byteSize: number }
): Promise<UploadOutcome> {
  const check = await checkSignedFileUpload(
    tx,
    ctx,
    documentId,
    file.fileSha256
  );

  if (check.outcome !== "ok") {
    return check;
  }

  try {
    return await tx.savepoint(async (sp) => {
      // A replacement retires the older files that never became clean; a clean one
      // stays live until its replacement is clean too (the scanner supersedes it).
      await sp`
        UPDATE awcms_ssk_document_files
        SET superseded_at = now()
        WHERE tenant_id = ${ctx.tenantId} AND document_id = ${documentId}::uuid
          AND superseded_at IS NULL AND scan_status <> 'clean'
      `;

      const rows = (await sp`
        INSERT INTO awcms_ssk_document_files
          (tenant_id, document_id, document_content_sha256, storage_key,
           file_sha256, byte_size, file_kind, created_by)
        VALUES (${ctx.tenantId}, ${documentId}::uuid, ${check.contentSha256},
                ${file.storageKey}, ${file.fileSha256}, ${file.byteSize}, 'scan',
                ${ctx.actorId}::uuid)
        RETURNING id, file_sha256, byte_size, scan_status, scan_reason, created_at
      `) as FileRow[];

      return { outcome: "ok" as const, file: viewOf(rows[0]!) };
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    const refusal = classifyFileError(error);

    if (!refusal) {
      throw error;
    }

    return { outcome: refusal };
  }
}

/** One file of a document in the caller's scope, as the contract's `SignedFile`; `null` if none. */
export async function getSignedFileView(
  tx: Bun.SQL,
  ctx: SskActorContext,
  documentId: string,
  fileId: string
): Promise<SignedFileView | null> {
  const rows = (await tx`
    SELECT f.id, f.file_sha256, f.byte_size, f.scan_status, f.scan_reason, f.created_at
    FROM awcms_ssk_document_files f
    JOIN awcms_ssk_documents doc
      ON doc.tenant_id = f.tenant_id AND doc.id = f.document_id
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = doc.tenant_id AND d.id = doc.duty_order_id
    WHERE f.tenant_id = ${ctx.tenantId} AND f.document_id = ${documentId}::uuid
      AND f.id = ${fileId}::uuid AND ${scopePredicate(tx, ctx)}
  `) as FileRow[];

  return rows[0] ? viewOf(rows[0]) : null;
}

// --- download --------------------------------------------------------------------------------

/** What the store needs to know of a file, and what its bytes must match. */
export type LocatedFile = { storageKey: string; fileSha256: string };

/** A clean file of a document in the caller's scope. */
export async function locateSignedFile(
  tx: Bun.SQL,
  ctx: SskActorContext,
  documentId: string,
  fileId: string
): Promise<
  | { outcome: "ok"; file: LocatedFile }
  | { outcome: "not_found" | "not_ready" | "rejected" }
> {
  const rows = (await tx`
    SELECT f.storage_key, f.file_sha256, f.scan_status
    FROM awcms_ssk_document_files f
    JOIN awcms_ssk_documents doc
      ON doc.tenant_id = f.tenant_id AND doc.id = f.document_id
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = doc.tenant_id AND d.id = doc.duty_order_id
    WHERE f.tenant_id = ${ctx.tenantId} AND f.document_id = ${documentId}::uuid
      AND f.id = ${fileId}::uuid AND ${scopePredicate(tx, ctx)}
  `) as { storage_key: string; file_sha256: string; scan_status: ScanStatus }[];
  const file = rows[0];

  if (!file) {
    return { outcome: "not_found" };
  }

  // THR-011: nothing is served before the scanner has said it is clean, and a
  // rejected file is never served.
  if (file.scan_status === "pending") {
    return { outcome: "not_ready" };
  }

  if (file.scan_status === "rejected") {
    return { outcome: "rejected" };
  }

  return {
    outcome: "ok",
    file: { storageKey: file.storage_key, fileSha256: file.file_sha256 }
  };
}

export type FetchOutcome =
  | { outcome: "ok"; bytes: Uint8Array }
  | {
      outcome: "object_missing" | "integrity_mismatch" | "storage_unavailable";
    };

/** The bytes of a located file, checked against the fingerprint on record. No database access. */
export async function fetchSignedFile(
  store: SskFileStore,
  file: LocatedFile
): Promise<FetchOutcome> {
  let bytes: Uint8Array | null;

  try {
    bytes = await store.get(file.storageKey, MAX_SIGNED_FILE_BYTES);
  } catch (error) {
    if (error instanceof SskFileStoreError) {
      return { outcome: "storage_unavailable" };
    }

    throw error;
  }

  if (!bytes) {
    return { outcome: "object_missing" };
  }

  return (await sha256Hex(bytes)) === file.fileSha256
    ? { outcome: "ok", bytes }
    : { outcome: "integrity_mismatch" };
}
