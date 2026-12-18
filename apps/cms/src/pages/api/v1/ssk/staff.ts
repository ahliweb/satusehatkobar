import { ok } from "../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../modules/_shared/tenant-route";
import { validationFailed } from "../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../modules/ssk/application/ssk-actor-context";
import { searchStaff } from "../../../../modules/ssk/application/staff-directory";
import {
  validateStaffQuery,
  type StaffQuery
} from "../../../../modules/ssk/domain/duty-order-validation";
import { SSK_GUARDS } from "../../../../modules/ssk/domain/ssk-permissions";

/**
 * `GET /api/v1/ssk/staff` (`sskStaffSearch`) - the picker behind the executors of a
 * duty order: employees by name inside the units the caller's `ssk.units.read`
 * reaches, name ascending, keyset paginated. The employee number leaves this
 * endpoint masked (REQ-035) and the search matches the name only. Not the picker of
 * office holders: that is `sskAccountSearch`, which returns a tenant user id.
 */
export const GET = defineTenantRoute<StaffQuery>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const query = validateStaffQuery(url);

    return query.valid ? query.value : validationFailed(query.errors);
  },
  authorize: SSK_GUARDS.units.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.units.read"
    });
    const result = await searchStaff(tx, ctx, prepared);

    return result.outcome === "ok"
      ? ok({ items: result.items, nextCursor: result.nextCursor })
      : validationFailed([
          { field: "cursor", message: "Kursor tidak dikenali." }
        ]);
  }
});
