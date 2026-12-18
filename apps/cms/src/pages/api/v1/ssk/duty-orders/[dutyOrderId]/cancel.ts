import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import { cancelDutyOrder } from "../../../../../../modules/ssk/application/duty-order-draft";
import {
  accessDenied,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import { getDutyOrder } from "../../../../../../modules/ssk/application/duty-order-directory";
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
  validateReasonRequired,
  type ReasonRequiredInput
} from "../../../../../../modules/ssk/domain/agenda-validation";
import { MASTER_DATA_MESSAGES } from "../../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  dutyOrderId: string;
  idempotencyKey: string;
  input: ReasonRequiredInput;
};

/**
 * `POST /api/v1/ssk/duty-orders/{dutyOrderId}/cancel` (`sskDutyOrderCancel`) -
 * cancels a duty order that has not been issued, with a reason of 10 to 1000
 * characters (REQ-012, TST-012). Only the creator cancels; anyone else the scope
 * reaches is `403 ACCESS_DENIED`, one it does not reach `404 NOT_FOUND`. An issued
 * or signed order is `409 STATE_CONFLICT`: it is revoked by the final approver, not
 * cancelled. A stale `rowVersion` is `409 STALE_VERSION`. The order stays readable
 * and its timeline names the cancellation. The answer is the order.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    if (!dutyOrderId) {
      return badId("dutyOrderId");
    }

    const write = await prepareWrite(request, validateReasonRequired);

    return write instanceof Response ? write : { dutyOrderId, ...write };
  },
  authorize: SSK_GUARDS.dutyOrders.cancel,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("duty-order-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.duty_orders.cancel"
    });
    const audit = {
      tenantId,
      actorTenantUserId: actor,
      correlationId: locals.correlationId
    };

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.duty_order.cancel:${prepared.dutyOrderId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: { id: prepared.dutyOrderId, ...prepared.input },
      replay: async (status, stored) => {
        const order = await getDutyOrder(tx, ctx, stored.id);

        return order ? replayJson(status, order) : dutyOrderNotFound();
      },
      produce: async () => {
        const result = await cancelDutyOrder(
          tx,
          ctx,
          prepared.dutyOrderId,
          prepared.input.rowVersion,
          prepared.input.reason
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "dutyOrderCancelled",
              resourceId: prepared.dutyOrderId,
              attributes: {
                operationId: "sskDutyOrderCancel",
                permissionKey: "ssk.duty_orders.cancel",
                status: "cancelled",
                version: result.dutyOrder.rowVersion
              }
            });

            return {
              status: 200,
              data: result.dutyOrder,
              stored: { id: result.dutyOrder.id }
            };
          case "not_found":
            await recordDutyOrderReadDenied(tx, audit, prepared.dutyOrderId, {
              operationId: "sskDutyOrderCancel",
              permissionKey: "ssk.duty_orders.cancel"
            });

            return dutyOrderNotFound();
          case "stale":
            return fail(
              409,
              "STALE_VERSION",
              "The duty order changed since it was read; reload and try again."
            );
          case "state_conflict":
            return fail(
              409,
              "STATE_CONFLICT",
              result.issued
                ? "An issued duty order is revoked by the final approver, not cancelled."
                : "The duty order is not in a status that allows cancelling."
            );
          case "reason_required":
            return validationFailed([
              { field: "reason", message: MASTER_DATA_MESSAGES.reason }
            ]);
          default:
            await recordMasterDataAudit(tx, audit, {
              action: "dutyOrderCancelRefused",
              resourceId: prepared.dutyOrderId,
              severity: "warning",
              attributes: {
                operationId: "sskDutyOrderCancel",
                permissionKey: "ssk.duty_orders.cancel",
                reason: "not_creator"
              }
            });

            return accessDenied();
        }
      }
    });
  }
});
