/**
 * Signed scans of issued documents (S1/20; REQ-027, ALG-002, THR-011, THR-012;
 * contract operations `sskSignedFileUpload` and `sskSignedFileDownload`).
 *
 * The upload is one transaction in this order, so a refusal never leaves bytes
 * behind and never spends anything:
 *
 *   1. the document is read in the caller's scope and locked; a document outside the
 *      scope is `not_found`, a revoked one is `state_conflict`;
 *   2. the same bytes uploaded before for this document are refused (`duplicate`:
 *      the replay refusal; the unique key of `sql/9023` is the second copy);
 *   3. the bytes go to the store under a fresh random key (a store that is missing or
 *      broken is `storage_unavailable`, and nothing else happens);
 *   4. the row is inserted, bound to the content fingerprint of the issued document,
 *      after the older files that were never clean are marked superseded. If the
 *      database refuses, the object is removed again.
 *
 * An object whose row is lost by a later rollback of the whole request is an orphan;
 * housekeeping lists the store against the table (docs/ssk/penerapan.md).
 *
 * The download reads a file only when its scan is `clean` (THR-011) and checks the
 * SHA-256 of what the store returned against the one on record before a byte leaves
 * (integrity, THR-012 neighbours: a swapped object is never served).
 */
import { scopePredicate } from "./duty-order-directory";
import type { SskActorContext } from "./ssk-actor-context";
import { SskFileStoreError, type SskFileStore } from "./file-store";
import {
  MAX_SIGNED_FILE_BYTES,
  newStorageKey,
  sha256Hex
} from "../domain/signed-file";

export type ScanStatus = "pending" | "clean" | "rejected";

export type SignedFileView = {
  id: string;
  fileSha256: string;
  byteSize: number;
  scanStatus: ScanStatus;
  uploadedAt: string;
};

type FileRow = {
  id: string;
  file_sha256: string;
  byte_size: number;
  scan_status: ScanStatus;
  created_at: Date | string;
};

function viewOf(row: FileRow): SignedFileView {
  return {
    id: row.id,
    fileSha256: row.file_sha256,
    byteSize: row.byte_size,
    scanStatus: row.scan_status,
    uploadedAt: new Date(row.created_at).toISOString()
  };
}

/**
 * The file a document shows: the clean one if there is one, else the newest that is
 * not superseded. Read under the caller's own row level security (the policy of
 * `sql/9024` follows the document). One query for any number of documents.
 */
export async function liveSignedFiles(
  tx: Bun.SQL,
  tenantId: string,
  documentIds: readonly string[]
): Promise<Map<string, SignedFileView>> {
  const live = new Map<string, SignedFileView>();

  if (documentIds.length === 0) {
    return live;
  }

  const rows = (await tx`
    SELECT DISTINCT ON (f.document_id)
           f.document_id, f.id, f.file_sha256, f.byte_size, f.scan_status, f.created_at
    FROM awcms_ssk_document_files f
    WHERE f.tenant_id = ${tenantId}
      AND f.document_id = ANY(${tx.array([...documentIds], "uuid")})
      AND f.superseded_at IS NULL
    ORDER BY f.document_id, (f.scan_status = 'clean') DESC, f.created_at DESC, f.id DESC
  `) as (FileRow & { document_id: string })[];

  for (const row of rows) {
    live.set(row.document_id, viewOf(row));
  }

  return live;
}

// --- upload ----------------------------------------------------------------------------------

export type UploadOutcome =
  | { outcome: "ok"; file: SignedFileView }
  | { outcome: "not_found" }
  | { outcome: "state_conflict" }
  | { outcome: "duplicate" }
  | { outcome: "storage_unavailable" }
  | { outcome: "scope_denied" };

type PgErrorShape = {
  errno?: string | number;
  message?: string;
  constraint?: string;
};

