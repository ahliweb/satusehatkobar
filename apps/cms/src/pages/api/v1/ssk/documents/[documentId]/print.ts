import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import { readDocumentForPrint } from "../../../../../../modules/ssk/application/document-print";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import { notFound } from "../../../../../../modules/ssk/application/master-data-support";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import { renderDocumentHtml } from "../../../../../../modules/ssk/domain/document-print";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = { documentId: string };

/**
 * `GET /api/v1/ssk/documents/{documentId}/print` (`sskDocumentPrint`) - a print
 * ready page drawn from the document's frozen snapshot (a revoked document prints with
 * DICABUT across it, TST-028-1). It carries the FULL
 * employee number (REQ-035: the one place that does), so every opening is audited,
 * and a document outside the caller's `ssk.documents.read` scope is `404 NOT_FOUND`,
 * identical to one that does not exist, also audited. The page has no script and one same-origin
 * style sheet (`/css/ssk-print.css`), and the browser is told so (CSP, `nosniff`,
 * `no-store`).
 */
export const GET = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: ({ params }) => {
    const documentId = asUuid(params.documentId);

    return documentId ? { documentId } : badId("documentId");
  },
  authorize: SSK_GUARDS.documents.read,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const audit = {
      tenantId,
      actorTenantUserId: actor,
      correlationId: locals.correlationId
    };
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.documents.read"
    });
    const document = await readDocumentForPrint(tx, ctx, prepared.documentId);

    if (!document) {
      await recordMasterDataAudit(tx, audit, {
        action: "documentReadDenied",
        resourceId: prepared.documentId,
        severity: "warning",
        attributes: {
          operationId: "sskDocumentPrint",
          permissionKey: "ssk.documents.read",
          reason: "not_in_scope"
        }
      });

      return notFound();
    }

    await recordMasterDataAudit(tx, audit, {
      action: "documentPrinted",
      resourceId: document.id,
      attributes: {
        operationId: "sskDocumentPrint",
        permissionKey: "ssk.documents.read",
        documentType: document.documentType
      }
    });

    return new Response(
      renderDocumentHtml(document.snapshot, {
        revoked: document.status === "revoked"
      }),
      {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
          "content-disposition": "inline",
          "content-security-policy":
            "default-src 'none'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
        }
      }
    );
  }
});
