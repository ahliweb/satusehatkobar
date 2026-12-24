import { fail, ok } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import { listDocumentsOfOrder } from "../../../../../../modules/ssk/application/document-directory";
import { issueDocuments } from "../../../../../../modules/ssk/application/document-issue";
import {
  accessDenied,
  prepareWrite,
  replayJson,
  runIdempotent,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import {
  recordDutyOrderReadDenied,
  recordMasterDataAudit
} from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId,
  dutyOrderNotFound
} from "../../../../../../modules/ssk/application/ssk-route-support";
import {
  validateIssueWrite,
  type IssueWriteInput
} from "../../../../../../modules/ssk/domain/document-issue";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type ListPrepared = { dutyOrderId: string };

/**
 * `GET /api/v1/ssk/duty-orders/{dutyOrderId}/documents` (`sskDocumentList`) - the
 * documents issued for one duty order, the ST first and then the travel orders in the
 * order of their executors. Metadata only; the content is read through the print
 * form. An order outside the caller's `ssk.documents.read` scope is `404 NOT_FOUND`,
 * identical to one that does not exist.
 */
export const GET = defineTenantRoute<ListPrepared>({
  workClass: "interactive",
  prepare: ({ params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    return dutyOrderId ? { dutyOrderId } : badId("dutyOrderId");
  },
  authorize: SSK_GUARDS.documents.read,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.documents.read",
      about: { dutyOrderId: prepared.dutyOrderId }
    });
    const documents = await listDocumentsOfOrder(tx, ctx, prepared.dutyOrderId);

    if (!documents) {
      await recordDutyOrderReadDenied(
        tx,
        {
          tenantId,
          actorTenantUserId: actor,
          correlationId: locals.correlationId
        },
        prepared.dutyOrderId,
        {
          operationId: "sskDocumentList",
          permissionKey: "ssk.documents.read"
        }
      );

      return dutyOrderNotFound();
    }

    return ok({ documents });
  }
});

type IssuePrepared = {
  dutyOrderId: string;
  idempotencyKey: string;
  input: IssueWriteInput;
};

/**
 * `POST /api/v1/ssk/duty-orders/{dutyOrderId}/documents` (`sskDocumentIssue`) -
 * issues the ST, and one SPD per executor when the order has a cost, each with the
 * next number of its series, in ONE transaction (REQ-023, REQ-024, REQ-049, ALG-004).
 * The order must be approved (`409 NOT_APPROVED`) and the caller must not have decided
 * on it (`403 SELF_DECISION`, SOD-04). Every refusal that needs no number comes first:
 * no published template (`409 TEMPLATE_NOT_PUBLISHED`) and no registered signer of the
 * travel orders (`409 NO_SPD_ISSUER`) leave the counters where they were. A stale
 * `rowVersion` is `409 STALE_VERSION`. `Idempotency-Key` is required; a replay answers
 * with the first result.
 */
export const POST = defineTenantRoute<IssuePrepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    if (!dutyOrderId) {
      return badId("dutyOrderId");
    }

    const write = await prepareWrite(request, validateIssueWrite);

    return write instanceof Response ? write : { dutyOrderId, ...write };
  },
  authorize: SSK_GUARDS.documents.publish,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("document-issue", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.documents.publish"
    });
    const audit = {
      tenantId,
      actorTenantUserId: actor,
      correlationId: locals.correlationId
    };
    const refuse = async (
      reason: string,
      response: Response
    ): Promise<Response> => {
      await recordMasterDataAudit(tx, audit, {
        action: "documentIssueRefused",
        resourceId: prepared.dutyOrderId,
        severity: "warning",
        attributes: {
          operationId: "sskDocumentIssue",
          permissionKey: "ssk.documents.publish",
          reason
        }
      });

      return response;
    };

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.document.issue:${prepared.dutyOrderId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: { id: prepared.dutyOrderId, ...prepared.input },
      replay: async (status, stored) => {
        const documents = await listDocumentsOfOrder(tx, ctx, stored.id);

        return documents
          ? replayJson(status, { documents })
          : dutyOrderNotFound();
      },
      produce: async () => {
        const result = await issueDocuments(
          tx,
          ctx,
          prepared.dutyOrderId,
          prepared.input
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "documentIssued",
              resourceId: prepared.dutyOrderId,
              attributes: {
                operationId: "sskDocumentIssue",
                permissionKey: "ssk.documents.publish",
                status: "issued",
                count: result.documents.length
              }
            });

            return {
              status: 201,
              data: { documents: result.documents },
              stored: { id: prepared.dutyOrderId }
            };
          case "not_found":
            await recordDutyOrderReadDenied(tx, audit, prepared.dutyOrderId, {
              operationId: "sskDocumentIssue",
              permissionKey: "ssk.documents.publish"
            });

            return dutyOrderNotFound();
          case "stale":
            return fail(
              409,
              "STALE_VERSION",
              "The duty order changed since it was read; reload and try again."
            );
          case "not_approved":
            return fail(
              409,
              "NOT_APPROVED",
              "The duty order is not approved, or its documents were issued already."
            );
          case "template_not_published":
            return refuse(
              "template_not_published",
              fail(
                409,
                "TEMPLATE_NOT_PUBLISHED",
                "No published template is in force for this document type on the date of the letter."
              )
            );
          case "no_spd_issuer":
            return refuse(
              "no_spd_issuer",
              fail(
                409,
                "NO_SPD_ISSUER",
                "No commitment officer is registered to sign the travel orders."
              )
            );
          case "self_decision":
            return refuse(
              "self_decision",
              fail(
                403,
                "SELF_DECISION",
                "Whoever decided on this duty order cannot issue its documents."
              )
            );
          default:
            return refuse("scope_denied", accessDenied());
        }
      }
    });
  }
});
