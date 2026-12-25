import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import { fail, ok } from "../../../../../modules/_shared/api-response";
import { getDutyOrder } from "../../../../../modules/ssk/application/duty-order-directory";
import { updateDutyOrder } from "../../../../../modules/ssk/application/duty-order-draft";
import {
  accessDenied,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import {
  recordDutyOrderReadDenied,
  recordMasterDataAudit
} from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId,
  dutyOrderNotFound,
  openDutyOrderReadContext
} from "../../../../../modules/ssk/application/ssk-route-support";
import {
  validateDutyOrderUpdate,
  type DutyOrderUpdateInput
} from "../../../../../modules/ssk/domain/duty-order-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = { dutyOrderId: string };

/**
 * `GET /api/v1/ssk/duty-orders/{dutyOrderId}` (`sskDutyOrderGet`).
 *
 * A duty order outside the caller's scope answers 404, exactly like one that does
 * not exist (TST-033-1): a 403 would confirm that the id exists. The refused
 * attempt is written to the audit log with the id and the permission only.
 */
export const GET = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: ({ params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    return dutyOrderId ? { dutyOrderId } : badId("dutyOrderId");
  },
  authorize: SSK_GUARDS.dutyOrders.read,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const ctx = await openDutyOrderReadContext(
      tx,
      tenantId,
      auth.context.tenantUserId,
      prepared.dutyOrderId
    );
    const dutyOrder = await getDutyOrder(tx, ctx, prepared.dutyOrderId);

    if (!dutyOrder) {
      await recordDutyOrderReadDenied(
        tx,
        {
          tenantId,
          actorTenantUserId: auth.context.tenantUserId,
          correlationId: locals.correlationId
        },
        prepared.dutyOrderId,
        { operationId: "sskDutyOrderGet" }
      );

      return dutyOrderNotFound();
    }

    return ok(dutyOrder);
  }
});

type UpdatePrepared = {
  dutyOrderId: string;
  idempotencyKey: string;
  input: DutyOrderUpdateInput;
};

/**
 * `PATCH /api/v1/ssk/duty-orders/{dutyOrderId}` (`sskDutyOrderUpdate`) - changes a
 * draft or a returned duty order: the basics, the executors and the destinations,
 * each set replaced whole when it is sent. Only the creator changes it (`403
 * ACCESS_DENIED` for anyone else who can see it), and only while it is a draft or
 * returned (`409 STATE_CONFLICT`). `rowVersion` is the optimistic lock (`409
 * STALE_VERSION`). A destination outside the dates of the order is `400
 * VALIDATION_ERROR` on `destinations.<row>.<field>` (REQ-008, TST-008-2), an
 * executor who is unknown, inactive or outside the caller's staff search reach is
 * `400` on `members.<row>.employmentId`. An order outside the caller's scope answers
 * `404 NOT_FOUND` and the attempt is audited.
 */
export const PATCH = defineTenantRoute<UpdatePrepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    if (!dutyOrderId) {
      return badId("dutyOrderId");
    }

    const write = await prepareWrite(request, validateDutyOrderUpdate);

    return write instanceof Response ? write : { dutyOrderId, ...write };
  },
  authorize: SSK_GUARDS.dutyOrders.update,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("duty-order-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.duty_orders.update"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.duty_order.update:${prepared.dutyOrderId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => {
        const row = await getDutyOrder(tx, ctx, stored.id);

        return row ? replayJson(status, row) : accessDenied();
      },
      produce: async () => {
        const result = await updateDutyOrder(
          tx,
          ctx,
          prepared.dutyOrderId,
          prepared.input
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(
              tx,
              {
                tenantId,
                actorTenantUserId: actor,
                correlationId: locals.correlationId
              },
              {
                action: "dutyOrderUpdated",
                resourceId: result.dutyOrder.id,
                attributes: {
                  operationId: "sskDutyOrderUpdate",
                  permissionKey: "ssk.duty_orders.update",
                  status: result.dutyOrder.status,
                  version: result.dutyOrder.rowVersion
                }
              }
            );

            return {
              status: 200,
              data: result.dutyOrder,
              stored: { id: result.dutyOrder.id }
            };
          case "not_found":
            await recordDutyOrderReadDenied(
              tx,
              {
                tenantId,
                actorTenantUserId: actor,
                correlationId: locals.correlationId
              },
              prepared.dutyOrderId,
              {
                operationId: "sskDutyOrderUpdate",
                permissionKey: "ssk.duty_orders.update"
              }
            );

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
              "Only a draft or returned duty order can be changed."
            );
          case "invalid":
            return validationFailed(result.fields);
          default:
            return accessDenied();
        }
      }
    });
  }
});
