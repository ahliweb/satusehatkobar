import { fail, ok } from "../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../modules/_shared/tenant-route";
import {
  parseListParams,
  type ListParams
} from "../../../../modules/ssk/application/master-data-support";
import { searchOfficeCandidates } from "../../../../modules/ssk/application/picker-directory";
import { enterSskActorContext } from "../../../../modules/ssk/application/ssk-actor-context";
import { SSK_GUARDS } from "../../../../modules/ssk/domain/ssk-permissions";

/**
 * `GET /api/v1/ssk/offices` (`sskOfficeSearch`) - the offices a unit can still be
 * registered on, inside the caller's `ssk.units.manage` scope: the picker of the
 * "add unit" form. A typeahead page ordered by name; no cursor.
 */
export const GET = defineTenantRoute<ListParams>({
  workClass: "interactive",
  prepare: ({ url }) => {
    if (url.searchParams.get("cursor")) {
      return fail(400, "VALIDATION_ERROR", "This lookup takes no cursor.");
    }

    return parseListParams(url);
  },
  authorize: SSK_GUARDS.units.manage,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.units.manage"
    });

    return ok({
      items: await searchOfficeCandidates(tx, ctx, {
        search: prepared.search,
        limit: prepared.limit
      })
    });
  }
});
