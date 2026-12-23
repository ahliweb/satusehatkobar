import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import { readLogoImage } from "../../../../../../modules/ssk/application/logo-directory";
import { notFound } from "../../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

/**
 * `GET /api/v1/ssk/logos/{logoId}/image` (`sskLogoImage`) - the picture as it was
 * uploaded, also of a logo that is no longer in force. The type is the one read from the
 * content at the upload, and the browser is told not to guess another.
 */
export const GET = defineTenantRoute<{ logoId: string }>({
  workClass: "interactive",
  prepare: ({ params }) => {
    const logoId = asUuid(params.logoId);

    return logoId ? { logoId } : badId("logoId");
  },
  authorize: SSK_GUARDS.units.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.units.read"
    });
    const image = await readLogoImage(tx, ctx, prepared.logoId);

    if (!image) {
      return notFound();
    }

    return new Response(image.content as BodyInit, {
      status: 200,
      headers: {
        "content-type": image.mediaType,
        "content-length": String(image.content.length),
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff"
      }
    });
  }
});
