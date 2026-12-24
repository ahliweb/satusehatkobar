import { fail, ok } from "../../../../../modules/_shared/api-response";
import { decodeKeysetCursor } from "../../../../../modules/_shared/keyset-pagination";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  APPROVAL_TASK_PAGE_SIZES,
  DEFAULT_APPROVAL_TASK_PAGE_SIZE,
  listApprovalTasks
} from "../../../../../modules/ssk/application/approval-tasks";
import { readSearch } from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  search?: string;
  limit: number;
  cursor: ReturnType<typeof decodeKeysetCursor>;
};

/**
 * `GET /api/v1/ssk/approval-tasks` (`sskApprovalTaskList`) - the open steps that wait
 * for the caller, oldest first, keyset paginated (REQ-021, REQ-022, TST-021, TST-022).
 * Only a step whose office the caller holds today and may decide appears: not one
 * they created, submitted or are assigned to, not one in a round where they already
 * decided, and never a step that was skipped or has not opened yet. `isLate` marks a
 * step open past its limit of working days (OD-07); it opens no shortcut. The scope is
 * applied by the query and again by the database policies (`sql/9002`, `sql/9013`).
 */
export const GET = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const search = readSearch(url);
    const limitText = url.searchParams.get("limit");
    const cursorText = url.searchParams.get("cursor");

    if (search instanceof Response) {
      return search;
    }

    let limit: number = DEFAULT_APPROVAL_TASK_PAGE_SIZE;

    if (limitText) {
      const parsed = Number(limitText);

      if (!(APPROVAL_TASK_PAGE_SIZES as readonly number[]).includes(parsed)) {
        return fail(400, "VALIDATION_ERROR", "limit must be 10, 25 or 50.");
      }

      limit = parsed;
    }

    const cursor = cursorText ? decodeKeysetCursor(cursorText) : null;

    if (cursorText && !cursor) {
      return fail(400, "VALIDATION_ERROR", "cursor is not valid.");
    }

    return { search: search ?? undefined, limit, cursor };
  },
  authorize: SSK_GUARDS.dutyDecisions.approve,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.duty_decisions.approve",
      about: { openSteps: true }
    });
    const page = await listApprovalTasks(
      tx,
      ctx,
      { search: prepared.search, limit: prepared.limit },
      prepared.cursor ?? undefined
    );

    return ok(page);
  }
});
