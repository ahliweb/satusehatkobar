import { ok } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import { getDocumentView } from "../../../../../../modules/ssk/application/document-directory";
import { notFound } from "../../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = { documentId: string };

/**
 * `GET /api/v1/ssk/documents/{documentId}` (`sskDocumentGet`) - the metadata of one
 * document: number, date, template version, status, content fingerprint, signed file
 * and revocation reason. Never the content, which only the print form shows. A
 * document outside the caller's `ssk.documents.read` scope is `404 NOT_FOUND`,
 * identical to one that does not exist, and the refusal is audited.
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
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.documents.read"
    });
    const document = await getDocumentView(tx, ctx, prepared.documentId);

    if (!document) {
      await recordMasterDataAudit(
        tx,
        {
          tenantId,
          actorTenantUserId: actor,
          correlationId: locals.correlationId
        },
        {
          action: "documentReadDenied",
          resourceId: prepared.documentId,
          severity: "warning",
          attributes: {
            operationId: "sskDocumentGet",
            permissionKey: "ssk.documents.read",
            reason: "not_in_scope"
          }
        }
      );

      return notFound();
    }

    return ok(document);
  }
});
