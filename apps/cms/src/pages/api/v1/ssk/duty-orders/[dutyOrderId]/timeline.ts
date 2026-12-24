import { ok } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  getDutyOrder,
  getDutyOrderTimeline
} from "../../../../../../modules/ssk/application/duty-order-directory";
import { recordDutyOrderReadDenied } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId,
  dutyOrderNotFound,
  openDutyOrderReadContext
} from "../../../../../../modules/ssk/application/ssk-route-support";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = { dutyOrderId: string };

/**
 * `GET /api/v1/ssk/duty-orders/{dutyOrderId}/timeline`
 * (`sskDutyOrderTimeline`): the approval steps of every round and the events of
 * the duty order. The scope is checked on the duty order first; outside it the
 * answer is 404 and an audit row, as for the detail route.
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
        { operationId: "sskDutyOrderTimeline" }
      );

      return dutyOrderNotFound();
    }

    return ok(await getDutyOrderTimeline(tx, ctx, prepared.dutyOrderId));
  }
});
