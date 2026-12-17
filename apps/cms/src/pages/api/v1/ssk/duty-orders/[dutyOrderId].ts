import { ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import { getDutyOrder } from "../../../../../modules/ssk/application/duty-order-directory";
import { recordDutyOrderReadDenied } from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId,
  dutyOrderNotFound,
  openDutyOrderReadContext
} from "../../../../../modules/ssk/application/ssk-route-support";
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
      auth.context.tenantUserId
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