type UploadRefusal = "STATE_CONFLICT" | "DUPLICATE" | "SCOPE_DENIED";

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
      return "STATE_CONFLICT";
    default:
      break;
  }

  if (
    String(pg.errno ?? "") === "23505" &&
    pg.constraint === "awcms_ssk_document_files_replay_key"
  ) {
    return "DUPLICATE";
  }

  if (String(pg.errno ?? "") === "42501") {
    return "SCOPE_DENIED";
  }

  return null;
}

export async function uploadSignedFile(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  store: SskFileStore,
  documentId: string,
  upload: { bytes: Uint8Array; fileSha256: string }
): Promise<UploadOutcome> {
  const documents = (await tx`
    SELECT doc.id, doc.status, doc.content_sha256
    FROM awcms_ssk_documents doc
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = doc.tenant_id AND d.id = doc.duty_order_id
    WHERE doc.tenant_id = ${ctx.tenantId} AND doc.id = ${documentId}::uuid
      AND ${scopePredicate(tx, ctx)}
    FOR UPDATE OF doc
  `) as { id: string; status: string; content_sha256: string }[];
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
      AND file_sha256 = ${upload.fileSha256}
  `) as unknown[];

  if (earlier.length > 0) {
    return { outcome: "duplicate" };
  }

  const key = newStorageKey(ctx.tenantId);

  try {
    await store.put(key, upload.bytes);
  } catch (error) {
    if (error instanceof SskFileStoreError) {
      return { outcome: "storage_unavailable" };
    }

    throw error;
  }

  let created: SignedFileView | null = null;
  let refusal: UploadRefusal | null = null;

  try {
    await tx.savepoint(async (sp) => {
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
        VALUES (${ctx.tenantId}, ${documentId}::uuid, ${document.content_sha256},
                ${key}, ${upload.fileSha256}, ${upload.bytes.length}, 'scan',
                ${ctx.actorId}::uuid)
        RETURNING id, file_sha256, byte_size, scan_status, created_at
      `) as FileRow[];

      created = viewOf(rows[0]!);
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    refusal = classifyFileError(error);

    if (!refusal) {
      await store.remove(key).catch(() => undefined);
      throw error;
    }
  }

  if (refusal || !created) {
    // The row was refused: the object has no row, so it goes.
    await store.remove(key).catch(() => undefined);

    switch (refusal) {
      case "DUPLICATE":
        return { outcome: "duplicate" };
      case "SCOPE_DENIED":
        return { outcome: "scope_denied" };
      default:
        return { outcome: "state_conflict" };
    }
  }

  return { outcome: "ok", file: created };
}

/** One file of a document in the caller's scope, as the contract's `SignedFile`; `null` if none. */
export async function getSignedFileView(
  tx: Bun.SQL,
  ctx: SskActorContext,
  documentId: string,
  fileId: string
): Promise<SignedFileView | null> {
  const rows = (await tx`
    SELECT f.id, f.file_sha256, f.byte_size, f.scan_status, f.created_at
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

export type DownloadOutcome =
  | { outcome: "ok"; bytes: Uint8Array; fileSha256: string }
  | { outcome: "not_found" }
  | { outcome: "not_ready" }
  | { outcome: "rejected" }
  | { outcome: "object_missing" }
  | { outcome: "integrity_mismatch" }
  | { outcome: "storage_unavailable" };

export async function readSignedFile(
  tx: Bun.SQL,
  ctx: SskActorContext,
  store: SskFileStore,
  documentId: string,
  fileId: string
): Promise<DownloadOutcome> {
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

  let bytes: Uint8Array | null;

  try {
    bytes = await store.get(file.storage_key, MAX_SIGNED_FILE_BYTES);
  } catch (error) {
    if (error instanceof SskFileStoreError) {
      return { outcome: "storage_unavailable" };
    }

    throw error;
  }

  if (!bytes) {
    return { outcome: "object_missing" };
  }

  if ((await sha256Hex(bytes)) !== file.file_sha256) {
    return { outcome: "integrity_mismatch" };
  }

  return { outcome: "ok", bytes, fileSha256: file.file_sha256 };
}
