import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  retireLogo,
  type LogoPlace
} from "../../../../../../modules/ssk/application/logo-directory";
import {
  notFound,
  readIdempotencyKey,
  replayJson,
  runIdempotent,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = { logoId: string; idempotencyKey: string };

/**
 * `POST /api/v1/ssk/logos/{logoId}/retire` (`sskLogoRetire`) - takes a logo off the
 * letterhead of the letters issued from now on; letters that were issued keep it
 * (REQ-080). A logo outside the caller's `ssk.units.manage` scope is `404 NOT_FOUND`,
 * like one that does not exist; one that was replaced or taken off already is
 * `409 STATE_CONFLICT`.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: ({ request, params }) => {
    const logoId = asUuid(params.logoId);

    if (!logoId) {
      return badId("logoId");
    }

    const idempotencyKey = readIdempotencyKey(request);

    return idempotencyKey instanceof Response
      ? idempotencyKey
      : { logoId, idempotencyKey };
  },
  authorize: SSK_GUARDS.units.manage,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("logo-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const { logoId } = prepared;
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.units.manage"
    });

    return runIdempotent<LogoPlace & { canManage: boolean }>(tx, {
      tenantId,
      scope: `ssk.logo.retire:${logoId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: { logoId },
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await retireLogo(tx, ctx, logoId);

        switch (result.outcome) {
          case "ok": {
            const place = { ...result.place, canManage: true };

            await recordMasterDataAudit(
              tx,
              {
                tenantId,
                actorTenantUserId: actor,
                correlationId: locals.correlationId
              },
              {
                action: "logoRetired",
                resourceId: logoId,
                attributes: {
                  operationId: "sskLogoRetire",
                  permissionKey: "ssk.units.manage",
                  scope: place.unit === null ? "region" : "institution"
                }
              }
            );

            return { status: 200, data: place, stored: place };
          }
          case "not_found":
            return notFound();
          case "not_in_force":
            return fail(
              409,
              "STATE_CONFLICT",
              "This logo was replaced or taken off already."
            );
        }
      }
    });
  }
});
