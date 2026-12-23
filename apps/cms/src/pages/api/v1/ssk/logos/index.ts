import {
  bodyTooLargeResponse,
  readCappedBytes
} from "../../../../../lib/security/request-body-limit";
import { fail, ok } from "../../../../../modules/_shared/api-response";
import {
  defineTenantRoute,
  type TenantRouteRequestContext
} from "../../../../../modules/_shared/tenant-route";
import {
  listLogoPlaces,
  mayManageLogo,
  uploadLogo,
  type LogoPlace
} from "../../../../../modules/ssk/application/logo-directory";
import {
  accessDenied,
  notFound,
  readIdempotencyKey,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  LOGO_LIMIT_BYTES,
  LOGO_MESSAGES,
  readLogo,
  readLogoPlace,
  type LogoImage
} from "../../../../../modules/ssk/domain/logo-validation";
import { MASTER_DATA_MESSAGES } from "../../../../../modules/ssk/domain/master-data-validation";
import { sha256Hex } from "../../../../../modules/ssk/domain/signed-file";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

type LogoPlaceView = LogoPlace & { canManage: boolean };

/**
 * `GET /api/v1/ssk/logos` (`sskLogoList`) - the places on the letterhead with the logo in
 * force: the region, then the institutions in the caller's `ssk.units.read` scope.
 * `canManage` tells the screen which of them the caller may change. That needs the
 * context of the other permission, so the places are read first.
 */
export const GET = defineTenantRoute({
  workClass: "interactive",
  authorize: SSK_GUARDS.units.read,
  handler: async ({ tx, tenantId, auth }) => {
    const { tenantUserId } = auth.context;
    const reader = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId,
      permissionKey: "ssk.units.read"
    });
    const places = await listLogoPlaces(tx, reader);
    const manager = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId,
      permissionKey: "ssk.units.manage"
    });
    const items: LogoPlaceView[] = [];

    for (const place of places) {
      const unitId = place.unit?.id ?? null;

      items.push({
        ...place,
        canManage: await mayManageLogo(tx, manager, unitId)
      });
    }

    return ok({ items });
  }
});

type Upload = {
  idempotencyKey: string;
  unitId: string | null;
  image: LogoImage;
};

async function readUpload({
  request,
  url
}: TenantRouteRequestContext): Promise<Upload | Response> {
  const idempotencyKey = readIdempotencyKey(request);

  if (idempotencyKey instanceof Response) {
    return idempotencyKey;
  }

  const place = readLogoPlace(url.searchParams.get("place"));

  if (!place.valid) {
    return validationFailed(place.errors);
  }

  const read = await readCappedBytes(request, LOGO_LIMIT_BYTES);

  if (read.tooLarge) {
    return bodyTooLargeResponse(LOGO_LIMIT_BYTES);
  }

  const verdict = readLogo(read.bytes);

  switch (verdict.outcome) {
    case "ok":
      return { idempotencyKey, ...place.value, image: verdict.image };
    case "unsupported":
      return fail(
        415,
        "UNSUPPORTED_FILE",
        "The content of the file is not a PNG or a JPEG."
      );
    case "invalid":
      return validationFailed([{ field: "image", message: verdict.message }]);
  }
}

/**
 * `POST /api/v1/ssk/logos?place=` (`sskLogoUpload`) - puts a logo on the letterhead of
 * the letters issued from now on (REQ-080, THR-011). The body IS the picture, read under
 * the limit of 1 MiB; its type and size are read from the content, never from the name or
 * the header. The administrator of the dinas changes the regional logo and nobody else
 * (`403 ACCESS_DENIED`); a unit outside the caller's scope is `404 NOT_FOUND`, like one
 * that does not exist. The database refuses both again.
 */
export const POST = defineTenantRoute<Upload>({
  workClass: "interactive",
  prepare: readUpload,
  authorize: SSK_GUARDS.units.manage,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("logo-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const { unitId, image } = prepared;
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.units.manage"
    });

    return runIdempotent<LogoPlaceView>(tx, {
      tenantId,
      scope: "ssk.logo.upload",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: { unitId, sha256: await sha256Hex(image.content) },
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await uploadLogo(tx, ctx, unitId, image);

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
                action: "logoUploaded",
                resourceId: place.logo!.id,
                attributes: {
                  operationId: "sskLogoUpload",
                  permissionKey: "ssk.units.manage",
                  scope: unitId === null ? "region" : "institution"
                }
              }
            );

            return { status: 201, data: place, stored: place };
          }
          case "scope_denied":
            return accessDenied();
          case "not_found":
            return notFound();
          case "not_an_institution":
            return validationFailed([
              { field: "place", message: LOGO_MESSAGES.noLogo }
            ]);
          case "unit_inactive":
            return validationFailed([
              { field: "place", message: MASTER_DATA_MESSAGES.unitInactive }
            ]);
        }
      }
    });
  }
});
