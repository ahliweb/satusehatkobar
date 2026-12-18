import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import { getDocumentView } from "../../../../../../modules/ssk/application/document-directory";
import { revokeDocument } from "../../../../../../modules/ssk/application/document-issue";
import {
  accessDenied,
  notFound,
  prepareWrite,
  replayJson,
  runIdempotent,
  stepUpRefusal,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import {
  MASTER_DATA_MESSAGES,
  validateReason
} from "../../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  documentId: string;
  idempotencyKey: string;
  input: { reason: string };
};

/**
 * `POST /api/v1/ssk/documents/{documentId}/revoke` (`sskDocumentRevoke`) - revokes an
 * issued or signed document (REQ-028, ALG-002, THR-002). Like an appointment it needs
 * a fresh step-up (`403 STEP_UP_REQUIRED`), and the caller must hold the final
 * approver office of the order's flow today (`403 NOT_OFFICE_HOLDER`; the database
 * asks again). The reason, 10 to 1000 characters, is kept on the document and on its
 * number, which turns void and is never reused; it is never written to the audit log.
 * Revoking an ST revokes its travel orders and the duty order with it; revoking one
 * SPD touches nothing else. A document that is revoked already is `409 STATE_CONFLICT`.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const documentId = asUuid(params.documentId);

    if (!documentId) {
      return badId("documentId");
    }

    const write = await prepareWrite(request, validateReason);

    return write instanceof Response ? write : { documentId, ...write };
  },
  authorize: SSK_GUARDS.documents.revoke,
  handler: async ({ tx, tenantId, auth, tokenHash, prepared, locals, now }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("document-revoke", tenantId, actor);

    if (limited) {
      return limited;
    }

    const audit = {
      tenantId,
      actorTenantUserId: actor,
      correlationId: locals.correlationId
    };
    const refusedStepUp = await stepUpRefusal(tx, tenantId, tokenHash, now);

    if (refusedStepUp) {
      await recordMasterDataAudit(tx, audit, {
        action: "documentRevokeStepUpRefused",
        resourceId: prepared.documentId,
        severity: "warning",
        attributes: {
          operationId: "sskDocumentRevoke",
          permissionKey: "ssk.documents.revoke",
          reason: "step_up_required"
        }
      });

      return refusedStepUp;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.documents.revoke"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.document.revoke:${prepared.documentId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: {
        id: prepared.documentId,
        reason: prepared.input.reason
      },
      replay: async (status, stored) => {
        const document = await getDocumentView(tx, ctx, stored.id);

        return document ? replayJson(status, document) : notFound();
      },
      produce: async () => {
        const result = await revokeDocument(
          tx,
          ctx,
          prepared.documentId,
          prepared.input.reason
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "documentRevoked",
              resourceId: result.document.id,
              attributes: {
                operationId: "sskDocumentRevoke",
                permissionKey: "ssk.documents.revoke",
                documentType: result.document.documentType,
                status: "revoked"
              }
            });

            return {
              status: 200,
              data: result.document,
              stored: { id: result.document.id }
            };
          case "not_found":
            return notFound();
          case "state_conflict":
            return fail(
              409,
              "STATE_CONFLICT",
              "The document is revoked already."
            );
          case "reason_required":
            return validationFailed([
              { field: "reason", message: MASTER_DATA_MESSAGES.reason }
            ]);
          case "not_office_holder":
            await recordMasterDataAudit(tx, audit, {
              action: "documentRevokeRefused",
              resourceId: prepared.documentId,
              severity: "warning",
              attributes: {
                operationId: "sskDocumentRevoke",
                permissionKey: "ssk.documents.revoke",
                reason: "not_office_holder"
              }
            });

            return fail(
              403,
              "NOT_OFFICE_HOLDER",
              "Only the holder of the final approver office of this flow revokes its documents."
            );
          default:
            return accessDenied();
        }
      }
    });
  }
});
