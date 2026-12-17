import { defineTenantRoute } from "../../../../modules/_shared/tenant-route";
import { checkConflicts } from "../../../../modules/ssk/application/duty-order-draft";
import {
  prepareWrite,
  replayJson,
  runIdempotent,
  writeRateLimitRefusal
} from "../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../modules/ssk/application/ssk-actor-context";
import {
  validateConflictCheck,
  type ConflictCheckInput
} from "../../../../modules/ssk/domain/duty-order-validation";
import { SSK_GUARDS } from "../../../../modules/ssk/domain/ssk-permissions";

type Prepared = { idempotencyKey: string; input: ConflictCheckInput };

/**
 * `POST /api/v1/ssk/duty-conflicts` (`sskDutyConflictCheck`) - which other submitted
 * duty orders share a day with these executors (ALG-005, REQ-010), asked BEFORE
 * submitting. A conflict where both orders have a cost is `severity: "block"`; any
 * other is `"warn"`. The check reads orders outside the caller's scope on purpose
 * and returns only the tracking code, the days of the overlap and the executor's
 * name; it writes nothing. Gated by `ssk.duty_orders.read`.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: ({ request }) => prepareWrite(request, validateConflictCheck),
  authorize: SSK_GUARDS.dutyOrders.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal(
      "duty-conflict-check",
      tenantId,
      actor
    );

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.duty_orders.read"
    });

    return runIdempotent<Record<string, never>>(tx, {
      tenantId,
      scope: "ssk.duty_conflicts.check",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      // The answer names people, so nothing of it is kept: a replay asks again.
      replay: async (status) =>
        replayJson(status, {
          conflicts: await checkConflicts(tx, ctx, prepared.input)
        }),
      produce: async () => ({
        status: 200,
        data: { conflicts: await checkConflicts(tx, ctx, prepared.input) },
        stored: {}
      })
    });
  }
});
