/**
 * Reads of issued documents and of the number book (issue S1/19; contract operations
 * `sskDocumentList`, `sskDocumentGet` and `sskNumberLedger`).
 *
 * Every function takes the context of `enterSskActorContext` and adds the scope
 * predicate of the duty order to its own SQL: a document is as visible as the order
 * it belongs to (the API's copy; the policy of `sql/9002` is the second). The answer
 * carries metadata only: never the snapshot, which holds the full employee numbers
 * and is read by the print form alone (REQ-035). `signedFile` is the file a document shows
 * (the clean one, else the newest that is not superseded), `null` before any upload;
 * `replacement` is the one that waits or was rejected next to a clean one.
 */
import {
  encodeKeysetCursor,
  keysetCursorCreatedAtSql,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import { likePattern } from "./master-data-support";
import { liveSignedFiles, type DocumentFiles } from "./signed-file";
import { scopePredicate } from "./duty-order-directory";
import type { SskActorContext } from "./ssk-actor-context";

export type DocumentStatus = "issued" | "signed" | "revoked";

export type DocumentView = {
  id: string;
  dutyOrderId: string;
  documentType: "st" | "spd";
  memberId: string | null;
  number: string;
  datedOn: string;
  templateVersion: number;
  status: DocumentStatus;
  contentSha256: string;
  revokeReason: string | null;
} & DocumentFiles;

type DocumentRow = {
  id: string;
  duty_order_id: string;
  document_type: "st" | "spd";
  member_id: string | null;
  formatted: string;
  dated_on: string;
  template_version: number;
  status: DocumentStatus;
  content_sha256: string;
  revoke_reason: string | null;
};

const DOCUMENT_COLUMNS = (tx: Bun.SQL) => tx`
  doc.id, doc.duty_order_id, doc.document_type, doc.member_id, n.formatted,
  to_char(doc.dated_on, 'YYYY-MM-DD') AS dated_on,
  t.version::int AS template_version, doc.status, doc.content_sha256,
  doc.revoke_reason
`;

const NO_FILES: DocumentFiles = { signedFile: null, replacement: null };

function viewOf(row: DocumentRow, files = NO_FILES): DocumentView {
  return {
    id: row.id,
    dutyOrderId: row.duty_order_id,
    documentType: row.document_type,
    memberId: row.member_id,
    number: row.formatted,
    datedOn: row.dated_on,
    templateVersion: row.template_version,
    status: row.status,
    contentSha256: row.content_sha256,
    signedFile: files.signedFile,
    replacement: files.replacement,
    revokeReason: row.revoke_reason
  };
}

/**
 * The documents of one duty order, the ST first and then the travel orders in the
 * order of their executors, or `null` when the order is outside the actor's scope
 * (the caller answers 404, identical to an order that does not exist).
 */
export async function listDocumentsOfOrder(
  tx: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string
): Promise<DocumentView[] | null> {
  const rows = (await tx`
    SELECT ${DOCUMENT_COLUMNS(tx)}
    FROM awcms_ssk_duty_orders d
    LEFT JOIN awcms_ssk_documents doc
      ON doc.tenant_id = d.tenant_id AND doc.duty_order_id = d.id
    LEFT JOIN awcms_ssk_document_numbers n
      ON n.tenant_id = doc.tenant_id AND n.id = doc.number_id
    LEFT JOIN awcms_ssk_document_templates t
      ON t.tenant_id = doc.tenant_id AND t.id = doc.template_id
    LEFT JOIN awcms_ssk_duty_order_members m
      ON m.tenant_id = doc.tenant_id AND m.id = doc.member_id
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${dutyOrderId}::uuid
      AND ${scopePredicate(tx, ctx)}
    ORDER BY (doc.document_type = 'st') DESC NULLS LAST, m.sort_no NULLS FIRST,
             doc.created_at, doc.id
  `) as (DocumentRow | { id: null })[];

  if (rows.length === 0) {
    return null;
  }

  const documents = rows.filter((row): row is DocumentRow => row.id !== null);
  const files = await liveSignedFiles(
    tx,
    ctx.tenantId,
    documents.map((row) => row.id)
  );

  return documents.map((row) => viewOf(row, files.get(row.id)));
}

/** One document if its duty order is in the actor's scope, otherwise `null`. */
export async function getDocumentView(
  tx: Bun.SQL,
  ctx: SskActorContext,
  documentId: string
): Promise<DocumentView | null> {
  const rows = (await tx`
    SELECT ${DOCUMENT_COLUMNS(tx)}
    FROM awcms_ssk_documents doc
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = doc.tenant_id AND d.id = doc.duty_order_id
    JOIN awcms_ssk_document_numbers n
      ON n.tenant_id = doc.tenant_id AND n.id = doc.number_id
    JOIN awcms_ssk_document_templates t
      ON t.tenant_id = doc.tenant_id AND t.id = doc.template_id
    WHERE doc.tenant_id = ${ctx.tenantId} AND doc.id = ${documentId}::uuid
      AND ${scopePredicate(tx, ctx)}
  `) as DocumentRow[];

  if (!rows[0]) {
    return null;
  }

  const files = await liveSignedFiles(tx, ctx.tenantId, [rows[0].id]);

  return viewOf(rows[0], files.get(rows[0].id));
}

// --- the number book ------------------------------------------------------------------------

export type NumberEntry = {
  formatted: string;
  value: number;
  documentType: "st" | "spd";
  year: number;
  status: "issued" | "void";
  voidReason: string | null;
  documentId: string;
};

export const NUMBER_BOOK_PAGE_SIZES = [10, 25, 50] as const;

export type NumberBookFilters = {
  search: string | null;
  year: number | null;
  documentType: "st" | "spd" | null;
  limit: number;
};

type NumberRow = {
  formatted: string;
  value: number;
  document_type: "st" | "spd";
  year: number;
  status: "issued" | "void";
  void_reason: string | null;
  document_id: string;
  id: string;
  created_at_cursor: string;
};

/**
 * The number book, newest first, keyset paginated: every number ever used, void ones
 * with the reason (REQ-024, TST-024-2). A number is visible to the letter office of
 * its unit and to anyone who can see its document.
 */
export async function listNumberLedger(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: NumberBookFilters,
  cursor: KeysetCursor | null
): Promise<{ items: NumberEntry[]; nextCursor: string | null }> {
  const s = ctx.settings;
  const search = filters.search ? filters.search : null;
  const searchLike = search ? likePattern(search) : null;
  const cursorCreatedAt = cursor ? cursor.createdAt : null;
  const cursorId = cursor ? cursor.id : null;

  const rows = (await tx`
    SELECT n.id, n.formatted, n.value, seq.document_type, seq.year::int AS year,
           n.status, n.void_reason, doc.id AS document_id,
           ${tx.unsafe(keysetCursorCreatedAtSql("n"))} AS created_at_cursor
    FROM awcms_ssk_document_numbers n
    JOIN awcms_ssk_number_sequences seq
      ON seq.tenant_id = n.tenant_id AND seq.id = n.sequence_id
    JOIN awcms_ssk_documents doc
      ON doc.tenant_id = n.tenant_id AND doc.number_id = n.id
    WHERE n.tenant_id = ${ctx.tenantId}
      AND (
        ${s.scopeAll}::boolean
        OR n.unit_id IN (
          SELECT unnest(string_to_array(nullif(${s.scopeUnits}::text, ''), ',')::uuid[])
        )
        OR EXISTS (
          SELECT 1 FROM awcms_ssk_duty_orders d
          WHERE d.tenant_id = doc.tenant_id AND d.id = doc.duty_order_id
            AND ${scopePredicate(tx, ctx)}
        )
      )
      AND (${filters.year}::int IS NULL OR seq.year = ${filters.year}::int)
      AND (${filters.documentType}::text IS NULL
           OR seq.document_type = ${filters.documentType}::text)
      AND (${search}::text IS NULL
           OR n.formatted ILIKE ${searchLike}::text ESCAPE '\\')
      AND (${cursorCreatedAt}::timestamptz IS NULL
           OR (n.created_at, n.id) < (${cursorCreatedAt}::timestamptz, ${cursorId}::uuid))
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT ${filters.limit + 1}
  `) as NumberRow[];

  const page = rows.slice(0, filters.limit);
  const last = page[page.length - 1];

  return {
    items: page.map((row) => ({
      formatted: row.formatted,
      value: row.value,
      documentType: row.document_type,
      year: row.year,
      status: row.status,
      voidReason: row.void_reason,
      documentId: row.document_id
    })),
    nextCursor:
      rows.length > filters.limit && last
        ? encodeKeysetCursor(last.created_at_cursor, last.id)
        : null
  };
}
