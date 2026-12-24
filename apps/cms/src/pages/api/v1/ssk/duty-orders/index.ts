import { fail, ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import { createDutyOrder } from "../../../../../modules/ssk/application/duty-order-draft";
import {
  DEFAULT_DUTY_ORDER_PAGE_SIZE,
  DUTY_ORDER_PAGE_SIZES,
  DUTY_ORDER_STATUSES,
  listDutyOrders,
  parseDutyOrderCursor,
  type DutyOrderStatus
} from "../../../../../modules/ssk/application/duty-order-directory";
import {
  accessDenied,
  prepareWrite,
  readSearch,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import { openDutyOrderReadContext } from "../../../../../modules/ssk/application/ssk-route-support";
import {
  validateDutyOrderCreate,
  type DutyOrderCreateInput
} from "../../../../../modules/ssk/domain/duty-order-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";
import { getDutyOrder } from "../../../../../modules/ssk/application/duty-order-directory";

type ListPrepared = {
  search?: string;
  status?: DutyOrderStatus;
  mine: boolean;
  awaitingMe: boolean;
  limit: number;
  cursor: ReturnType<typeof parseDutyOrderCursor>;
};

/**
 * `GET /api/v1/ssk/duty-orders` (`sskDutyOrderList`) - the duty orders in the
 * caller's scope, newest first, keyset paginated. `awaitingMe=true` leaves only the
 * orders on which the caller has the next move, the longest wait first (REQ-082). Scope
 * is applied twice: by the query and by the database policies (sql/9002); a connection
 * with no actor context would read nothing.
 */
export const GET = defineTenantRoute<ListPrepared>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const search = readSearch(url);
    const status = url.searchParams.get("status");
    const mine = url.searchParams.get("mine");
    const awaitingMe = url.searchParams.get("awaitingMe");
    const limitText = url.searchParams.get("limit");
    const cursorText = url.searchParams.get("cursor");

    if (search instanceof Response) {
      return search;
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

    if (awaitingMe && awaitingMe !== "true" && awaitingMe !== "false") {
      return fail(400, "VALIDATION_ERROR", "awaitingMe must be true or false.");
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
      awaitingMe: awaitingMe === "true",
      limit,
      cursor
    };
  },
  authorize: SSK_GUARDS.dutyOrders.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await openDutyOrderReadContext(
      tx,
      tenantId,
      auth.context.tenantUserId,
      null
    );
    const page = await listDutyOrders(
      tx,
      ctx,
      {
        search: prepared.search,
        status: prepared.status,
        mine: prepared.mine,
        awaitingMe: prepared.awaitingMe,
        limit: prepared.limit
      },
      prepared.cursor ?? undefined
    );

    return ok(page);
  }
});

type CreatePrepared = {
  idempotencyKey: string;
  input: DutyOrderCreateInput;
};

/**
 * `POST /api/v1/ssk/duty-orders` (`sskDutyOrderCreate`) - writes a draft duty order,
 * from a confirmed agenda (REQ-005: the title, the time and the place are copied, so
 * a later change of the agenda does not change the letter) or without one (REQ-006:
 * the title is then required and the basis is asked for before submission). The
 * creator is the caller and must belong to the unit: a unit outside the caller's
 * `ssk.duty_orders.create` scope is `403 ACCESS_DENIED`, an unknown or inactive unit
 * or an agenda that is not found or not confirmed is `400 VALIDATION_ERROR` on the
 * field. `Idempotency-Key` is required; a replay answers with the first result.
 */
export const POST = defineTenantRoute<CreatePrepared>({
  workClass: "interactive",
  prepare: ({ request }) => prepareWrite(request, validateDutyOrderCreate),
  authorize: SSK_GUARDS.dutyOrders.create,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("duty-order-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.duty_orders.create"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: "ssk.duty_order.create",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => {
        const row = await getDutyOrder(tx, ctx, stored.id);

        return row ? replayJson(status, row) : accessDenied();
      },
      produce: async () => {
        const result = await createDutyOrder(tx, ctx, prepared.input);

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
                action: "dutyOrderCreated",
                resourceId: result.dutyOrder.id,
                attributes: {
                  operationId: "sskDutyOrderCreate",
                  permissionKey: "ssk.duty_orders.create",
                  status: "draft"
                }
              }
            );

            return {
              status: 201,
              data: result.dutyOrder,
              stored: { id: result.dutyOrder.id }
            };
          case "invalid":
            return validationFailed(result.fields);
          default:
            return accessDenied();
        }
      }
    });
  }
});
