import { fail, ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  createBudgetCode,
  listBudgetCodes,
  mayManageBudgetCodes,
  type BudgetCodeView
} from "../../../../../modules/ssk/application/budget-code-directory";
import {
  accessDenied,
  prepareWrite,
  replayJson,
  runIdempotent,
  writeRateLimitRefusal
} from "../../../../../modules/ssk/application/master-data-support";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import {
  validateBudgetCodeWrite,
  type BudgetCodeWriteInput
} from "../../../../../modules/ssk/domain/budget-code-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

/**
 * `GET /api/v1/ssk/budget-codes` (`sskBudgetCodeList`) - the whole shared list, the same
 * for every institution, inactive entries included. `canManage` tells the screen whether
 * the caller may fill it: the scope of `ssk.budget_codes.manage` holds a unit of the
 * dinas. That needs the context of the other permission, so the list is read first.
 */
export const GET = defineTenantRoute({
  workClass: "interactive",
  authorize: SSK_GUARDS.budgetCodes.read,
  handler: async ({ tx, tenantId, auth }) => {
    const { tenantUserId } = auth.context;
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId,
      permissionKey: "ssk.budget_codes.read"
    });
    const items = await listBudgetCodes(tx, ctx);

    await enterSskActorContext(tx, {
      tenantId,
      tenantUserId,
      permissionKey: "ssk.budget_codes.manage"
    });

    return ok({ items, canManage: await mayManageBudgetCodes(tx) });
  }
});

type CreatePrepared = { idempotencyKey: string; input: BudgetCodeWriteInput };

/**
 * `POST /api/v1/ssk/budget-codes` (`sskBudgetCodeCreate`) - adds an entry, active at once
 * and open to every institution. Only the administrator of the dinas may; another one is
 * answered `403 ACCESS_DENIED`, here and by the database policy.
 */
export const POST = defineTenantRoute<CreatePrepared>({
  workClass: "interactive",
  prepare: ({ request }) => prepareWrite(request, validateBudgetCodeWrite),
  authorize: SSK_GUARDS.budgetCodes.manage,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("budget-code-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.budget_codes.manage"
    });

    return runIdempotent<BudgetCodeView>(tx, {
      tenantId,
      scope: "ssk.budget_code.create",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await createBudgetCode(tx, ctx, prepared.input);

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
                action: "budgetCodeCreated",
                resourceId: result.entry.id,
                attributes: {
                  operationId: "sskBudgetCodeCreate",
                  permissionKey: "ssk.budget_codes.manage",
                  status: result.entry.status
                }
              }
            );

            return { status: 201, data: result.entry, stored: result.entry };
          case "duplicate_code":
            return fail(
              409,
              "DUPLICATE_CODE",
              "This code is already on the list."
            );
          case "list_full":
            return fail(
              409,
              "STATE_CONFLICT",
              "The list holds as many entries of this kind as it can."
            );
          default:
            return accessDenied();
        }
      }
    });
  }
});
