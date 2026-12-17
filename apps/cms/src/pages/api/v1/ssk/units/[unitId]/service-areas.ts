import { fail, ok } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  accessDenied,
  notFound,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import {
  getServiceAreas,
  replaceServiceAreas,
  type ServiceAreasView
} from "../../../../../../modules/ssk/application/service-area-directory";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import {
  MASTER_DATA_MESSAGES,
  validateServiceAreasWrite,
  type ServiceAreasWriteInput
} from "../../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type GetPrepared = { unitId: string };

/**
 * `GET /api/v1/ssk/units/{unitId}/service-areas` (`sskServiceAreasGet`) - the
 * villages a unit serves, named from the region dataset each was chosen from. A
 * unit outside the caller's `ssk.units.read` scope answers 404.
 */
export const GET = defineTenantRoute<GetPrepared>({
  workClass: "interactive",
  prepare: ({ params }) => {
    const unitId = asUuid(params.unitId);

    return unitId ? { unitId } : badId("unitId");
  },
  authorize: SSK_GUARDS.units.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.units.read"
    });
    const areas = await getServiceAreas(tx, ctx, prepared.unitId);

    return areas ? ok(areas) : notFound();
  }
});

type PutPrepared = {
  unitId: string;
  idempotencyKey: string;
  input: ServiceAreasWriteInput;
};

/**
 * `PUT /api/v1/ssk/units/{unitId}/service-areas` (`sskServiceAreasReplace`) -
 * replaces the whole set of villages of a puskesmas, pustu or poskesdes
 * (REQ-039, ALG-007 steps 4 and 5). `rowVersion` is the area set's optimistic
 * lock. A village belongs to one puskesmas (`AREA_TAKEN`); a pustu or poskesdes
 * stays inside its puskesmas (`OUTSIDE_PARENT_AREA`), and a puskesmas cannot drop a
 * village that a unit below it still serves (`OUTSIDE_PARENT_AREA`, `reason:
 * used_by_child`).
 */
export const PUT = defineTenantRoute<PutPrepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const unitId = asUuid(params.unitId);

    if (!unitId) {
      return badId("unitId");
    }

    const write = await prepareWrite(request, validateServiceAreasWrite);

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

    return runIdempotent<ServiceAreasView>(tx, {
      tenantId,
      scope: `ssk.unit.service_areas.replace:${prepared.unitId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: { unitId: prepared.unitId, ...prepared.input },
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await replaceServiceAreas(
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
                action: "serviceAreasReplaced",
                resourceId: prepared.unitId,
                attributes: {
                  operationId: "sskServiceAreasReplace",
                  permissionKey: "ssk.units.manage",
                  count: result.areas.villages.length
                }
              }
            );

            return { status: 200, data: result.areas, stored: result.areas };
          case "not_found":
            return notFound();
          case "stale":
            return fail(
              409,
              "STALE_VERSION",
              "The work area changed since it was read; reload and try again."
            );
          case "no_service_area":
            return validationFailed([
              {
                field: "villageCodes",
                message: MASTER_DATA_MESSAGES.noServiceArea
              }
            ]);
          case "unknown_villages":
            return validationFailed(
              result.indexes.length > 0
                ? result.indexes.map((index) => ({
                    field: `villageCodes.${index}`,
                    message: MASTER_DATA_MESSAGES.villageCode
                  }))
                : [
                    {
                      field: "villageCodes",
                      message: MASTER_DATA_MESSAGES.villageCode
                    }
                  ]
            );
          case "area_taken":
            return fail(
              409,
              "AREA_TAKEN",
              "The village already belongs to another puskesmas.",
              {},
              { villageCode: result.villageCode, unitName: result.unitName }
            );
          case "outside_parent_area":
            return fail(
              409,
              "OUTSIDE_PARENT_AREA",
              "The village is outside the parent puskesmas area.",
              {},
              { villageCode: result.villageCode, reason: "not_in_parent" }
            );
          case "used_by_child":
            return fail(
              409,
              "OUTSIDE_PARENT_AREA",
              "A unit below this puskesmas still serves the village.",
              {},
              { villageCode: result.villageCode, reason: "used_by_child" }
            );
          default:
            return accessDenied();
        }
      }
    });
  }
});
