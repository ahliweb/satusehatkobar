import { fail, ok } from "../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../modules/_shared/tenant-route";
import {
  parseListParams,
  type ListParams
} from "../../../../modules/ssk/application/master-data-support";
import { searchAccountCandidates } from "../../../../modules/ssk/application/picker-directory";
import { enterSskActorContext } from "../../../../modules/ssk/application/ssk-actor-context";
import { MASTER_DATA_MESSAGES } from "../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../modules/ssk/domain/ssk-permissions";

/** The shortest search term: a lookup never lists every account. */
const MIN_SEARCH_LENGTH = 2;

/**
 * `GET /api/v1/ssk/accounts` (`sskAccountSearch`) - active accounts by name, the
 * picker of the "appoint an office holder" form. Gated by
 * `ssk.units.manage` (the administrator who appoints; `ssk.office_holders.assign` demands a
 * step-up that a typeahead cannot) and returns the account id and the name only; it is
 * not the staff search of duty orders (`sskStaffSearch`, a later slice), which is
 * keyed by employment and masks the employee number.
 */
export const GET = defineTenantRoute<ListParams & { search: string }>({
  workClass: "interactive",
  prepare: ({ url }) => {
    if (url.searchParams.get("cursor")) {
      return fail(400, "VALIDATION_ERROR", "This lookup takes no cursor.");
    }

    const params = parseListParams(url);

    if (params instanceof Response) {
      return params;
    }

    if (!params.search || params.search.length < MIN_SEARCH_LENGTH) {
      return fail(
        400,
        "VALIDATION_ERROR",
        "Request is invalid.",
        {},
        {
          fields: [
            { field: "search", message: MASTER_DATA_MESSAGES.searchTooShort }
          ]
        }
      );
    }

    return { ...params, search: params.search };
  },
  authorize: SSK_GUARDS.units.manage,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.units.manage"
    });

    return ok({
      items: await searchAccountCandidates(tx, ctx, {
        search: prepared.search,
        limit: prepared.limit
      })
    });
  }
});
