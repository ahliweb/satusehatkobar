import { fail } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  accessDenied,
  notFound,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../modules/ssk/application/ssk-route-support";
import {
  updateUnit,
  type UnitView
} from "../../../../../modules/ssk/application/unit-directory";
import {
  MASTER_DATA_MESSAGES,
  validateUnitWrite,
  type UnitWriteInput
} from "../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  unitId: string;
  idempotencyKey: string;
  input: UnitWriteInput;
};

/**
 * `PATCH /api/v1/ssk/units/{unitId}` (`sskUnitUpdate`) - letter code, letterhead
 * and status of a unit. The body is the full `UnitWrite`; the office, kind and level
 * are the identity of a unit (ALG-007 step 3) and must repeat the stored values, so
 * a unit never moves institution (deactivate it and register a new one). `rowVersion`
 * is the optimistic lock (`409 STALE_VERSION`). A unit outside the caller's
 * `ssk.units.manage` scope answers 404, like one that does not exist.
 */
export const PATCH = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const unitId = asUuid(params.unitId);

    if (!unitId) {
      return badId("unitId");
    }

    const write = await prepareWrite(request, (raw) =>
      validateUnitWrite(raw, "update")
    );

    return write instanceof Response ? write : { unitId, ...write };
  },
  authorize: SSK_GUARDS.units.manage,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("unit-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.units.manage"
    });

    return runIdempotent<UnitView>(tx, {
      tenantId,
      scope: `ssk.unit.update:${prepared.unitId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await updateUnit(
          tx,
          ctx,
          prepared.unitId,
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
                action: "unitUpdated",
                resourceId: result.unit.id,
                attributes: {
                  operationId: "sskUnitUpdate",
                  permissionKey: "ssk.units.manage",
                  unitKind: result.unit.unitKind,
                  orgLevel: result.unit.orgLevel,
                  status: result.unit.status
                }
              }
            );

            return { status: 200, data: result.unit, stored: result.unit };
          case "not_found":
            return notFound();
          case "stale":
            return fail(
              409,
              "STALE_VERSION",
              "The unit changed since it was read; reload and try again."
            );
          case "duplicate_code":
            return fail(
              409,
              "DUPLICATE_CODE",
              "The letter code is used by another active unit."
            );
          case "immutable":
            return validationFailed(
              result.fields.map((field) => ({
                field,
                message:
                  field === "officeId"
                    ? MASTER_DATA_MESSAGES.officeImmutable
                    : MASTER_DATA_MESSAGES.kindImmutable
              }))
            );
          default:
            return accessDenied();
        }
      }
    });
  }
});
