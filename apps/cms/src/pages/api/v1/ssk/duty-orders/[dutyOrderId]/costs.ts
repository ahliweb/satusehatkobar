import { fail, ok } from "../../../../../../modules/_shared/api-response";
import {
  readCosts,
  replaceCosts
} from "../../../../../../modules/ssk/application/duty-order-draft";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  accessDenied,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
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
  DUTY_COSTS_BODY_LIMIT_BYTES,
  validateCostsWrite,
  type CostsWriteInput
} from "../../../../../../modules/ssk/domain/duty-order-validation";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type ReadPrepared = { dutyOrderId: string };

/**
 * `GET /api/v1/ssk/duty-orders/{dutyOrderId}/costs` (`sskDutyCostsGet`) - the cost
 * lines of an order, with the amount of every line and the total computed by the
 * database (REQ-009). Gated by `ssk.duty_costs.read`, which the letter office does
 * NOT hold (REQ-034): the cost lines are also closed by the database to any request
 * that did not open its context with a cost permission. An order outside the
 * caller's cost scope answers `404 NOT_FOUND`, identical to one that does not exist,
 * and the attempt is audited.
 */
export const GET = defineTenantRoute<ReadPrepared>({
  workClass: "interactive",
  prepare: ({ params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    return dutyOrderId ? { dutyOrderId } : badId("dutyOrderId");
  },
  authorize: SSK_GUARDS.dutyCosts.read,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.duty_costs.read",
      about: { dutyOrderId: prepared.dutyOrderId }
    });
    const costs = await readCosts(tx, ctx, prepared.dutyOrderId);

    if (!costs) {
      await recordDutyOrderReadDenied(
        tx,
        {
          tenantId,
          actorTenantUserId: actor,
          correlationId: locals.correlationId
        },
        prepared.dutyOrderId,
        {
          operationId: "sskDutyCostsGet",
          permissionKey: "ssk.duty_costs.read"
        }
      );

      return dutyOrderNotFound();
    }

    return ok(costs);
  }
});

type ReplacePrepared = {
  dutyOrderId: string;
  idempotencyKey: string;
  input: CostsWriteInput;
};

/**
 * `PUT /api/v1/ssk/duty-orders/{dutyOrderId}/costs` (`sskDutyCostsReplace`) -
 * replaces the whole set of cost lines of a draft or returned order (REQ-009,
 * REQ-051). The client sends the volume and the unit price as text; `amount` and
 * `total` are computed by the server and a value the client sends for them is
 * ignored (TST-009-2). A cost needs the departure place and the means of transport
 * (`400 VALIDATION_ERROR` on the field). Only the creator writes; `rowVersion` is
 * the optimistic lock (`409 STALE_VERSION`) and the order moves to the next version.
 */
export const PUT = defineTenantRoute<ReplacePrepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    if (!dutyOrderId) {
      return badId("dutyOrderId");
    }

    const write = await prepareWrite(
      request,
      validateCostsWrite,
      DUTY_COSTS_BODY_LIMIT_BYTES
    );

    return write instanceof Response ? write : { dutyOrderId, ...write };
  },
  authorize: SSK_GUARDS.dutyCosts.update,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("duty-order-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.duty_costs.update"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.duty_costs.replace:${prepared.dutyOrderId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      // The request payload is hashed for the replay check only; bigint amounts
      // are written as text so the object can be serialised.
      requestPayload: {
        ...prepared.input,
        lines: prepared.input.lines.map((line) => ({
          ...line,
          amountCents: line.amountCents.toString()
        })),
        totalCents: prepared.input.totalCents.toString()
      },
      replay: async (status, stored) => {
        const row = await readCosts(tx, ctx, stored.id);

        return row ? replayJson(status, row) : accessDenied();
      },
      produce: async () => {
        const result = await replaceCosts(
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
                action: "dutyCostsReplaced",
                resourceId: prepared.dutyOrderId,
                attributes: {
                  operationId: "sskDutyCostsReplace",
                  permissionKey: "ssk.duty_costs.update",
                  count: result.costs.lines.length,
                  version: result.costs.rowVersion
                }
              }
            );

            return {
              status: 200,
              data: result.costs,
              stored: { id: prepared.dutyOrderId }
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
                operationId: "sskDutyCostsReplace",
                permissionKey: "ssk.duty_costs.update"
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
