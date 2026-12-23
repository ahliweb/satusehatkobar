/**
 * Reading one issued document for the print form (REQ-026, REQ-035, REQ-049, REQ-080;
 * `sskDocumentPrint`), with the pictures of the logos it was issued with. The row is
 * read in the scope of the caller's
 * `ssk.documents.read` (the API's copy of the duty order predicate on the document's
 * duty order; the policy of `sql/9002` is the second copy), so a document of an
 * order the caller cannot see is as missing as one that does not exist.
 */
import { logosNamedBy, type LogoPictures } from "../domain/document-print";
import { scopePredicate } from "./duty-order-directory";
import { readLogoPictures } from "./logo-directory";
import type { SskActorContext } from "./ssk-actor-context";

export type PrintableDocument = {
  id: string;
  documentType: string;
  dutyOrderId: string;
  status: string;
  snapshot: unknown;
  pictures: LogoPictures;
};

export async function readDocumentForPrint(
  tx: Bun.SQL,
  ctx: SskActorContext,
  documentId: string
): Promise<PrintableDocument | null> {
  const rows = (await tx`
    SELECT doc.id, doc.document_type, doc.duty_order_id, doc.status,
           doc.content_snapshot
    FROM awcms_ssk_documents doc
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = doc.tenant_id AND d.id = doc.duty_order_id
    WHERE doc.tenant_id = ${ctx.tenantId} AND doc.id = ${documentId}::uuid
      AND ${scopePredicate(tx, ctx)}
  `) as {
    id: string;
    document_type: string;
    duty_order_id: string;
    status: string;
    content_snapshot: unknown;
  }[];
  const row = rows[0];

  return row
    ? {
        id: row.id,
        documentType: row.document_type,
        dutyOrderId: row.duty_order_id,
        status: row.status,
        snapshot: row.content_snapshot,
        pictures: await readLogoPictures(
          tx,
          ctx.tenantId,
          logosNamedBy(row.content_snapshot)
        )
      }
    : null;
}
