import { fail, ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  DEFAULT_DUTY_ORDER_PAGE_SIZE,
  DUTY_ORDER_PAGE_SIZES,
  DUTY_ORDER_STATUSES,
  listDutyOrders,
  parseDutyOrderCursor,
  type DutyOrderStatus
} from "../../../../../modules/ssk/application/duty-order-directory";
import { openDutyOrderReadContext } from "../../../../../modules/ssk/application/ssk-route-support";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

type ListPrepared = {
  search?: string;
  status?: DutyOrderStatus;
  mine: boolean;
  limit: number;
  cursor: ReturnType<typeof parseDutyOrderCursor>;
};

/**
 * `GET /api/v1/ssk/duty-orders` (`sskDutyOrderList`) - the duty orders in the
 * caller's scope, newest first, keyset paginated. Scope is applied twice: by the
 * query and by the database policies (sql/9002); a connection with no actor
 * context would read nothing.
 */
export const GET = defineTenantRoute<ListPrepared>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const search = url.searchParams.get("search");
    const status = url.searchParams.get("status");
    const mine = url.searchParams.get("mine");
    const limitText = url.searchParams.get("limit");
    const cursorText = url.searchParams.get("cursor");

    if (search && search.length > 100) {
      return fail(400, "VALIDATION_ERROR", "search is too long.");
    }

    if (
      status &&
      !(DUTY_ORDER_STATUSES as readonly string[]).includes(status)
    ) {
      return fail(400, "VALIDATION_ERROR", "status is not valid.");
    }

    if (mine && mine !== "true" && mine !== "false") {
      return fail(400, "VALIDATION_ERROR", "mine must be true or false.");
    }

    let limit: number = DEFAULT_DUTY_ORDER_PAGE_SIZE;

    if (limitText) {
      const parsed = Number(limitText);

      if (!(DUTY_ORDER_PAGE_SIZES as readonly number[]).includes(parsed)) {
        return fail(400, "VALIDATION_ERROR", "limit must be 10, 25 or 50.");
      }

      limit = parsed;
    }

    const cursor = cursorText ? parseDutyOrderCursor(cursorText) : null;

    if (cursorText && !cursor) {
      return fail(400, "VALIDATION_ERROR", "cursor is not valid.");
    }

    return {
      search: search ?? undefined,
      status: (status as DutyOrderStatus | null) ?? undefined,
      mine: mine === "true",
      limit,
      cursor
    };
  },
  authorize: SSK_GUARDS.dutyOrders.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await openDutyOrderReadContext(
      tx,
      tenantId,
      auth.context.tenantUserId
    );
    const page = await listDutyOrders(
      tx,
      ctx,
      {
        search: prepared.search,
        status: prepared.status,
        mine: prepared.mine,
        limit: prepared.limit
      },
      prepared.cursor ?? undefined
    );

    return ok(page);
  }
});
